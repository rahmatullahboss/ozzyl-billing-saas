import pg, {type PoolClient} from 'pg';
import {config} from './config.js';
import {MarketingConsentError} from '../shared/marketing-consent-contract.js';

const writerPool=config.consentWriterDatabaseUrl?
  new pg.Pool({connectionString:config.consentWriterDatabaseUrl,max:3,
    idleTimeoutMillis:15_000,connectionTimeoutMillis:3_000}):null;
writerPool?.on('error',()=>{});

const unavailable=()=>new MarketingConsentError(503,'CONSENT_WRITER_NOT_READY',
  'সম্মতি সংরক্ষণ সাময়িকভাবে বন্ধ; নিরাপদ যাচাই উপলব্ধ নয়');
const sameTarget=(a:URL,b:URL)=>
  a.protocol===b.protocol&&a.hostname===b.hostname&&
  a.port===b.port&&a.pathname===b.pathname;

/** All credentials stay in private server configuration, never in a request. */
export function isolatedConsentCredential(
  appUrl:string,ownerUrl:string,consentUrl:string,
  excludedUrls:readonly (string|null|undefined)[]=[]
):boolean{
  try{
    const app=new URL(appUrl),owner=new URL(ownerUrl),consent=new URL(consentUrl);
    if(!sameTarget(app,consent)||
       !consent.username||!consent.password||
       consent.username===app.username||consent.username===owner.username||
       consent.username==='ozzyl_owner'||
       consent.password===app.password||consent.password===owner.password||
       consentUrl===appUrl||consentUrl===ownerUrl)return false;
    for(const other of excludedUrls){
      if(!other)continue;
      const candidate=new URL(other);
      if(consent.username===candidate.username||consent.password===candidate.password)
        return false;
    }
    return true;
  }catch{return false;}
}

/** Proof is SHA-256 of the HttpOnly cookie, bound to a verified HTTP Owner.
 * This module never accepts SQL or claims directly from a browser body.
 */
export async function scopedAuthenticatedConsentTx<T>(
  shopId:string,ownerUserId:string,sessionHash:string,
  work:(tx:PoolClient)=>Promise<T>
):Promise<T>{
  if(!writerPool||!config.consentWriterDatabaseUrl||
      !/^[a-f0-9]{64}$/.test(sessionHash)||
      !isolatedConsentCredential(config.databaseUrl,config.ownerUrl,
        config.consentWriterDatabaseUrl,
        [config.authSessionDatabaseUrl,config.authControlDatabaseUrl,
          config.dealerDatabaseUrl,config.cashRefundDatabaseUrl]))
    throw unavailable();
  let client:PoolClient;
  try{client=await writerPool.connect();}
  catch{throw unavailable();}
  try{
    const role=await client.query<{authorized:boolean}>(`
      SELECT session_user<>'ozzyl_app' AND current_user=session_user
        AND pg_has_role(session_user,'ozzyl_consent_writer','USAGE')
        AND NOT pg_has_role('ozzyl_app','ozzyl_consent_writer','MEMBER')
        AND r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolbypassrls
        AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication
        AS authorized
      FROM pg_roles r WHERE r.rolname=session_user`);
    if(role.rows[0]?.authorized!==true)throw unavailable();
  }catch{
    client.release();
    throw unavailable();
  }
  try{
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    // Recheck the actual caller's unexpired, verified session in SAME write
    // transaction. FOR SHARE serializes concurrent logout/password reset,
    // while 059 locks the scoped customer and active Owner membership.
    const auth=await client.query(`
      SELECT s.user_id FROM public.sessions s
      JOIN public.users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.user_id=$2 AND s.expires_at>now()
        AND u.email_verified_at IS NOT NULL FOR SHARE OF s`,
      [sessionHash,ownerUserId]);
    if(auth.rowCount!==1)
      throw new MarketingConsentError(401,'CONSENT_SESSION_EXPIRED',
        'লগইন সেশন শেষ; আবার লগইন করুন');
    const result=await work(client);
    await client.query('COMMIT');
    return result;
  }catch(error){
    await client.query('ROLLBACK').catch(()=>undefined);
    throw error;
  }finally{client.release();}
}
export async function closeConsentWriterForLocalQa(){
  if(process.env.CONSENT063_LOCAL_ONLY!=='YES'||config.production)
    throw new Error('LOCAL_CONSENT063_QA_ONLY');
  await writerPool?.end();
}
