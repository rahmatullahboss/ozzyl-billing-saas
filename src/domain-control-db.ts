import pg,{type PoolClient} from 'pg';
import {config} from './config.js';
import {HttpError} from './http-error.js';
import {DB_TRANSACTION_LIMITS,isBrokenDatabaseConnection,isConfirmedCommitRejection,
  uncertainCommitError} from './db-transaction-policy.js';

const controlPool=config.domainControlDatabaseUrl
  ?new pg.Pool({connectionString:config.domainControlDatabaseUrl,max:2,
    connectionTimeoutMillis:DB_TRANSACTION_LIMITS.poolAcquireMs,idleTimeoutMillis:15_000})
  :null;
controlPool?.on('error',()=>{});

const unavailable=()=>new HttpError(503,'DOMAIN_CONTROL_WRITER_NOT_READY',
  'নিরাপদ domain পরিবর্তন সাময়িকভাবে বন্ধ');
const sameTarget=(a:URL,b:URL)=>
  a.protocol===b.protocol&&a.hostname===b.hostname&&a.port===b.port&&a.pathname===b.pathname;

/** Dedicated server-side PostgreSQL identity; generic POS SQL can never inherit it. */
export function isolatedDomainControlCredential(appUrl:string,ownerUrl:string,writerUrl:string,
  excluded:readonly (string|null|undefined)[]=[]):boolean{
  try{
    const app=new URL(appUrl),owner=new URL(ownerUrl),writer=new URL(writerUrl);
    if(!sameTarget(app,writer)||!writer.username||!writer.password||
      writer.username==='ozzyl_owner'||writer.username===app.username||
      writer.username===owner.username||writer.password===app.password||
      writer.password===owner.password||writerUrl===appUrl||writerUrl===ownerUrl)return false;
    for(const value of excluded){
      if(!value)continue;
      const other=new URL(value);
      if(writer.username===other.username||writer.password===other.password)return false;
    }
    return true;
  }catch{return false;}
}

export async function domainControlWrite<T>(shopId:string,actorId:string,sessionHash:string,
  command:(tx:PoolClient)=>Promise<T>):Promise<T>{
  if(!controlPool||!config.domainControlDatabaseUrl||!/^[a-f0-9]{64}$/.test(sessionHash)||
    !isolatedDomainControlCredential(config.databaseUrl,config.ownerUrl,
      config.domainControlDatabaseUrl,[config.authSessionDatabaseUrl,
        config.authControlDatabaseUrl,config.consentWriterDatabaseUrl,
        config.cashRefundDatabaseUrl,config.dealerDatabaseUrl]))
    throw unavailable();
  let tx:PoolClient;
  try{tx=await controlPool.connect();}
  catch{throw unavailable();}
  let started=false,commitInFlight=false,discard=false;
  try{
    const role=await tx.query<{authorized:boolean}>(`
      SELECT session_user <> 'ozzyl_app' AND current_user=session_user
        AND pg_has_role(session_user,'ozzyl_domain_control_writer','USAGE')
        AND NOT pg_has_role('ozzyl_app','ozzyl_domain_control_writer','MEMBER')
        AND r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolbypassrls
        AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication
        AS authorized
      FROM pg_roles r WHERE r.rolname=session_user`);
    if(role.rows[0]?.authorized!==true)throw unavailable();
    await tx.query('BEGIN');
    started=true;
    await tx.query(
      "SELECT set_config('statement_timeout',$1,true),"+
      "set_config('lock_timeout',$2,true),"+
      "set_config('idle_in_transaction_session_timeout',$3,true)",
      [String(DB_TRANSACTION_LIMITS.writeStatementMs)+'ms',
        String(DB_TRANSACTION_LIMITS.lockMs)+'ms',
        String(DB_TRANSACTION_LIMITS.idleInTransactionMs)+'ms']);
    await tx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    // Called on every write, including completion of external provider requests.
    // The DB checks the real authenticated session, locks current owner membership,
    // and serializes subscription revocation until the command commits.
    await tx.query('SELECT public.domain_control_assert_owner($1,$2,$3)',
      [shopId,actorId,sessionHash]);
    const result=await command(tx);
    commitInFlight=true;
    await tx.query('COMMIT');
    commitInFlight=false;
    return result;
  }catch(error){
    if(commitInFlight&&!isConfirmedCommitRejection(error)){
      discard=true;
      throw uncertainCommitError(error);
    }
    if(isBrokenDatabaseConnection(error)){
      discard=true;
      throw error;
    }
    if(started){
      try{await tx.query('ROLLBACK');}
      catch{discard=true;}
    }
    if((error as {code?:string}).code==='42501')
      throw new HttpError(403,'DOMAIN_AUTHORIZATION_REVOKED',
        'মালিকের অনুমতি বা লগইন সেশন আর বৈধ নয়');
    throw error;
  }finally{
    if(discard)tx.release(new Error('Discard uncertain domain-control connection'));
    else tx.release();
  }
}

export async function closeDomainControlForLocalQa(){
  if(config.production||process.env.DOMAIN_CONTROL_LOCAL_QA!=='YES')
    throw Error('DOMAIN_CONTROL_LOCAL_QA_ONLY');
  await controlPool?.end();
}
