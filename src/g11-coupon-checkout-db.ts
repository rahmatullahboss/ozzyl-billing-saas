/**
 * G11 coupon-enabled checkout database boundary. NOT YET USED BY HTTP.
 * A single dedicated LOGIN must inherit BOTH existing ozzyl_app and the
 * restricted NOLOGIN ozzyl_coupon_writer, with SET disabled for both grants.
 * This client is the SAME PostgreSQL connection for invoice/payment/stock/
 * audit/idempotency and coupon receipt, never an out-of-band sidecar write.
 * Exact two-role membership (INHERIT TRUE / SET FALSE / ADMIN FALSE)
 * is checked on EVERY coupon transaction, not merely during provisioning.
 * Unconfigured or wrong-role credentials fail closed. Normal billing uses
 * src/db.ts and is never dependent on this optional pool.
 */
import pg,{type PoolClient} from 'pg';
import {config} from './config.js';
import {DB_TRANSACTION_LIMITS,isBrokenDatabaseConnection,isConfirmedCommitRejection,uncertainCommitError} from './db-transaction-policy.js';

const connection=process.env.G11_COUPON_CHECKOUT_DATABASE_URL??null;
const couponPool=connection?
  new pg.Pool({connectionString:connection,max:3,idleTimeoutMillis:15000,connectionTimeoutMillis:DB_TRANSACTION_LIMITS.poolAcquireMs}):null;
if(couponPool)couponPool.on('error',()=>{/* Closed idle connection; next request fails closed. */});
function sameTarget(x:URL,y:URL){
  return x.protocol===y.protocol&&x.hostname===y.hostname&&
    x.port===y.port&&x.pathname===y.pathname;
}
const unavailable=():Error&{statusCode:number;code:string}=>
  Object.assign(new Error('Coupon checkout writer unavailable'),
    {statusCode:503,code:'G11_COUPON_CHECKOUT_WRITER_NOT_READY'});
function safeCredential():void{
  if(!connection||!couponPool)throw unavailable();
  try{
    const writer=new URL(connection),ordinary=new URL(config.databaseUrl);
    // The production HTTP container deliberately has NO migration-owner
    // credential. The only authoritative live DB target is DATABASE_URL;
    // compare the owner target only when explicitly provided (e.g. QA).
    const configuredOwner=process.env.DATABASE_OWNER_URL?
      new URL(process.env.DATABASE_OWNER_URL):null;
    const forbidden=[
      config.databaseUrl,config.ownerUrl,
      config.authSessionDatabaseUrl,config.authControlDatabaseUrl,
      config.consentWriterDatabaseUrl,config.cashRefundDatabaseUrl,
      config.dealerDatabaseUrl
    ];
    if(!sameTarget(writer,ordinary)||
      (configuredOwner!==null&&!sameTarget(writer,configuredOwner))||
      !writer.username||writer.username===ordinary.username||
      writer.username==='ozzyl_owner'||
      (configuredOwner!==null&&writer.username===configuredOwner.username)||
      !writer.password||
      forbidden.some(v=>v!==null&&v===connection))
      throw unavailable();
  }catch{throw unavailable();}
}
/** Only the future coupon-enabled checkout path may call this.
 * DO NOT expose the PoolClient to unrelated direct SQL routes.
 */
export async function scopedG11CouponCheckoutTx<T>(
  shopId:string,action:(tx:PoolClient)=>Promise<T>
):Promise<T>{
  safeCredential();
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shopId))
    throw unavailable();
  const client=await couponPool!.connect().catch(()=>{throw unavailable();});
  let commitInFlight=false;
  let discardClient=false;
  try{
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('statement_timeout',$1,true),"+
      "set_config('lock_timeout',$2,true),"+
      "set_config('idle_in_transaction_session_timeout',$3,true)",
      [String(DB_TRANSACTION_LIMITS.writeStatementMs)+'ms',
       String(DB_TRANSACTION_LIMITS.lockMs)+'ms',
       String(DB_TRANSACTION_LIMITS.idleInTransactionMs)+'ms']);
    const proof=await client.query<{allowed:boolean}>(`
      SELECT session_user=current_user
        AND session_user NOT IN ('ozzyl_app','ozzyl_owner')
        AND pg_has_role(session_user,'ozzyl_coupon_writer','USAGE')
        AND pg_has_role(session_user,'ozzyl_app','USAGE')
        AND NOT pg_has_role(session_user,'ozzyl_auth_control_writer','MEMBER')
        AND NOT pg_has_role(session_user,'ozzyl_consent_writer','MEMBER')
        AND NOT pg_has_role(session_user,'ozzyl_auth_session_writer','MEMBER')
        AND NOT pg_has_role(session_user,'ozzyl_cash_refund_executor','MEMBER')
        AND NOT pg_has_role(session_user,'ozzyl_dealer_platform','MEMBER')
        AND rol.rolcanlogin AND rol.rolinherit AND NOT rol.rolreplication
        AND NOT rol.rolsuper AND NOT rol.rolcreaterole
        AND NOT rol.rolbypassrls AND NOT rol.rolcreatedb
        -- Exactly two direct memberships are allowed. A delegated extra
        -- role, ADMIN option or SET ROLE privilege must NEVER reach the
        -- coupon+financial writer connection.
        AND (SELECT COUNT(*) FROM pg_auth_members member
             WHERE member.member=rol.oid)=2
        AND (SELECT COUNT(*) FROM pg_auth_members member
             JOIN pg_roles granted ON granted.oid=member.roleid
             WHERE member.member=rol.oid
               AND granted.rolname IN ('ozzyl_app','ozzyl_coupon_writer')
               AND member.inherit_option
               AND NOT member.set_option
               AND NOT member.admin_option)=2 AS allowed
      FROM pg_roles rol WHERE rol.rolname=session_user`);
    if(proof.rows[0]?.allowed!==true)throw unavailable();
    await client.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    const result=await action(client);
    commitInFlight=true;
    await client.query('COMMIT');
    commitInFlight=false;
    return result;
  }catch(error){
    if(commitInFlight&&!isConfirmedCommitRejection(error)){
      discardClient=true;
      throw uncertainCommitError(error);
    }
    if(isBrokenDatabaseConnection(error)){
      discardClient=true;
      throw error;
    }
    try{await client.query('ROLLBACK');}catch{discardClient=true;}
    throw error;
  }finally{
    if(discardClient)client.release(new Error('Discard unreliable coupon checkout connection'));
    else client.release();
  }
}
/** Local synthetic QA teardown only; no production pool lifecycle side effect. */
export async function closeG11CouponPoolForLocalQa(){
  if(process.env.G11_COUPON065_LOCAL_ONLY!=='YES')throw unavailable();
  await couponPool?.end();
}
