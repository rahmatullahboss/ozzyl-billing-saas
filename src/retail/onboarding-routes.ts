import type {FastifyInstance} from 'fastify';
import {actorFromRequest,shopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {retailId} from './catalog-schema.js';

/** Minimal owner-only setup facts. No merchant sales totals/customer PII returned. */
export function registerShopOnboardingRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/onboarding',async request=>{
    const id=retailId.safeParse((request.params as {shopId?:unknown}).shopId);
    if(!id.success)throw new HttpError(422,'INVALID_SHOP','দোকানের তথ্য সঠিক নয়');
    const actor=await actorFromRequest(request);
    if(!actor)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const member=await shopActor(request,id.data);
    if(!member||member.role!=='OWNER')
      throw new HttpError(403,'FORBIDDEN','দোকানের মালিক ছাড়া এই তথ্য দেখা যাবে না');
    return scopedTx(id.data,async tx=>{
      const result=await tx.query(
        `SELECT
          (btrim(s.receipt_address)<>'' AND btrim(s.receipt_phone)<>'') AS profile_ready,
          EXISTS(SELECT 1 FROM catalog_products p WHERE p.shop_id=s.id AND p.active=true) AS products_ready,
          EXISTS(SELECT 1 FROM memberships m WHERE m.shop_id=s.id AND m.role='CASHIER' AND m.active=true
            AND m.invite_revoked_at IS NULL) AS cashier_ready,
          EXISTS(SELECT 1 FROM invoices i WHERE i.shop_id=s.id AND i.status IN('POSTED','REFUNDED','VOID')) AS first_invoice_ready
         FROM shops s WHERE s.id=$1 LIMIT 1`,
        [id.data]
      );
      if(!result.rowCount)throw new HttpError(404,'SHOP_NOT_FOUND','দোকান পাওয়া যায়নি');
      const r=result.rows[0];
      return {profileReady:Boolean(r.profile_ready),productsReady:Boolean(r.products_ready),
        cashierReady:Boolean(r.cashier_ready),firstInvoiceReady:Boolean(r.first_invoice_ready),
        printerVerified:false,printerVerificationManual:true};
    },{readOnly:true,isolation:'REPEATABLE READ'});
  });
}
