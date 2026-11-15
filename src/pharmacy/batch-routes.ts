import type {FastifyInstance,FastifyRequest} from 'fastify';
import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';

const uuid=z.string().uuid();
const params=z.strictObject({shopId:uuid});
const productParams=params.extend({productId:uuid});
const receiveSchema=z.strictObject({
  batchNumber:z.string().trim().min(2).max(80),
  expiresOn:z.iso.date(),
  receivedPieces:z.number().int().min(1).max(1_000_000_000),
  receiptEvidenceReference:z.string().trim().min(8).max(240),
  reason:z.string().trim().min(8).max(240)
});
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
function safeKey(request:FastifyRequest):string{
  const key=request.headers['idempotency-key'];
  if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
    fail(422,'PHARMACY_IDEMPOTENCY_REQUIRED');
  return key as string;
}
function localDate(s:string):boolean{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(s+'T00:00:00Z');
  return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;
}
/**
 * Pharmacy is independently approved. This route may receive an authorized
 * evidence-bound original lot, but it CANNOT create/approve a legal medicine
 * classification, a prescription, an operator or global pharmacy entitlement.
 * A successful post is one canonical IN movement + original-lot event.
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
             WHERE b.shop_id=p.shop_id AND b.product_id=p.id),0)::text AS quarantine_base
         FROM pharmacy_product_controls c
          JOIN catalog_products p ON p.shop_id=c.shop_id AND p.id=c.product_id
         WHERE c.shop_id=$1 AND ($2::uuid IS NULL OR c.product_id=$2)
         ORDER BY p.name,p.id LIMIT 100`,
        [shopId,query.productId??null]);
      const batches=await tx.query(
        `SELECT id,product_id,batch_number,expires_on::text,
          saleable_pieces::text,quarantined_pieces::text,recalled,
          evidence_reference,created_at
         FROM pharmacy_batches
         WHERE shop_id=$1 AND ($2::uuid IS NULL OR product_id=$2)
         ORDER BY product_id,expires_on,id LIMIT 250`,
        [shopId,query.productId??null]);
      return {products:products.rows,batches:batches.rows};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/pharmacy/products/:productId/batches/receive',
    async(request,reply)=>{
      const {shopId,productId}=productParams.parse(request.params);
      const actor=await authorize(request,shopId);
      const body=receiveSchema.parse(request.body);
      const key=safeKey(request);
      if(!localDate(body.expiresOn))fail(422,'PHARMACY_EXPIRY_DAY_INVALID');
      const action='pharmacy_batch_receive_'+actor.id+'_'+productId;
      const digest=createHash('sha256').update(JSON.stringify({
        shopId,productId,body
      })).digest('hex');
      const result=await scopedTx(shopId,async tx=>{
        const member=await tx.query(
          `SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
           AND active AND role='OWNER' AND invite_revoked_at IS NULL FOR SHARE`,
          [shopId,actor.id]);
        if(member.rowCount!==1)fail(403,'PHARMACY_OWNER_REVOKED');
        const shop=await tx.query<{active_until:Date;subscription_mode:string;
          subscription_disabled_at:Date|null}>(
          'SELECT active_until,subscription_mode,subscription_disabled_at FROM shops WHERE id=$1 FOR SHARE',[shopId]);
        const s=shop.rows[0];
        if(!s||s.subscription_disabled_at||
          s.subscription_mode!=='ONGOING'&&new Date(s.active_until).getTime()<=Date.now())
          fail(403,'SUBSCRIPTION_EXPIRED');
        const approved=await tx.query(
          `SELECT 1 FROM pharmacy_global_authority WHERE singleton_id=1 AND approved`);
        const legal=await tx.query(
          `SELECT 1 FROM pharmacy_product_controls
           WHERE shop_id=$1 AND product_id=$2 AND enabled AND legal_class='OTC'
            AND regulatory_verified_at IS NOT NULL AND approved_at IS NOT NULL`,[shopId,productId]);
        if(approved.rowCount!==1||legal.rowCount!==1)
          fail(403,'PHARMACY_INDEPENDENT_APPROVAL_REQUIRED');

        await tx.query(
          `INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash)
            VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
          [shopId,action,key,digest]);
        const prior=await tx.query<{request_hash:string;response_json:unknown}>(
          `SELECT request_hash,response_json FROM idempotency_keys
           WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE`,
          [shopId,action,key]);
        if(prior.rows[0]?.request_hash!==digest)
          fail(409,'PHARMACY_IDEMPOTENCY_MISMATCH');
        if(prior.rows[0]?.response_json)
          return {response:prior.rows[0].response_json,replayed:true};

        const p=await tx.query<{stock_on_hand:string;track_stock:boolean;
          active:boolean;unit_code:string}>(
          `SELECT stock_on_hand::text,track_stock,active,unit_code
            FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
          [shopId,productId]);
        if(!p.rows[0]?.active||!p.rows[0].track_stock||p.rows[0].unit_code!=='PCS')
          fail(409,'PHARMACY_PRODUCT_STOCK_UNAVAILABLE');
        const before=BigInt(p.rows[0].stock_on_hand);
        const after=before+BigInt(body.receivedPieces);
        if(after>1000000000n)fail(409,'PHARMACY_STOCK_LIMIT');
        const today=await tx.query<{today:string}>(
          "(SELECT (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date::text AS today)");
        if(body.expiresOn<=today.rows[0].today)
          fail(422,'PHARMACY_BATCH_EXPIRED');

        const batchId=randomUUID();
        await tx.query(
          `INSERT INTO pharmacy_batches(shop_id,id,product_id,batch_number,expires_on,
            evidence_reference,created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7)`,
          [shopId,batchId,productId,body.batchNumber,body.expiresOn,
           body.receiptEvidenceReference,actor.id]);
        await tx.query("SELECT set_config('app.pharmacy_receiving_batch',$1,true)",[batchId]);
        const changed=await tx.query(
          `UPDATE catalog_products SET stock_on_hand=$3,updated_at=now()
            WHERE shop_id=$1 AND id=$2 AND stock_on_hand=$4 RETURNING id`,
          [shopId,productId,after.toString(),before.toString()]);
        if(changed.rowCount!==1)fail(409,'PHARMACY_STOCK_CONCURRENT_CHANGE');
        const movement=await tx.query<{id:string}>(
          `INSERT INTO stock_movements(shop_id,product_id,actor_user_id,
            kind,delta_pieces,before_pieces,after_pieces,reason)
           VALUES($1,$2,$3,'IN',$4,$5,$6,$7) RETURNING id`,
          [shopId,productId,actor.id,body.receivedPieces,before.toString(),
           after.toString(),body.reason]);
        await tx.query("SELECT set_config('app.pharmacy_receiving_batch','',true)");
        const response={batchId,productId,stockMovementId:movement.rows[0].id,
          receivedPieces:body.receivedPieces,stockOnHand:after.toString(),
          saleableBatchPieces:String(body.receivedPieces)};
        await tx.query(
          `INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
            VALUES($1,$2,'PHARMACY_VERIFIED_BATCH_RECEIVED',$3,$4::jsonb)`,
          [shopId,actor.id,productId,JSON.stringify({
            ...response,batchNumber:body.batchNumber,expiresOn:body.expiresOn,
            receiptEvidenceReference:body.receiptEvidenceReference,reason:body.reason})]);
        await tx.query(
          `UPDATE idempotency_keys SET response_json=$4::jsonb
           WHERE shop_id=$1 AND action=$2 AND idem_key=$3`,
          [shopId,action,key,JSON.stringify(response)]);
        return {response,replayed:false};
      });
      reply.code(result.replayed?200:201);
      return result.response;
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
