import pg, {type PoolClient} from 'pg';
import {config} from './config.js';
import {HttpError} from './http-error.js';

/** Server-only trusted identity/control-plane SQL role, NOT a browser actor. */
const controlPool=config.authControlDatabaseUrl
  ?new pg.Pool({connectionString:config.authControlDatabaseUrl,max:3,
    connectionTimeoutMillis:3_000,idleTimeoutMillis:15_000})
  :null;
controlPool?.on('error',()=>{});

const unavailable=()=>new HttpError(503,'AUTH_CONTROL_WRITER_NOT_READY',
  'নিরাপদ অ্যাকাউন্ট পরিবর্তন সাময়িকভাবে বন্ধ');

const sameTarget=(a:URL,b:URL)=>
  a.protocol===b.protocol&&a.hostname===b.hostname&&
  a.port===b.port&&a.pathname===b.pathname;

export function isIsolatedAuthControlWriter(
  appUrl:string,ownerUrl:string,controlUrl:string,
  sessionUrl?:string|null,dealerUrl?:string|null,
  cashRefundUrl?:string|null,consentUrl?:string|null):boolean{
  try{
    const app=new URL(appUrl),owner=new URL(ownerUrl),control=new URL(controlUrl);
    if(!sameTarget(app,control)||
      !control.username||!control.password||
      !app.username||!owner.username||
      control.username===app.username||control.username===owner.username||
      control.username==='ozzyl_owner'||
      control.password===app.password||control.password===owner.password ||
      controlUrl===appUrl||controlUrl===ownerUrl)return false;
    for(const other of [sessionUrl,dealerUrl,cashRefundUrl,consentUrl]){
      if(!other)continue;
      const url=new URL(other);
      if(controlUrl===other||control.username===url.username||
        control.password===url.password)return false;
    }
    return true;
  }catch{return false;}
}

/**
 * This pool must never execute caller-supplied SQL or use a caller-supplied
 * role. All protected mutations are bound to preexisting validated routes.
 */
export async function authControlClient():Promise<PoolClient>{
  if(!controlPool||!config.authControlDatabaseUrl||
    !isIsolatedAuthControlWriter(config.databaseUrl,config.ownerUrl,
      config.authControlDatabaseUrl,config.authSessionDatabaseUrl,
      config.dealerDatabaseUrl,config.cashRefundDatabaseUrl,
      config.consentWriterDatabaseUrl))
    throw unavailable();
  let client:PoolClient|undefined;
  try{
    client=await controlPool.connect();
    const role=await client.query<{authorized:boolean}>(`
      SELECT session_user <> 'ozzyl_app'
        AND current_user=session_user
        AND pg_has_role(session_user,'ozzyl_auth_control_writer','USAGE')
        AND NOT pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER')
        AND NOT pg_has_role(session_user,'ozzyl_auth_session_writer','MEMBER')
        AND NOT pg_has_role(session_user,'ozzyl_consent_writer','MEMBER')
        AND NOT pg_has_role(session_user,'ozzyl_dealer_platform','MEMBER')
        AND r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolbypassrls
        AND NOT r.rolcreaterole AND NOT r.rolcreatedb
        AND NOT r.rolreplication AS authorized
      FROM pg_roles r WHERE r.rolname=session_user`);
    if(role.rows[0]?.authorized!==true)throw unavailable();
    return client;
  }catch{
    client?.release();
    throw unavailable();
  }
}

export async function scopedAuthControlTx<T>(
  shopId:string,work:(tx:PoolClient)=>Promise<T>
):Promise<T>{
  const client=await authControlClient();
  try{
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    const result=await work(client);
    await client.query('COMMIT');
    return result;
  }catch(error){
    await client.query('ROLLBACK').catch(()=>undefined);
    throw error;
  }finally{client.release();}
}

/**
 * Logout is a trusted identity mutation. The generic billing SQL role is
 * strictly read-only for sessions after the forward-only ACL rollout.
 * A missing/expired session is idempotently treated as already revoked.
 */
export async function revokeAuthenticatedSession(tokenHash:string):Promise<void>{
  const client=await authControlClient();
  try{
    await client.query('DELETE FROM public.sessions WHERE token_hash=$1',[tokenHash]);
  }finally{client.release();}
}

export async function closeAuthControlPoolForLocalQa(){
  if(process.env.AUTH062_LOCAL_ONLY!=='YES'||config.production)
    throw new Error('LOCAL_AUTH062_QA_ONLY');
  await controlPool?.end();
}
