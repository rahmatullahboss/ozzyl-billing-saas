/**
 * POS-SMS-04: opt-in shop-owner admin API, NOT registered by default.
 * A00 integrates with the existing session/CSRF/RBAC pipeline. All mutations
 * require a separately scoped, non-superuser SMS administration writer.
 * No handler can approve gateway contracts or activate live sending.
 */
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {
  manuallyRetryFailedSms,posSmsEmiHistory,posSmsHistory,posSmsSummary
} from './pos-transactional-sms.js';
import {DEFAULT_SMS_TEMPLATES} from '../shared/pos-transactional-sms.js';

type Tx=PoolClient;
type Actor={id:string;role:string};
type ScopedTx=<T>(shopId:string,task:(tx:Tx)=>Promise<T>)=>Promise<T>;
export type PosSmsRouteDeps={
  scopedTx:ScopedTx;
  ownerWriteTx:ScopedTx;
  /** MUST authenticate active membership, current shop and paid subscription. */
  authorize:(request:FastifyRequest,shopId:string)=>Promise<Actor>;
};
const uuid=z.string().uuid();
const shopParam=z.object({shopId:uuid});
const invoiceParam=shopParam.extend({invoiceId:uuid});
const jobParam=shopParam.extend({jobId:uuid});
const customerParam=shopParam.extend({customerId:uuid});
const planParam=shopParam.extend({planId:uuid});
const limit={config:{rateLimit:{max:30,timeWindow:'1 minute'}},logLevel:'silent' as const};
const templateKeys=new Set(
  (['bn','en'] as const).flatMap(lang=>
    Object.keys(DEFAULT_SMS_TEMPLATES[lang]).map(event=>lang+':'+event))
);
const settingsBody=z.strictObject({
  language:z.enum(['bn','en']),
  early3Days:z.boolean(),
  early1Day:z.boolean(),
  overdueEnabled:z.boolean(),
  maxPerHour:z.number().int().min(1).max(500),
  maxPerDay:z.number().int().min(1).max(5000),
  monthlyCostCapMinor:z.string().regex(/^\d{1,16}$/),
  templateOverrides:z.record(z.string(),z.string()).optional()
}).refine(x=>BigInt(x.monthlyCostCapMinor)<=BigInt(Number.MAX_SAFE_INTEGER),{
  message:'Amount exceeds exact minor-unit range'
});
const preference=z.strictObject({
  consentGranted:z.boolean(),
  evidenceRef:z.string().trim().min(8).max(160).optional(),
  reason:z.string().trim().min(3).max(200)
}).refine(x=>!x.consentGranted||!!x.evidenceRef,{
  message:'Recorded customer transactional consent evidence required'
});
function templateOverrides(value:Record<string,string>|undefined){
  const result:Record<string,string>={};
  for(const [key,text] of Object.entries(value??{})){
    if(!templateKeys.has(key)||text.length<10||text.length>900||
      !text.includes('[Secure Link]')||
      /[\u0000-\u001f\u007f]/.test(text)||
      /\[[^\]]+\]/.test(text.replaceAll('[Shop Name]','')
        .replaceAll('[Invoice No]','').replaceAll('[Amount]','')
        .replaceAll('[Date]','').replaceAll('[Secure Link]','')))
      throw new Error('SMS_TEMPLATE_NOT_APPROVED');
    result[key]=text;
  }
  return result;
}
async function owner(deps:PosSmsRouteDeps,request:FastifyRequest,shopId:string){
  const actor=await deps.authorize(request,shopId);
  if(actor.role!=='OWNER')throw new Error('SMS_OWNER_ONLY');
  return actor;
}
async function verifyOwnerTx(tx:Tx,shopId:string,actor:Actor){
  const m=await tx.query(
    'SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 '+
    'AND role=\'OWNER\' AND active=true AND invite_revoked_at IS NULL',
    [shopId,actor.id]);
  if(m.rowCount!==1)throw new Error('SMS_MEMBERSHIP_REVOKED');
}
export function registerPosTransactionalSmsRoutes(app:FastifyInstance,deps:PosSmsRouteDeps):void{
  app.get('/api/shops/:shopId/transactional-sms/settings',limit,async req=>{
    const {shopId}=shopParam.parse(req.params);
    const actor=await owner(deps,req,shopId);
    return deps.scopedTx(shopId,async tx=>{
      await verifyOwnerTx(tx,shopId,actor);
      const r=await tx.query(
        'SELECT enabled,language,early_3_days,early_1_day,overdue_enabled,'+
        'max_per_hour,max_per_day,monthly_cost_cap_minor::text,template_overrides,'+
        'sender_identity,approved_provider,provider_approved_at,sender_approved_at,'+
        'shop_authorized_at FROM pos_sms_settings WHERE shop_id=$1',[shopId]);
      return r.rows[0]??{enabled:false,language:'bn',
        early_3_days:false,early_1_day:false,overdue_enabled:false,
        sender_identity:null,approved_provider:null,template_overrides:{},
        max_per_hour:20,max_per_day:100,monthly_cost_cap_minor:'0'};
    });
  });
  app.put('/api/shops/:shopId/transactional-sms/settings',limit,async req=>{
    const {shopId}=shopParam.parse(req.params);
    const actor=await owner(deps,req,shopId);
    const value=settingsBody.parse(req.body);
    const overrides=templateOverrides(value.templateOverrides);
    return deps.ownerWriteTx(shopId,async tx=>{
      await verifyOwnerTx(tx,shopId,actor);
      const r=await tx.query(
        'INSERT INTO pos_sms_settings(shop_id,language,early_3_days,early_1_day,'+
        'overdue_enabled,max_per_hour,max_per_day,monthly_cost_cap_minor,template_overrides) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) '+
        'ON CONFLICT(shop_id) DO UPDATE SET language=excluded.language,'+
        'early_3_days=excluded.early_3_days,early_1_day=excluded.early_1_day,'+
        'overdue_enabled=excluded.overdue_enabled,max_per_hour=excluded.max_per_hour,'+
        'max_per_day=excluded.max_per_day,monthly_cost_cap_minor=excluded.monthly_cost_cap_minor,'+
        'template_overrides=excluded.template_overrides,updated_at=now() '+
        'RETURNING enabled,language,early_3_days,early_1_day,overdue_enabled,'+
        'max_per_hour,max_per_day,monthly_cost_cap_minor::text,template_overrides',
        [shopId,value.language,value.early3Days,value.early1Day,
          value.overdueEnabled,value.maxPerHour,value.maxPerDay,
          value.monthlyCostCapMinor,JSON.stringify(overrides)]);
      await tx.query('INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) '+
        'VALUES($1,$2,$3,$4,$5::jsonb)',
        [shopId,actor.id,'POS_SMS_SETTINGS_EDITED',shopId,
          JSON.stringify({enabledChanged:false,language:value.language})]);
      return r.rows[0];
    });
  });
  app.put('/api/shops/:shopId/customers/:customerId/transactional-sms-preferences',
    limit,async req=>{
      const {shopId,customerId}=customerParam.parse(req.params);
      const actor=await owner(deps,req,shopId);
      const prefs=preference.parse(req.body);
      return deps.ownerWriteTx(shopId,async tx=>{
        await verifyOwnerTx(tx,shopId,actor);
        const c=await tx.query(
          'SELECT 1 FROM customers WHERE shop_id=$1 AND id=$2 AND active=true',
          [shopId,customerId]);
        if(c.rowCount!==1)throw new Error('SMS_CUSTOMER_NOT_ACTIVE');
        await tx.query(
          'INSERT INTO pos_sms_suppressions(shop_id,customer_id,suppressed,'+
          'consent_granted,consent_evidence_ref,consent_recorded_at,reason,updated_by) '+
          'VALUES($1,$2,$3,$4,$5,CASE WHEN $4 THEN now() ELSE NULL END,$6,$7) '+
          'ON CONFLICT(shop_id,customer_id) DO UPDATE SET '+
          'suppressed=excluded.suppressed,consent_granted=excluded.consent_granted,'+
          'consent_evidence_ref=excluded.consent_evidence_ref,'+
          'consent_recorded_at=excluded.consent_recorded_at,'+
          'reason=excluded.reason,updated_by=excluded.updated_by,updated_at=now()',
          [shopId,customerId,!prefs.consentGranted,prefs.consentGranted,
            prefs.consentGranted?prefs.evidenceRef!:null,prefs.reason,actor.id]);
        await tx.query('INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) '+
          'VALUES($1,$2,$3,$4,$5::jsonb)',
          [shopId,actor.id,'POS_SMS_CONSENT_CHANGED',customerId,
            JSON.stringify({consentGranted:prefs.consentGranted,reason:prefs.reason})]);
        return {consentGranted:prefs.consentGranted,
          suppressed:!prefs.consentGranted};
      });
    });
  app.get('/api/shops/:shopId/transactional-sms/usage',limit,async req=>{
    const {shopId}=shopParam.parse(req.params);
    const actor=await owner(deps,req,shopId);
    return deps.scopedTx(shopId,async tx=>{
      await verifyOwnerTx(tx,shopId,actor);
      return posSmsSummary(tx,shopId);
    });
  });
  app.get('/api/shops/:shopId/transactional-sms/failed',limit,async req=>{
    const {shopId}=shopParam.parse(req.params);
    const actor=await owner(deps,req,shopId);
    return deps.scopedTx(shopId,async tx=>{
      await verifyOwnerTx(tx,shopId,actor);
      const r=await tx.query(
        'SELECT id,invoice_id,emi_plan_id,event_type,state,attempts,last_error_code,'+
        'created_at,completed_at FROM pos_sms_outbox WHERE shop_id=$1 '+
        'AND state IN (\'FAILED\',\'UNKNOWN_ACCEPTANCE\') '+
        'ORDER BY created_at DESC,id DESC LIMIT 100',[shopId]);
      return {items:r.rows};
    });
  });
  app.get('/api/shops/:shopId/bills/:invoiceId/transactional-sms',limit,async req=>{
    const {shopId,invoiceId}=invoiceParam.parse(req.params);
    const actor=await owner(deps,req,shopId);
    return deps.scopedTx(shopId,async tx=>{
      await verifyOwnerTx(tx,shopId,actor);
      return {items:await posSmsHistory(tx,shopId,invoiceId)};
    });
  });
  app.get('/api/shops/:shopId/showroom-emi/:planId/transactional-sms',limit,async req=>{
    const {shopId,planId}=planParam.parse(req.params);
    const actor=await owner(deps,req,shopId);
    return deps.scopedTx(shopId,async tx=>{
      await verifyOwnerTx(tx,shopId,actor);
      return {items:await posSmsEmiHistory(tx,shopId,planId)};
    });
  });
  app.post('/api/shops/:shopId/transactional-sms/:jobId/resend',limit,async req=>{
    const {shopId,jobId}=jobParam.parse(req.params);
    const actor=await owner(deps,req,shopId);
    const {reason}=z.strictObject({reason:z.string().trim().min(8).max(300)}).parse(req.body);
    return deps.ownerWriteTx(shopId,async tx=>{
      await verifyOwnerTx(tx,shopId,actor);
      const inserted=await manuallyRetryFailedSms(tx,shopId,jobId,actor,reason);
      return {queued:inserted};
    });
  });
}
