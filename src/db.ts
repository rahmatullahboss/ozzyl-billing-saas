import pg, { type PoolClient } from 'pg';
import { config } from './config.js';
import {DB_TRANSACTION_LIMITS,isBrokenDatabaseConnection,isConfirmedCommitRejection,uncertainCommitError} from './db-transaction-policy.js';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 8,
  idleTimeoutMillis: 15_000,connectionTimeoutMillis:DB_TRANSACTION_LIMITS.poolAcquireMs });

// A separate login with narrowly granted payout permissions is deliberately
// required. A generic ozzyl_app SQL session must never be able to SET ROLE into
// this executor or use the SECURITY DEFINER physical cash outflow function.
const commerceCapabilityPool=config.commerceCapabilityDatabaseUrl
  ? new pg.Pool({connectionString:config.commerceCapabilityDatabaseUrl,max:2,
    idleTimeoutMillis:15_000,connectionTimeoutMillis:DB_TRANSACTION_LIMITS.poolAcquireMs})
  : null;
const cashRefundPool = config.cashRefundDatabaseUrl
  ? new pg.Pool({connectionString:config.cashRefundDatabaseUrl,max:2,idleTimeoutMillis:15_000,
    connectionTimeoutMillis:DB_TRANSACTION_LIMITS.poolAcquireMs})
  : null;
// node-postgres emits errors for idle clients during network outages. Without
// listeners, an idle socket failure can terminate the entire API process.
// pg removes the broken client; the next request obtains a fresh connection.
pool.on('error',()=>{/* no raw DB diagnostics or credentials in public logs */});
cashRefundPool?.on('error',()=>{/* pool has already discarded the idle client */});
commerceCapabilityPool?.on('error',()=>{/* pool has already discarded the idle client */});

type TxOptions={isolation?:'REPEATABLE READ';readOnly?:boolean};
async function transaction<T>(connection:pg.Pool,shopId:string,
  handler:(tx:PoolClient)=>Promise<T>,options:TxOptions,
  executor:'refund'|'commerce'|null):Promise<T>{
  const client=await connection.connect();
  let commitInFlight=false;
  let discardClient=false;
  try{
    const begin=options.isolation==='REPEATABLE READ'?'BEGIN ISOLATION LEVEL REPEATABLE READ':'BEGIN';
    await client.query(begin+(options.readOnly?' READ ONLY':''));
    // F6: bound server work and lock waits inside THIS transaction only.
    // Do not set session-level GUCs: a pooled client could leak settings to
    // another tenant. Longer report statements use a separate bounded profile.
    await client.query(
      "SELECT set_config('statement_timeout',$1,true),"+
      "set_config('lock_timeout',$2,true),"+
      "set_config('idle_in_transaction_session_timeout',$3,true)",
      [String(options.readOnly?DB_TRANSACTION_LIMITS.reportStatementMs:
        DB_TRANSACTION_LIMITS.writeStatementMs)+'ms',
       String(DB_TRANSACTION_LIMITS.lockMs)+'ms',
       String(DB_TRANSACTION_LIMITS.idleInTransactionMs)+'ms']
    );
    if(executor){
      // A role name or caller-written app.shop_id is not proof of the HTTP actor.
      // The *separate LOGIN credential* (held server-side, never by ozzyl_app)
      // is the privilege boundary; this guard prevents accidental use of the
      // generic app credential, a superuser or the schema-owner connection.
      const group=executor==='refund'?'ozzyl_cash_refund_executor':
        'ozzyl_commerce_capability_writer';
      const role=await client.query<{allowed:boolean}>(
        "SELECT session_user NOT IN ('ozzyl_app','ozzyl_owner') AND current_user = session_user "+
        "AND pg_has_role(session_user,$1,'USAGE') "+
        "AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AS allowed "+
        "FROM pg_roles r WHERE r.rolname=session_user",[group]);
      if(role.rows[0]?.allowed!==true)
        throw Object.assign(new Error('Restricted commerce executor identity unavailable'),
          {code:executor==='refund'?'CASH_REFUND_EXECUTOR_UNAVAILABLE':
             'COMMERCE_CAPABILITY_EXECUTOR_UNAVAILABLE'});
    }
    await client.query("SELECT set_config('app.shop_id', $1, true)", [shopId]);
    const value=await handler(client);
    commitInFlight=true;
    await client.query('COMMIT');
    commitInFlight=false;
    return value;
  }catch(error){
    // A connection failure during COMMIT is not proof of rollback. In
    // particular, never replay a refund, collection or stock mutation here.
    // The HTTP/domain caller must resolve persisted idempotency evidence.
    // A broken transport cannot reliably execute ROLLBACK; discard the
    // connection immediately rather than waiting indefinitely on another SQL.
    if(commitInFlight && !isConfirmedCommitRejection(error)){
      discardClient=true;
      throw uncertainCommitError(error);
    }
    if(isBrokenDatabaseConnection(error)){
      discardClient=true;
      throw error;
    }
    try{await client.query('ROLLBACK');}
    catch{discardClient=true;}
    throw error;
  }finally{
    if(discardClient)client.release(new Error('Discard unreliable PostgreSQL connection'));
    else client.release();
  }
}

export async function scopedTx<T>(shopId:string,handler:(tx:PoolClient)=>Promise<T>,
  options:TxOptions={}):Promise<T>{
  return transaction(pool,shopId,handler,options,null);
}

/** Owner-authenticated HTTP payout only: all writes are in one DB transaction. */
export async function scopedCashRefundTx<T>(shopId:string,handler:(tx:PoolClient)=>Promise<T>):Promise<T>{
  if(!cashRefundPool||!config.cashRefundDatabaseUrl)
    throw Object.assign(new Error('Cash refund executor is not configured'),
      {code:'CASH_REFUND_EXECUTOR_UNAVAILABLE'});
  const app=new URL(config.databaseUrl),executor=new URL(config.cashRefundDatabaseUrl);
  const owner=new URL(config.ownerUrl);
  // PostgreSQL URLs use a non-special scheme: URL.origin is often 'null'.
  // Compare each target component explicitly to prevent cross-database writes.
  if(executor.protocol!==app.protocol||executor.hostname!==app.hostname||
      executor.port!==app.port||executor.pathname!==app.pathname||
      executor.username===app.username||executor.username===owner.username||
      config.cashRefundDatabaseUrl===config.databaseUrl||
      config.cashRefundDatabaseUrl===config.ownerUrl)
    throw Object.assign(new Error('Cash refund executor target/role is not isolated'),
      {code:'CASH_REFUND_EXECUTOR_UNAVAILABLE'});
  return transaction(cashRefundPool,shopId,handler,{},'refund');
}
/** Opt-in settings command authority; no generic app, owner or refund executor fallback. */
export async function scopedCommerceCapabilityTx<T>(
  shopId:string,handler:(tx:PoolClient)=>Promise<T>):Promise<T>{
  const configured=config.commerceCapabilityDatabaseUrl;
  if(!commerceCapabilityPool||!configured)
    throw Object.assign(new Error('Shop capability authority is not configured'),
      {code:'COMMERCE_CAPABILITY_EXECUTOR_UNAVAILABLE'});
  const app=new URL(config.databaseUrl),owner=new URL(config.ownerUrl),
    writer=new URL(configured);
  if(writer.protocol!==app.protocol||writer.hostname!==app.hostname||
      writer.port!==app.port||writer.pathname!==app.pathname||
      writer.username===app.username||writer.username===owner.username||
      configured===config.databaseUrl||configured===config.ownerUrl||
      configured===config.cashRefundDatabaseUrl)
    throw Object.assign(new Error('Shop capability restricted DB login is unsafe'),
      {code:'COMMERCE_CAPABILITY_EXECUTOR_UNAVAILABLE'});
  return transaction(commerceCapabilityPool,shopId,handler,{},'commerce');
}
