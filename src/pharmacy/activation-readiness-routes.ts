/** Read-only, OWNER-only Pharmacy activation diagnostics.
 * Callable while pharmacy sales are globally disabled. Does not confer rights.
 */
import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {actorFromRequest,shopActor,activeSubscription} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {pharmacyReadiness} from './activation-readiness.js';
const params=z.strictObject({shopId:z.string().uuid()});
const deny=(status:number,code:string):never=>{throw new HttpError(status,code,code);};

export function registerPharmacyReadinessRoutes(app:FastifyInstance):void{
 app.get('/api/shops/:shopId/pharmacy/activation-readiness',
  {config:{rateLimit:{max:15,timeWindow:'1 minute'}}},
  async(request,reply)=>{
   const {shopId}=params.parse(request.params);
   if(!await actorFromRequest(request))deny(401,'NOT_AUTHENTICATED');
   const actor=await shopActor(request,shopId);
   if(!actor||actor.role!=='OWNER')deny(403,'PHARMACY_OWNER_REQUIRED');
   if(!activeSubscription(actor!))deny(403,'SUBSCRIPTION_EXPIRED');
   return scopedTx(shopId,async tx=>{
    const stillOwner=await tx.query(`SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
      AND role='OWNER' AND active AND invite_revoked_at IS NULL`,[shopId,actor!.id]);
    if(stillOwner.rowCount!==1)deny(403,'PHARMACY_OWNER_REVOKED');
    const tables=await tx.query<{ready:boolean}>(`SELECT
      to_regclass('public.medicine_reference_catalog') IS NOT NULL
      AND to_regclass('public.pharmacy_batches') IS NOT NULL
      AND to_regclass('public.pharmacy_operator_approvals') IS NOT NULL
      AND to_regclass('public.pharmacy_operator_verification_requests') IS NOT NULL
      AND to_regclass('public.g16_pharmacy_lot_location') IS NOT NULL AS ready`);
    if(tables.rows[0]?.ready!==true)deny(503,'PHARMACY_READINESS_SCHEMA_MISSING');
    const status=await tx.query<{globallyApproved:boolean;g16Active:boolean;referenceRows:number;
      reviewedOtcProducts:number;independentlyApprovedOperators:number;provenancedSellableLots:number}>(`
      SELECT
       (SELECT COALESCE(approved,false) FROM pharmacy_global_authority
         WHERE singleton_id=1) AS "globallyApproved",
       (SELECT EXISTS(SELECT 1 FROM g16_shop_authority
         WHERE shop_id=$1 AND mode='ACTIVE')) AS "g16Active",
       (SELECT count(*)::int FROM medicine_reference_catalog WHERE source='HMS') AS "referenceRows",
       (SELECT count(*)::int FROM pharmacy_product_controls c
         JOIN catalog_products p ON p.shop_id=c.shop_id AND p.id=c.product_id
         WHERE c.shop_id=$1 AND c.enabled AND c.legal_class='OTC'
           AND c.approved_at IS NOT NULL AND c.regulatory_verified_at IS NOT NULL
           AND p.active AND p.track_stock AND p.unit_code='PCS') AS "reviewedOtcProducts",
       (SELECT count(DISTINCT o.user_id)::int FROM pharmacy_operator_approvals o
         JOIN memberships m ON m.shop_id=o.shop_id AND m.user_id=o.user_id
         JOIN pharmacy_operator_verification_requests v
          ON v.shop_id=o.shop_id AND v.operator_user_id=o.user_id
         WHERE o.shop_id=$1 AND o.active AND m.active AND m.invite_revoked_at IS NULL
           AND m.role IN ('OWNER','CASHIER') AND v.status='VERIFIED'
           AND v.verified_at IS NOT NULL AND v.verified_by<>v.operator_user_id
           AND v.verified_by<>v.requested_by
           AND NOT EXISTS(SELECT 1 FROM pharmacy_operator_verification_requests later
             WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
               AND (later.requested_at,later.id)>(v.requested_at,v.id))) AS "independentlyApprovedOperators",
       (SELECT count(DISTINCT b.id)::int FROM pharmacy_batches b
         JOIN pharmacy_product_controls c ON c.shop_id=b.shop_id AND c.product_id=b.product_id
         JOIN catalog_products p ON p.shop_id=b.shop_id AND p.id=b.product_id
         JOIN g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.batch_id=b.id AND v.product_id=b.product_id
         JOIN inventory_locations l ON l.shop_id=v.shop_id AND l.id=v.source_location_id
         WHERE b.shop_id=$1 AND b.purchase_receipt_line_id IS NOT NULL
           AND b.printed_mrp_minor IS NOT NULL AND b.printed_mrp_base_units IS NOT NULL
           AND b.saleable_pieces>0 AND b.quarantined_pieces=0 AND NOT b.recalled
           AND b.expires_on>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
           AND v.location_proven AND v.transit_line_id IS NULL AND v.saleable_pieces>0
           AND l.active AND l.kind='SALEABLE'
           AND c.enabled AND c.legal_class='OTC'
           AND c.approved_at IS NOT NULL AND c.regulatory_verified_at IS NOT NULL
           AND p.active AND p.track_stock AND p.unit_code='PCS') AS "provenancedSellableLots"
      `,[shopId]);
    const state=status.rows[0];
    if(!state||typeof state.globallyApproved!=='boolean'||typeof state.g16Active!=='boolean')
      deny(503,'PHARMACY_READINESS_UNAVAILABLE');
    const report=pharmacyReadiness({
      deploymentFlag:process.env.ENABLE_MUS04_PHARMACY==='true',
      globalApproved:state.globallyApproved,g16Active:state.g16Active,
      referenceRows:state.referenceRows,reviewedOtcProducts:state.reviewedOtcProducts,
      independentlyApprovedOperators:state.independentlyApprovedOperators,
      provenancedSellableLots:state.provenancedSellableLots
    });
    return reply.header('cache-control','no-store').send({shopId,...report});
   },{readOnly:true,isolation:'REPEATABLE READ'});
  });
}
