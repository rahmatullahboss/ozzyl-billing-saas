import pg, {type PoolClient} from 'pg';
import {config} from './config.js';
import {HttpError} from './http-error.js';

/**
 * Session minting is an identity-plane operation, not a tenant SQL operation.
 * A distinct LOGIN inheriting ONLY ozzyl_auth_session_writer may INSERT a
 * session; the generic ozzyl_app SQL credential may only read sessions.
 * Logout/revocation must use the independent identity-control writer.
 * No credential fallback, SET ROLE, SECURITY DEFINER or client-supplied actor.
 */
const sessionWriterPool=config.authSessionDatabaseUrl
  ?new pg.Pool({connectionString:config.authSessionDatabaseUrl,max:2,
      idleTimeoutMillis:15_000,connectionTimeoutMillis:3_000})
  :null;
// node-postgres emits an 'error' on a disconnected IDLE client. Without an
// explicit listener this would crash the API process, even though the next
// auth write already fails closed. Never expose DB error details to clients.
sessionWriterPool?.on('error',()=>{});

export async function closeAuthSessionWriterForLocalQa():Promise<void>{
  if((process.env.AUTH061_LOCAL_ONLY!=='YES'&&
      process.env.AUTH062_LOCAL_ONLY!=='YES')||config.production)
    throw new Error('LOCAL_AUTH061_QA_ONLY');
  await sessionWriterPool?.end();
}

const unavailable=()=>new HttpError(503,'AUTH_SESSION_WRITER_NOT_READY',
  'নিরাপদ লগইন সেশন তৈরি সাময়িকভাবে বন্ধ');

function targetMatches(a:URL,b:URL):boolean {
  return a.protocol===b.protocol&&a.hostname===b.hostname&&
    a.port===b.port&&a.pathname===b.pathname;
}

/** Exported for isolated configuration tests; does not open connections. */
export function isIsolatedAuthSessionWriter(
  appUrl:string,ownerUrl:string,writerUrl:string,
  otherPrivilegedUrls:readonly (string|null|undefined)[]=[]
):boolean {
  try{
    const app=new URL(appUrl),owner=new URL(ownerUrl),writer=new URL(writerUrl);
    // The production HTTP container deliberately has no owner DB credential;
    // only the app and dedicated writer must point to the same database.
    if(!targetMatches(app,writer))return false;
    if(!writer.username||!writer.password||!app.username||!owner.username ||
       writer.username===app.username||writer.username===owner.username||
       writer.username==='ozzyl_owner'||
       writer.password===app.password||writer.password===owner.password ||
       writerUrl===appUrl||writerUrl===ownerUrl)return false;
    for(const other of otherPrivilegedUrls){
      if(!other)continue;
      const parsed=new URL(other);
      if(writer.username===parsed.username||
        writer.password===parsed.password||writerUrl===other)return false;
    }
    return true;
  }catch{return false;}
}

export async function insertAuthenticatedSession(
  tokenHash:string,userId:string
):Promise<void>{
  if(!sessionWriterPool||!config.authSessionDatabaseUrl||
     !isIsolatedAuthSessionWriter(
       config.databaseUrl,config.ownerUrl,config.authSessionDatabaseUrl,
       [config.authControlDatabaseUrl,config.consentWriterDatabaseUrl,
         config.dealerDatabaseUrl,config.cashRefundDatabaseUrl]))
    throw unavailable();
  let client:PoolClient|undefined;
  let begun=false;
  try{
    client=await sessionWriterPool.connect();
    await client.query('BEGIN');begun=true;
    // Name alone is not authority; the actual LOGIN must inherit the explicit
    // NOLOGIN privilege group and have no superuser/role-escalation attributes.
    const role=await client.query<{allowed:boolean}>(`
      SELECT session_user <> 'ozzyl_app'
         AND current_user = session_user
         AND pg_has_role(session_user,'ozzyl_auth_session_writer','USAGE')
         AND NOT pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER')
         AND NOT pg_has_role(session_user,'ozzyl_auth_control_writer','MEMBER')
         AND NOT pg_has_role(session_user,'ozzyl_consent_writer','MEMBER')
         AND NOT pg_has_role(session_user,'ozzyl_dealer_platform','MEMBER')
         AND r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolbypassrls
         AND NOT r.rolcreaterole AND NOT r.rolcreatedb
         AND NOT r.rolreplication AS allowed
      FROM pg_roles r WHERE r.rolname=session_user`);
    if(role.rows[0]?.allowed!==true)throw unavailable();
    await client.query(
      "INSERT INTO public.sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
      [tokenHash,userId]);
    await client.query('COMMIT');begun=false;
  }catch{
    if(begun&&client)await client.query('ROLLBACK').catch(()=>undefined);
    // Never expose DB role names, credentials or query details to an HTTP caller.
    throw unavailable();
  }finally{client?.release();}
}
