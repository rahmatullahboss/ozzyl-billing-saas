import pg,{type PoolClient} from 'pg';
import {config} from '../config.js';
import {HttpError} from '../http-error.js';
import {isIsolatedHrLeaveWriter,isHrLeaveCapabilityError} from './leave-decision-writer.js';
import {DB_TRANSACTION_LIMITS,isBrokenDatabaseConnection,isConfirmedCommitRejection,uncertainCommitError} from '../db-transaction-policy.js';

type Actor={id:string;shopId:string;role:string;active:boolean;sessionTokenHash:string};
const raw=process.env.HR_PAYROLL_DATABASE_URL??null;
const safe=!!raw&&isIsolatedHrLeaveWriter(config.databaseUrl,config.ownerUrl,raw,[
  config.authSessionDatabaseUrl,config.authControlDatabaseUrl,config.consentWriterDatabaseUrl,
  config.domainControlDatabaseUrl,config.cashRefundDatabaseUrl,config.commerceCapabilityDatabaseUrl,
  config.dealerDatabaseUrl,config.dealerPublicIntakeDatabaseUrl,
  process.env.G11_COUPON_CHECKOUT_DATABASE_URL,process.env.HR_LEAVE_DECISION_DATABASE_URL,process.env.HR_ROSTER_DATABASE_URL,process.env.HR_ENTITLEMENT_DATABASE_URL]);
const pool=safe?new pg.Pool({connectionString:raw!,max:2,idleTimeoutMillis:15000,
  connectionTimeoutMillis:DB_TRANSACTION_LIMITS.poolAcquireMs}):null;
pool?.on('error',()=>{});
const unavailable=()=>new HttpError(503,'HR_PAYROLL_WRITER_NOT_READY','নিরাপদ Payroll সাময়িকভাবে প্রস্তুত নয়');
async function checkRole(tx:PoolClient){
 const q=await tx.query(`SELECT r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolcreatedb
 AND NOT r.rolcreaterole AND NOT r.rolreplication AND NOT r.rolbypassrls
 AND current_user=session_user AND pg_has_role(session_user,'ozzyl_hr_payroll_writer','USAGE')
 AND NOT EXISTS(SELECT 1 FROM pg_roles other WHERE other.rolname NOT IN (session_user,'ozzyl_hr_payroll_writer')
   AND pg_has_role(session_user,other.oid,'MEMBER'))
 AND NOT has_any_column_privilege('ozzyl_app','public.hr_payroll_revisions','INSERT')
 AND has_column_privilege(session_user,'public.hr_payroll_revisions','revision','INSERT')
 AND NOT has_any_column_privilege(session_user,'public.hr_payroll_revisions','UPDATE')
 AND NOT has_table_privilege(session_user,'public.hr_payroll_revisions','DELETE')
 AND NOT has_any_column_privilege(session_user,'public.hr_roster_revisions','INSERT')
 AND NOT has_any_column_privilege(session_user,'public.hr_leave_entitlement_revisions','INSERT')
 AND NOT has_any_column_privilege(session_user,'public.hr_leave_requests','UPDATE')
 AND NOT has_any_column_privilege(session_user,'public.hr_employees','UPDATE')
 AND NOT has_column_privilege(session_user,'public.users','password_hash','SELECT')
 AND NOT has_column_privilege(session_user,'public.hr_employees','base_salary_minor','SELECT')
 AS allowed FROM pg_roles r WHERE r.rolname=session_user`);
 if(q.rows[0]?.allowed!==true)throw unavailable();
}
export async function scopedHrPayrollTx<T>(actor:Actor,checkOwner:(tx:PoolClient,actor:Actor,write:boolean)=>Promise<void>,
 callback:(tx:PoolClient)=>Promise<T>):Promise<T>{
 if(!pool)throw unavailable();
 let tx:PoolClient|undefined,begun=false,committing=false,discard=false;
 try{
  tx=await pool.connect();await tx.query('BEGIN');begun=true;
  await tx.query("SELECT set_config('statement_timeout',$1,true),set_config('lock_timeout',$2,true),set_config('idle_in_transaction_session_timeout',$3,true)",
   [DB_TRANSACTION_LIMITS.writeStatementMs+'ms',DB_TRANSACTION_LIMITS.lockMs+'ms',DB_TRANSACTION_LIMITS.idleInTransactionMs+'ms']);
  await checkRole(tx);await tx.query("SELECT set_config('app.shop_id',$1,true)",[actor.shopId]);
  await checkOwner(tx,actor,true);
  const result=await callback(tx);
  await checkOwner(tx,actor,true);
  committing=true;await tx.query('COMMIT');committing=false;begun=false;
  return result;
 }catch(error){
  if(committing&&!isConfirmedCommitRejection(error)){discard=true;throw uncertainCommitError(error);}
  if(isBrokenDatabaseConnection(error)){discard=true;throw unavailable();}
  if(begun&&tx)try{await tx.query('ROLLBACK');}catch{discard=true;}
  if(isHrLeaveCapabilityError(error))throw unavailable();
  throw error;
 }finally{if(tx)discard?tx.release(new Error('Unreliable payroll connection')):tx.release();}
}
export async function closeHrPayrollWriterForLocalQa(){
 if(config.production||process.env.HR_PAYROLL_LOCAL_QA!=='YES')throw Error('HR_PAYROLL_LOCAL_QA_ONLY');
 await pool?.end();
}
