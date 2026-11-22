/**
 * G10 dedicated canonical exchange transaction runner. Provisional 079 only.
 * This is NOT another financial writer: original return/stock and replacement
 * checkout/payment writers all use this exact PG client and one COMMIT.
 * No public registration, no background retries after ambiguous COMMIT.
 */
import pg,{type PoolClient} from 'pg';
import {config} from '../config.js';
import {readG10SchemaReadiness,requireG10AllocationSchema} from './exchange-schema-readiness.js';
import {DB_TRANSACTION_LIMITS,isBrokenDatabaseConnection,
  isConfirmedCommitRejection,uncertainCommitError} from '../db-transaction-policy.js';

const connection=process.env.G10_EXCHANGE_DATABASE_URL??null;
const exchangePool=connection?new pg.Pool({
  connectionString:connection,max:2,idleTimeoutMillis:15000,
  connectionTimeoutMillis:DB_TRANSACTION_LIMITS.poolAcquireMs
}):null;
exchangePool?.on('error',()=>{/* unreliable idle client already discarded */});
const notReady=()=>Object.assign(new Error('G10 exchange executor unavailable'),
  {code:'G10_EXCHANGE_EXECUTOR_UNAVAILABLE',statusCode:503});
const same=(a:URL,b:URL)=>a.protocol===b.protocol&&a.hostname===b.hostname&&
  a.port===b.port&&a.pathname===b.pathname;
function validateConnection(){
  if(process.env.OZZYL_G10_EXCHANGE_ENABLED!=='true'||!connection||!exchangePool)
    throw notReady();
  try{
    const special=new URL(connection),app=new URL(config.databaseUrl);
    const owner=process.env.DATABASE_OWNER_URL?
      new URL(process.env.DATABASE_OWNER_URL):null;
    if(!same(special,app)||(owner&&!same(special,owner))||
      !special.username||!special.password||
      special.username===app.username||special.username==='ozzyl_owner'||
      (owner&&special.username===owner.username)||
      [config.databaseUrl,config.ownerUrl,config.cashRefundDatabaseUrl,
        config.authSessionDatabaseUrl,config.authControlDatabaseUrl,
        config.consentWriterDatabaseUrl,config.dealerDatabaseUrl,
        process.env.G11_COUPON_CHECKOUT_DATABASE_URL??null]
        .some(v=>v!==null&&v===connection))
      throw notReady();
  }catch{throw notReady();}
}
export async function scopedG10ExchangeTx<T>(
  shopId:string,operation:(tx:PoolClient)=>Promise<T>
):Promise<T>{
  validateConnection();
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(shopId))
    throw notReady();
  const tx=await exchangePool!.connect().catch(()=>{throw notReady();});
  let committing=false,discard=false;
  try{
    await tx.query('BEGIN');
    await tx.query(
      "SELECT set_config('statement_timeout',$1,true),"+
      "set_config('lock_timeout',$2,true),"+
      "set_config('idle_in_transaction_session_timeout',$3,true)",
      [String(DB_TRANSACTION_LIMITS.writeStatementMs)+'ms',
       String(DB_TRANSACTION_LIMITS.lockMs)+'ms',
       String(DB_TRANSACTION_LIMITS.idleInTransactionMs)+'ms']);
    requireG10AllocationSchema(await readG10SchemaReadiness(tx));
    const proof=await tx.query<{allowed:boolean}>(`
      SELECT session_user=current_user
        AND session_user NOT IN ('ozzyl_app','ozzyl_owner')
        AND rol.rolcanlogin AND rol.rolinherit
        AND NOT rol.rolsuper AND NOT rol.rolbypassrls
        AND NOT rol.rolcreaterole AND NOT rol.rolcreatedb
        AND NOT rol.rolreplication
        AND pg_has_role(session_user,'ozzyl_app','USAGE')
        AND pg_has_role(session_user,'ozzyl_exchange_writer','USAGE')
        -- Only the normal two restricted grants, or precisely a third
        -- existing physical-cash-refund executor grant for G10 cash splits.
        -- This must NOT permit unrelated role membership/SET/ADMIN.
        AND (SELECT count(*) FROM pg_auth_members m WHERE m.member=rol.oid)
          =(CASE WHEN pg_has_role(session_user,'ozzyl_cash_refund_executor','USAGE')
              THEN 3 ELSE 2 END)
        AND (SELECT count(*) FROM pg_auth_members m
             JOIN pg_roles granted ON granted.oid=m.roleid
             WHERE m.member=rol.oid
               AND granted.rolname IN ('ozzyl_app','ozzyl_exchange_writer',
                 'ozzyl_cash_refund_executor')
               AND m.inherit_option AND NOT m.set_option
               AND NOT m.admin_option)
          =(CASE WHEN pg_has_role(session_user,'ozzyl_cash_refund_executor','USAGE')
              THEN 3 ELSE 2 END) AS allowed
      FROM pg_roles rol WHERE rol.rolname=session_user`);
    if(proof.rows[0]?.allowed!==true)throw notReady();
    await tx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    const result=await operation(tx);
    committing=true;
    await tx.query('COMMIT');
    committing=false;
    return result;
  }catch(e){
    if(committing&&!isConfirmedCommitRejection(e)){
      discard=true;throw uncertainCommitError(e);
    }
    if(isBrokenDatabaseConnection(e)){discard=true;throw e;}
    try{await tx.query('ROLLBACK');}catch{discard=true;}
    throw e;
  }finally{
    if(discard)tx.release(new Error('G10 exchange transaction connection unreliable'));
    else tx.release();
  }
}
export async function closeG10ExchangePoolForLocalQa(){
  if(process.env.G10_EXCHANGE079_LOCAL_ONLY!=='YES')throw notReady();
  await exchangePool?.end();
}
