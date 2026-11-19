/**
 * G16 isolated, least-privilege transactional executor.
 * A00 must provision a non-superuser LOGIN inheriting ozzyl_g16_executor.
 * No fallback to ozzyl_app, owner, payout or other service credentials.
 */
import pg,{type PoolClient} from 'pg';
import {config} from '../config.js';
import {DB_TRANSACTION_LIMITS,isBrokenDatabaseConnection,
  isConfirmedCommitRejection,uncertainCommitError} from '../db-transaction-policy.js';

const url=process.env.G16_DATABASE_URL??null;
let connection:pg.Pool|null=null;
function executor():pg.Pool{
  if(!url)throw Object.assign(new Error('G16 executor disabled'),{code:'G16_EXECUTOR_UNAVAILABLE'});
  const expected=new URL(config.databaseUrl),given=new URL(url);
  if(expected.protocol!==given.protocol||expected.hostname!==given.hostname||
    expected.port!==given.port||expected.pathname!==given.pathname||
    expected.username===given.username||given.username==='ozzyl_owner')
    throw Object.assign(new Error('G16 executor credential mismatch'),{code:'G16_EXECUTOR_UNAVAILABLE'});
  if(!connection){
    connection=new pg.Pool({connectionString:url,max:3,
      idleTimeoutMillis:15000,connectionTimeoutMillis:DB_TRANSACTION_LIMITS.poolAcquireMs});
    connection.on('error',()=>{/* pg evicts a failed idle connection */});
  }
  return connection;
}
export async function scopedG16Tx<T>(shopId:string,fn:(tx:PoolClient)=>Promise<T>):Promise<T>{
  const client=await executor().connect();
  let commitInFlight=false,discard=false;
  try{
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('statement_timeout',$1,true),"+
      "set_config('lock_timeout',$2,true),"+
      "set_config('idle_in_transaction_session_timeout',$3,true)",
      [String(DB_TRANSACTION_LIMITS.writeStatementMs)+'ms',
       String(DB_TRANSACTION_LIMITS.lockMs)+'ms',
       String(DB_TRANSACTION_LIMITS.idleInTransactionMs)+'ms']);
    const principal=await client.query<{allowed:boolean}>(`
      SELECT session_user<> 'ozzyl_app'
        AND current_user=session_user
        AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
        AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole
        AS allowed
      FROM pg_roles r WHERE r.rolname=session_user`);
    if(principal.rows[0]?.allowed!==true)
      throw Object.assign(new Error('Dedicated G16 executor identity required'),
        {code:'G16_EXECUTOR_UNAVAILABLE'});
    await client.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    const value=await fn(client);
    commitInFlight=true;
    await client.query('COMMIT');
    commitInFlight=false;
    return value;
  }catch(error){
    if(commitInFlight&&!isConfirmedCommitRejection(error)){
      discard=true;throw uncertainCommitError(error);
    }
    if(isBrokenDatabaseConnection(error)){discard=true;throw error;}
    try{await client.query('ROLLBACK');}catch{discard=true;}
    throw error;
  }finally{
    if(discard)client.release(new Error('G16 connection state unknown'));
    else client.release();
  }
}
export async function endG16Pool():Promise<void>{if(connection){await connection.end();connection=null;}}
