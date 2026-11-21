/** Explicit one-shot executor: a bounded, per-shop queue, no owner bearer or background timer. */
import type {Pool} from 'pg';
import {z} from 'zod';

export type ExpiryOutcome={invoiceId:string;result:'EXPIRED'|'CLOSED'|'NOT_DUE'|'NOT_AUTHORIZED'|'NOT_ACTIVE'|'DEFERRED'|'MANUAL_REVIEW'|'ERROR';code?:string};
const outcomes=new Set(['EXPIRED','CLOSED','NOT_DUE','NOT_AUTHORIZED','NOT_ACTIVE','DEFERRED','MANUAL_REVIEW']);
export async function runAuthorizedReservationExpiry(pool:Pick<Pool,'connect'>,shopId:string,limit=50):Promise<ExpiryOutcome[]>{
 if(!z.uuid().safeParse(shopId).success||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('G16_AUTO_EXPIRY_SCOPE_INVALID');
 const c=await pool.connect();
 try{
  const schema=(await c.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_assert_expiry_worker_scope(uuid)') IS NOT NULL AND to_regclass('public.g16_expiry_attempt_state') IS NOT NULL AS ready")).rows[0];
  if(!schema?.ready)throw Error('G16_AUTO_EXPIRY_SCOPE_SCHEMA_PENDING');
  const role=(await c.query<{valid:boolean}>(`SELECT session_user=current_user AND pg_has_role(session_user,'ozzyl_g16_expiry_executor','USAGE')
   AND NOT pg_has_role(session_user,'ozzyl_g16_executor','MEMBER') AND NOT pg_has_role(session_user,'ozzyl_g16_bill_poster','MEMBER')
   AND session_user<>'ozzyl_app' AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname=session_user
    AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication) AS valid`)).rows[0];
  if(!role?.valid)throw Error('G16_AUTO_EXPIRY_DEDICATED_LOGIN_REQUIRED');
  const scoped=async<T>(work:()=>Promise<T>):Promise<T>=>{
   await c.query('BEGIN');
   try{
    await c.query("SET LOCAL lock_timeout='5s'");
    await c.query("SET LOCAL statement_timeout='30s'");
    await c.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    const result=await work();await c.query('COMMIT');return result;
   }catch(e){await c.query('ROLLBACK');throw e;}
  };
  const due=await scoped(async()=>(await c.query<{invoice_id:string}>('SELECT invoice_id FROM public.g16_due_auto_expiry_orders($1,$2)',[shopId,limit])).rows);
  if(due.length>limit||due.some(x=>!z.uuid().safeParse(x.invoice_id).success)||new Set(due.map(x=>x.invoice_id)).size!==due.length)throw Error('G16_AUTO_EXPIRY_QUEUE_INVALID');
  const results:ExpiryOutcome[]=[];
  for(const {invoice_id:invoiceId} of due){
   try{
    const result=await scoped(async()=>{
     const r=(await c.query<{result:string}>('SELECT public.g16_expire_original_authorized_order($1,$2) AS result',[shopId,invoiceId])).rows[0]?.result;
     if(typeof r==='string'&&/^ERROR:[A-Z0-9_]{1,100}$/.test(r))return {result:'ERROR' as const,code:r.slice(6)};
     if(!r||!outcomes.has(r))throw Error('G16_AUTO_EXPIRY_RESULT_INVALID');
     return {result:r as ExpiryOutcome['result']};
    });
    results.push({invoiceId,...result});
   }catch(e){
    const error=e as {code?:string;message?:string};
    const code=typeof error.message==='string'&&/^G16_[A-Z0-9_]+$/.test(error.message)?error.message:typeof error.code==='string'&&/^[0-9A-Z]{5}$/.test(error.code)?error.code:'G16_AUTO_EXPIRY_FAILED';
    results.push({invoiceId,result:'ERROR',code});
   }
  }
  return results;
 }finally{c.release();}
}
