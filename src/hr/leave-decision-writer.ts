import pg,{type PoolClient} from 'pg';
import {config} from '../config.js';
import {HttpError} from '../http-error.js';
import {DB_TRANSACTION_LIMITS,isBrokenDatabaseConnection,
  isConfirmedCommitRejection,uncertainCommitError} from '../db-transaction-policy.js';

type DecisionActor={id:string;shopId:string;role:string;sessionTokenHash:string};
const rawWriterUrl=process.env.HR_LEAVE_DECISION_DATABASE_URL??null;
// Never even construct a pool for an untrusted/mispointed capability DSN;
// this keeps unrelated POS routes independent from a bad HR-only setting.
const writerConfigSafe=!!rawWriterUrl&&isIsolatedHrLeaveWriter(
  config.databaseUrl,config.ownerUrl,rawWriterUrl,[
    config.authSessionDatabaseUrl,config.authControlDatabaseUrl,
    config.consentWriterDatabaseUrl,config.domainControlDatabaseUrl,
    config.cashRefundDatabaseUrl,config.commerceCapabilityDatabaseUrl,
    config.dealerDatabaseUrl,config.dealerPublicIntakeDatabaseUrl,
    process.env.G11_COUPON_CHECKOUT_DATABASE_URL,process.env.HR_ROSTER_DATABASE_URL,process.env.HR_ENTITLEMENT_DATABASE_URL,process.env.HR_PAYROLL_DATABASE_URL]);
const writerPool=writerConfigSafe?new pg.Pool({connectionString:rawWriterUrl!,max:2,
  idleTimeoutMillis:15000,connectionTimeoutMillis:DB_TRANSACTION_LIMITS.poolAcquireMs}):null;
writerPool?.on('error',()=>{/* idle broken connections are removed by pg; no credential logs */});

const unavailable=()=>new HttpError(503,'HR_LEAVE_DECISION_WRITER_NOT_READY',
  'নিরাপদ Leave Approval সাময়িকভাবে প্রস্তুত নয়');
const rejected=()=>new HttpError(403,'HR_LEAVE_OWNER_SESSION_REVOKED',
  'বর্তমান অনুমোদন পুনরায় যাচাই করা যায়নি');
/** Pure, bounded mapping of known SQL capability/authentication failures. */
export function isHrLeaveCapabilityError(error:unknown):boolean{
  const code=(error as {code?:unknown}|null)?.code;
  // Missing SQL role/schema/privilege or a refused standalone writer login
  // is an operator readiness issue, not a user-facing database exception.
  return code==='42501'||code==='42704'||code==='42P01'||code==='42703'||
    code==='28P01'||code==='28000'||code==='3D000'||code==='53300';
}

function sameDb(a:URL,b:URL){
  return a.protocol===b.protocol&&a.hostname===b.hostname&&
    a.port===b.port&&a.pathname===b.pathname;
}
function dbLogin(uri:URL):{user:string;password:string}{
  // pg connection-string parsing percent-decodes credentials. Compare
  // decoded identity to block equivalent percent-encoded credential reuse.
  return {user:decodeURIComponent(uri.username),
    password:decodeURIComponent(uri.password)};
}
function safeWriterDsnOptions(uri:URL):boolean{
  // Reject connection-string query overrides of user/password/host/port/db,
  // client-side SET options, duplicate parameters and unsafe TLS downgrades.
  // Owner may use supported TLS/connectivity options where required.
  const allowed=new Set(['sslmode','sslrootcert','sslcert','sslkey',
    'application_name','connect_timeout','channel_binding']);
  const seen=new Set<string>();
  if(uri.hash)return false;
  for(const [key,value] of uri.searchParams){
    if(!allowed.has(key)||seen.has(key)||!value)return false;
    if(key==='sslmode'&&!['require','verify-ca','verify-full'].includes(value))
      return false;
    if(key==='channel_binding'&&!['require','prefer'].includes(value))
      return false;
    seen.add(key);
  }
  return true;
}
/** Pure configuration guard: no network, credential changes or fallback. */
export function isIsolatedHrLeaveWriter(appUrl:string,ownerUrl:string,writerUrl:string,
  otherPrivilegedUrls:readonly (string|null|undefined)[]=[]):boolean{
  try{
    const app=new URL(appUrl),owner=new URL(ownerUrl),writer=new URL(writerUrl);
    const a=dbLogin(app),o=dbLogin(owner),w=dbLogin(writer);
    if(!safeWriterDsnOptions(writer)||!sameDb(app,writer)||!a.user||!o.user||
       !w.user||!w.password||!a.password||
       w.user==='ozzyl_app'||w.user==='ozzyl_owner'||
       w.user===a.user||w.user===o.user||
       w.password===a.password||w.password===o.password||
       writerUrl===appUrl||writerUrl===ownerUrl)return false;
    for(const otherUrl of otherPrivilegedUrls){
      if(!otherUrl)continue;
      const other=dbLogin(new URL(otherUrl));
      if(w.user===other.user||w.password===other.password||
         writerUrl===otherUrl)return false;
    }
    return true;
  }catch{return false;}
}

async function checkRole(client:PoolClient):Promise<void>{
  const r=await client.query<{allowed:boolean}>(`
    SELECT r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolcreatedb
       AND NOT r.rolcreaterole AND NOT r.rolreplication AND NOT r.rolbypassrls
       AND session_user=current_user
       AND session_user NOT IN ('ozzyl_app','ozzyl_owner')
       AND pg_has_role(session_user,'ozzyl_hr_leave_decision_writer','USAGE')
       AND NOT pg_has_role(session_user,'ozzyl_app','MEMBER')
       AND NOT pg_has_role(session_user,'ozzyl_owner','MEMBER')
       AND NOT pg_has_role('ozzyl_app','ozzyl_hr_leave_decision_writer','MEMBER')
       AND NOT has_column_privilege('ozzyl_app',
           'public.hr_leave_requests','status','UPDATE')
       AND NOT has_any_column_privilege(session_user,
           'public.hr_leave_requests','INSERT')
       AND NOT has_table_privilege(session_user,
           'public.hr_leave_requests','DELETE')
       AND NOT has_column_privilege(session_user,
           'public.hr_leave_requests','reason','UPDATE')
       AND NOT has_any_column_privilege(session_user,
           'public.sessions','INSERT')
       AND NOT has_column_privilege(session_user,
           'public.users','password_hash','UPDATE')
       AND NOT has_column_privilege(session_user,
           'public.memberships','active','UPDATE')
       AND NOT has_column_privilege(session_user,
           'public.shops','subscription_mode','UPDATE')
       AND NOT EXISTS(
         SELECT 1 FROM pg_roles other
         WHERE other.rolname IN (
           'ozzyl_auth_session_writer','ozzyl_auth_control_writer',
           'ozzyl_consent_writer','ozzyl_dealer_platform',
           'ozzyl_cash_refund_executor','ozzyl_commerce_capability_writer','ozzyl_hr_roster_writer','ozzyl_hr_entitlement_writer','ozzyl_hr_payroll_writer')
         AND pg_has_role(session_user,other.rolname,'MEMBER')
       ) AS allowed
    FROM pg_roles r WHERE r.rolname=session_user`);
  if(r.rows[0]?.allowed!==true)throw unavailable();
}

async function checkOwnerSession(client:PoolClient,actor:DecisionActor):Promise<void>{
  if(actor.role!=='OWNER'||typeof actor.id!=='string'||!actor.id||
     typeof actor.sessionTokenHash!=='string'||!/^[a-f0-9]{64}$/.test(actor.sessionTokenHash))
    throw rejected();
  const result=await client.query(`
    SELECT 1 FROM public.sessions s
    JOIN public.users u ON u.id=s.user_id
    JOIN public.memberships m ON m.user_id=u.id
    JOIN public.shops sh ON sh.id=m.shop_id
    WHERE s.token_hash=$1 AND s.user_id=$2
      AND s.expires_at>clock_timestamp() AND u.email_verified_at IS NOT NULL
      AND m.shop_id=$3 AND m.role='OWNER'
      AND m.active=true AND m.invite_revoked_at IS NULL
    LIMIT 1`,[actor.sessionTokenHash,actor.id,actor.shopId]);
  if(!result.rows[0])throw rejected();
}

/**
 * Restricted, independent server-only authority for PENDING->terminal
 * Leave decisions. No generic POS DB fallback or SET ROLE. The browser
 * never receives the database credential or the session digest.
 */
export async function scopedHrLeaveDecisionTx<T>(actor:DecisionActor,
  callback:(client:PoolClient)=>Promise<T>):Promise<T>{
  if(!writerConfigSafe||!writerPool)throw unavailable();
  let client:PoolClient|undefined;
  let begun=false,committing=false,discard=false;
  try{
    try{client=await writerPool.connect();}
    catch(error){
      // Authentication failures and exhausted/paused executor slots must not
      // expose connection diagnostics, secrets, or cause an approval fallback.
      if(isHrLeaveCapabilityError(error)||isBrokenDatabaseConnection(error))
        throw unavailable();
      throw error;
    }
    await client.query('BEGIN');
    begun=true;
    await client.query(
      "SELECT set_config('statement_timeout',$1,true),"+
      "set_config('lock_timeout',$2,true),"+
      "set_config('idle_in_transaction_session_timeout',$3,true)",
      [String(DB_TRANSACTION_LIMITS.writeStatementMs)+'ms',
       String(DB_TRANSACTION_LIMITS.lockMs)+'ms',
       String(DB_TRANSACTION_LIMITS.idleInTransactionMs)+'ms']
    );
    try{
      await checkRole(client);
      await client.query("SELECT set_config('app.shop_id',$1,true)",[actor.shopId]);
      await checkOwnerSession(client,actor);
    }catch(error){
      if(isHrLeaveCapabilityError(error))throw unavailable();
      throw error;
    }
    const result=await callback(client);
    // Recheck current session and membership after any employee advisory-lock
    // wait, immediately before commit. This reduces (but cannot eliminate)
    // a simultaneous revocation/commit race without a shared lock protocol.
    try{await checkOwnerSession(client,actor);}
    catch(error){
      if(isHrLeaveCapabilityError(error))throw unavailable();
      throw error;
    }
    // No automatic replay on an uncertain COMMIT.
    committing=true;
    await client.query('COMMIT');
    committing=false;begun=false;
    return result;
  }catch(error){
    if(committing&&!isConfirmedCommitRejection(error)){
      discard=true;
      throw uncertainCommitError(error);
    }
    if(isBrokenDatabaseConnection(error)){
      discard=true;
      throw unavailable();
    }
    if(isHrLeaveCapabilityError(error)){
      // A permission change during the transaction invalidates the writer
      // boundary. Roll back (if possible) and report a stable readiness code.
      if(begun&&client){
        try{await client.query('ROLLBACK');}catch{discard=true;}
      }
      throw unavailable();
    }
    if(begun&&client){
      try{await client.query('ROLLBACK');}catch{discard=true;}
    }
    throw error;
  }finally{
    if(client){if(discard)client.release(new Error('Unreliable HR Leave decision connection'));
      else client.release();}
  }
}

/** Local disposable QA cleanup only; never expose over public HTTP. */
export async function closeHrLeaveWriterForLocalQa():Promise<void>{
  if(config.production||process.env.HR_LEAVE_LOCAL_QA!=='YES')
    throw new Error('HR_LEAVE_LOCAL_QA_ONLY');
  await writerPool?.end();
}
