import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';

const uuid=z.string().uuid();
const params=z.strictObject({shopId:uuid});
const fail=(status:number,code:string):never=>{throw new HttpError(status,code,code);};
function available(){
  if(process.env.NODE_ENV==='production'&&process.env.ENABLE_MUS04_PHARMACY!=='true')
    fail(404,'PHARMACY_NOT_ACTIVATED');
}
async function authorize(request:FastifyRequest,shop:string,owner=true):Promise<ShopActor>{
  available();
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED');
  const actor=await shopActor(request,shop);
  if(!actor||owner&&actor.role!=='OWNER')fail(403,'PHARMACY_OWNER_REQUIRED');
  if(!activeSubscription(actor!))fail(403,'SUBSCRIPTION_EXPIRED');
  return actor!;
}
/**
 * Pharmacy remains independently approved and production-disabled. Read-only
 * custody evidence is owner-scoped; NEW medicine lots must be posted through
 * the existing supplier GRN writer, never the legacy standalone stock-in.
 */
export async function registerPharmacyBatchRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/pharmacy/batches',async request=>{
    const {shopId}=params.parse(request.params);
    const actor=await authorize(request,shopId);
    const query=z.strictObject({productId:uuid.optional()}).parse(request.query);
    return scopedTx(shopId,async tx=>{
      const member=await tx.query(
        `SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
          AND active AND role='OWNER' AND invite_revoked_at IS NULL`,
        [shopId,actor.id]);
      if(member.rowCount!==1)fail(403,'PHARMACY_OWNER_REVOKED');
      const products=await tx.query(
        `SELECT p.id,p.name,c.legal_class,c.enabled,c.regulatory_reference,
          p.stock_on_hand::text AS physical_base,
          COALESCE((SELECT SUM(b.saleable_pieces) FROM pharmacy_batches b
             WHERE b.shop_id=p.shop_id AND b.product_id=p.id),0)::text AS saleable_base,
          COALESCE((SELECT SUM(b.quarantined_pieces) FROM pharmacy_batches b
             WHERE b.shop_id=p.shop_id AND b.product_id=p.id),0)::text AS quarantine_base,
          COALESCE((SELECT SUM(b.saleable_pieces) FROM pharmacy_batches b
             WHERE b.shop_id=p.shop_id AND b.product_id=p.id
               AND b.purchase_receipt_line_id IS NOT NULL AND NOT b.recalled
               AND b.expires_on >
                 (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date),0)::text
                 AS provenanced_saleable_base
         FROM pharmacy_product_controls c
          JOIN catalog_products p ON p.shop_id=c.shop_id AND p.id=c.product_id
         WHERE c.shop_id=$1 AND ($2::uuid IS NULL OR c.product_id=$2)
         ORDER BY p.name,p.id LIMIT 100`,
        [shopId,query.productId??null]);
      const batches=await tx.query(
        `SELECT id,product_id,batch_number,expires_on::text,
          saleable_pieces::text,quarantined_pieces::text,recalled,
          evidence_reference,created_at,purchase_receipt_line_id,
          CASE
            WHEN purchase_receipt_line_id IS NULL THEN 'NO_ORIGINAL_GRN'
            WHEN recalled THEN 'RECALLED'
            WHEN expires_on <=
              (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date THEN 'EXPIRED'
            WHEN saleable_pieces=0 AND quarantined_pieces>0 THEN 'QUARANTINED'
            WHEN saleable_pieces=0 THEN 'DEPLETED'
            ELSE 'GRN_PROVENANCED'
          END AS custody_status
         FROM pharmacy_batches
         WHERE shop_id=$1 AND ($2::uuid IS NULL OR product_id=$2)
         ORDER BY product_id,expires_on,id LIMIT 250`,
        [shopId,query.productId??null]);
      return {products:products.rows,batches:batches.rows};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  // Legacy standalone stock-in is intentionally retired. Its old handler
  // fabricated an original pharmacy lot using only merchant-entered evidence,
  // bypassing SQL 093's immutable supplier Purchase Receipt Line provenance.
  // Medicines must enter through the existing approved supplier GRN transaction.
  // Keep a stable 409 for old Web/Android clients; never post inventory here.
  app.post('/api/shops/:shopId/pharmacy/products/:productId/batches/receive',
    async request=>{
      const {shopId}=params.extend({productId:uuid}).parse(request.params);
      await authorize(request,shopId);
      fail(409,'PHARMACY_SUPPLIER_GRN_REQUIRED');
    });

  // Explicit original physical handover sources for inspected pharmacy returns.
  // The UI must select the exact source when an invoice line has multiple SALE
  // movements. No guessing based on FEFO or invoice line totals.
  app.get('/api/shops/:shopId/pharmacy/orders/:invoiceId/return-sources',async request=>{
    const {shopId,invoiceId}=params.extend({invoiceId:uuid}).parse(request.params);
    const actor=await authorize(request,shopId);
    return scopedTx(shopId,async tx=>{
      const member=await tx.query(
        `SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
         AND active AND role='OWNER' AND invite_revoked_at IS NULL`,[shopId,actor.id]);
      if(member.rowCount!==1)fail(403,'PHARMACY_OWNER_REVOKED');
      const order=await tx.query(
        `SELECT 1 FROM invoices WHERE shop_id=$1 AND id=$2
          AND tracked_order AND status='POSTED'`,[shopId,invoiceId]);
      if(order.rowCount!==1)fail(404,'PHARMACY_ORDER_NOT_FOUND');
      const lines=await tx.query<{id:string}>(
        `SELECT l.id FROM invoice_lines l JOIN pharmacy_product_controls c
          ON c.shop_id=l.shop_id AND c.product_id=l.product_id
         WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.line_no,l.id`,
        [shopId,invoiceId]);
      const sources=await tx.query<{
        invoice_line_id:string;original_sale_movement_id:string;
        handover_on:string|null;sold_base:string;returned_base:string
      }>(
        `SELECT m.invoice_line_id,m.id AS original_sale_movement_id,
           h.handed_over_on::text AS handover_on,
           (-m.delta_pieces)::text AS sold_base,
           COALESCE((SELECT SUM(e.pieces) FROM pharmacy_batch_events e
             WHERE e.shop_id=m.shop_id AND e.kind='QUARANTINE_RETURN'
               AND e.original_sale_event_id IN (
                 SELECT orig.id FROM pharmacy_batch_events orig
                  WHERE orig.shop_id=m.shop_id AND orig.stock_movement_id=m.id
                   AND orig.kind='SALE'
               )),0)::text AS returned_base
         FROM stock_movements m JOIN invoice_lines l ON
           l.shop_id=m.shop_id AND l.id=m.invoice_line_id
          JOIN pharmacy_product_controls c ON c.shop_id=l.shop_id
           AND c.product_id=l.product_id
          LEFT JOIN invoice_handover_lines hl ON hl.shop_id=m.shop_id
            AND hl.id=m.handover_line_id
          LEFT JOIN invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id
         WHERE m.shop_id=$1 AND l.invoice_id=$2 AND m.kind='SALE'
         ORDER BY m.invoice_line_id,h.handed_over_on,m.id LIMIT 201`,
        [shopId,invoiceId]);
      if(sources.rows.length>200)fail(409,'PHARMACY_SOURCE_HISTORY_TOO_LARGE');
      return {invoiceId,pharmacyLineIds:lines.rows.map(x=>x.id),
        sources:sources.rows.map(x=>{
          const rest=BigInt(x.sold_base)-BigInt(x.returned_base);
          if(rest<0n)fail(409,'PHARMACY_SOURCE_RETURN_HISTORY_DRIFT');
          return {invoiceLineId:x.invoice_line_id,
            originalSaleMovementId:x.original_sale_movement_id,
            handoverOn:x.handover_on,soldBase:x.sold_base,
            returnedBase:x.returned_base,remainingBase:rest.toString()};
        })};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
}
