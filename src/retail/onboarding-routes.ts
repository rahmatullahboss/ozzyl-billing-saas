import type {FastifyInstance} from 'fastify';
import {businessFocusSchema,businessFocusUpdateSchema} from '../../shared/business-focus-contract.js';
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
  // Minimal presentation preference for active shop members, including cashiers.
  // The original owner-only settings GET/PUT remains unchanged.
  app.get('/api/shops/:shopId/onboarding/workspace',async(request,reply)=>{
    const id=retailId.safeParse((request.params as {shopId?:unknown}).shopId);
    if(!id.success)throw new HttpError(422,'INVALID_SHOP','দোকানের তথ্য সঠিক নয়');
    const actor=await actorFromRequest(request);
    if(!actor)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
    if(!await shopActor(request,id.data))throw new HttpError(403,'FORBIDDEN','দোকানের অনুমতি নেই');
    const profile=await scopedTx(id.data,async tx=>{
      const rows=await tx.query<{focus:string;version:number}>(`SELECT s.business_focus AS focus,s.business_focus_version AS version
        FROM shops s JOIN memberships m ON m.shop_id=s.id AND m.user_id=$2
        WHERE s.id=$1 AND m.active=true AND m.invite_revoked_at IS NULL AND m.role IN ('OWNER','CASHIER')`,[id.data,actor.id]);
      if(!rows.rowCount)throw new HttpError(403,'FORBIDDEN','দোকানের অনুমতি নেই');
      return {focus:businessFocusSchema.parse(rows.rows[0].focus),version:rows.rows[0].version,presentationOnly:true};
    },{readOnly:true,isolation:'REPEATABLE READ'});
    return reply.header('Cache-Control','no-store').send(profile);
  });
  // Extends the canonical Owner Onboarding API; the chosen category is
  // advisory only and never changes a commerce/shop capability or receipt.
  app.get('/api/shops/:shopId/onboarding/business-focus',async request=>{
    const id=retailId.safeParse((request.params as {shopId?:unknown}).shopId);
    if(!id.success)throw new HttpError(422,'INVALID_SHOP','দোকানের তথ্য সঠিক নয়');
    const actor=await actorFromRequest(request);
    if(!actor)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const member=await shopActor(request,id.data);
    if(!member||member.role!=='OWNER')
      throw new HttpError(403,'FORBIDDEN','শুধু মালিক ব্যবসার ধরন দেখতে পারবেন');
    return scopedTx(id.data,async tx=>{
      const row=await tx.query<{focus:string;version:number}>(
        'SELECT business_focus AS focus,business_focus_version AS version FROM shops WHERE id=$1',
        [id.data]);
      if(!row.rowCount)throw new HttpError(404,'SHOP_NOT_FOUND','দোকান পাওয়া যায়নি');
      return {...row.rows[0],advisoryOnly:true};
    },{readOnly:true,isolation:'REPEATABLE READ'});
  });
  app.put('/api/shops/:shopId/onboarding/business-focus',async request=>{
    const id=retailId.safeParse((request.params as {shopId?:unknown}).shopId);
    if(!id.success)throw new HttpError(422,'INVALID_SHOP','দোকানের তথ্য সঠিক নয়');
    const actor=await actorFromRequest(request);
    if(!actor)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const member=await shopActor(request,id.data);
    if(!member||member.role!=='OWNER')
      throw new HttpError(403,'FORBIDDEN','শুধু মালিক ব্যবসার ধরন বদলাতে পারবেন');
    const parsed=businessFocusUpdateSchema.safeParse(request.body);
    if(!parsed.success)
      throw new HttpError(422,'INVALID_BUSINESS_FOCUS','ব্যবসার ধরন বা ভার্সন সঠিক নয়');
    const {focus,expectedVersion}=parsed.data;
    return scopedTx(id.data,async tx=>{
      // Lock shop before reading version, recheck mutable role inside same tx
      // so a revoked cashier cannot race between session lookup and write.
      const current=await tx.query<{
        focus:string;version:number;role:string;active:boolean;invite_revoked_at:Date|null
      }>(`SELECT s.business_focus AS focus,s.business_focus_version AS version,
          m.role,m.active,m.invite_revoked_at
        FROM shops s JOIN memberships m ON m.shop_id=s.id AND m.user_id=$2
        WHERE s.id=$1 FOR UPDATE OF s FOR SHARE OF m`,[id.data,actor.id]);
      const old=current.rows[0];
      if(!old||!old.active||old.role!=='OWNER'||old.invite_revoked_at)
        throw new HttpError(403,'FORBIDDEN','মালিকের অনুমতি আর সক্রিয় নেই');
      if(old.version!==expectedVersion)
        throw new HttpError(409,'STALE_BUSINESS_FOCUS','সেটিংস অন্য ডিভাইসে পরিবর্তিত হয়েছে; আবার লোড করুন');
      if(old.focus===focus)return {focus,version:old.version,changed:false,advisoryOnly:true};
      const saved=await tx.query<{focus:string;version:number}>(
        `UPDATE shops SET business_focus=$2,business_focus_version=business_focus_version+1
        WHERE id=$1 RETURNING business_focus AS focus,business_focus_version AS version`,[id.data,focus]);
      const result=saved.rows[0];
      await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'SHOP_BUSINESS_FOCUS_CHANGED',$3::jsonb)",
        [id.data,actor.id,JSON.stringify({previousFocus:old.focus,focus,version:result.version})]
      );
      return {...result,changed:true,advisoryOnly:true};
    });
  });
}
