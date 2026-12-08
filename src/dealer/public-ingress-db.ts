import pg from 'pg';
import {isIP} from 'node:net';
import {createHmac} from 'node:crypto';
import {config} from '../config.js';
import {canonicalHash,type Application} from './dealer-schema.js';

type DbTarget={databaseUrl:string;ownerUrl:string|null;dealerUrl:string|null;
 authControlUrl:string|null;authSessionUrl:string|null;cashRefundUrl:string|null};
const sameDatabase=(a:URL,b:URL)=>a.protocol===b.protocol&&a.hostname===b.hostname&&
 a.port===b.port&&a.pathname===b.pathname;
const privileged=new Set([
 'ozzyl_app','ozzyl_owner','ozzyl_dealer_platform','ozzyl_dealer_public_ingress',
 'ozzyl_auth_control_writer','ozzyl_auth_session_writer'
]);
export function isIndependentPublicInquiryCredential(url:string|null,target:DbTarget):boolean{
 if(!url)return false;
 try{
  const credential=new URL(url),app=new URL(target.databaseUrl);
  if(!['postgres:','postgresql:'].includes(credential.protocol)||
    !sameDatabase(credential,app)||!credential.username||
    privileged.has(credential.username))return false;
  for(const other of [target.databaseUrl,target.ownerUrl,target.dealerUrl,
    target.authControlUrl,target.authSessionUrl,target.cashRefundUrl]){
    if(!other)continue;
    const comparison=new URL(other);
    if(credential.username===comparison.username||
       !sameDatabase(credential,comparison))return false;
  }
  return true;
 }catch{return false;}
}
export function dealerPublicInquiryCredentialReady():boolean{
 return isIndependentPublicInquiryCredential(config.dealerPublicIntakeDatabaseUrl,{
  databaseUrl:config.databaseUrl,ownerUrl:process.env.DATABASE_OWNER_URL?config.ownerUrl:null,
  dealerUrl:config.dealerDatabaseUrl,authControlUrl:config.authControlDatabaseUrl,
  authSessionUrl:config.authSessionDatabaseUrl,cashRefundUrl:config.cashRefundDatabaseUrl
 });
}
export class PublicInquiryDatabaseUnavailable extends Error{
 readonly code='DEALER_PUBLIC_INGRESS_UNAVAILABLE';
 constructor(){super('Public Dealer inquiry is not available');}
}
export class PublicInquiryRateLimited extends Error{
 readonly code='DEALER_PUBLIC_RATE_LIMITED';
 constructor(){super('Public Dealer inquiry quota exceeded');}
}
const fingerprint=(salt:string,scope:string,input:string)=>
 createHmac('sha256',salt).update(scope).update(':').update(input).digest('hex');
let pool:pg.Pool|null=null;
export async function submitPublicDealerInquiry(
 input:Application,network:string,salt:string,retentionDays:number
):Promise<{requestId:string;received:true}>{
 if(!dealerPublicInquiryCredentialReady()||salt.length<32||
    !isIP(network)||!Number.isInteger(retentionDays)||
    retentionDays<1||retentionDays>365)
  throw new PublicInquiryDatabaseUnavailable();
 pool??=new pg.Pool({connectionString:config.dealerPublicIntakeDatabaseUrl!,
   max:2,connectionTimeoutMillis:3000,idleTimeoutMillis:15000,
   statement_timeout:6000});
 const client=await pool.connect();
 try{
  const role=await client.query<{allowed:boolean}>(`
   SELECT current_user=session_user AND r.rolcanlogin AND NOT r.rolsuper
    AND NOT r.rolbypassrls AND NOT r.rolcreaterole
    AND NOT r.rolcreatedb AND NOT r.rolreplication
    AND pg_has_role(current_user,'ozzyl_dealer_public_ingress','USAGE')
    AND NOT pg_has_role(current_user,'ozzyl_dealer_platform','MEMBER')
    AND NOT pg_has_role(current_user,'ozzyl_auth_control_writer','MEMBER')
    AS allowed FROM pg_roles r WHERE r.rolname=current_user
  `);
  if(role.rows[0]?.allowed!==true)throw new PublicInquiryDatabaseUnavailable();
  const {requestKey,...body}=input;
  const result=await client.query<{request_id:string}>(`
   SELECT public.dealer_public_submit_inquiry(
    $1::char(64),$2::char(64),$3::char(64),$4::char(64),
    $5::text,$6::text,$7::text,$8::text,$9::text,$10::text,
    $11::text,$12::boolean,$13::integer
   )::text AS request_id
  `,[
   fingerprint(salt,'request',requestKey),fingerprint(salt,'body',canonicalHash(body)),
   fingerprint(salt,'phone',input.phone),fingerprint(salt,'network',network),
   input.name,input.phone,input.preferredArea,
   input.businessName??null,input.email??null,input.message??null,
   input.privacyConsent.version,input.marketingConsent,retentionDays
  ]);
  const id=result.rows[0]?.request_id;
  if(!id||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
   throw new PublicInquiryDatabaseUnavailable();
  return {requestId:id,received:true};
 }catch(error){
  if((error as {code?:string})?.code==='53300')throw new PublicInquiryRateLimited();
  if((error as {code?:string})?.code==='42501')throw new PublicInquiryDatabaseUnavailable();
  throw error;
 }finally{client.release();}
}
export async function closePublicInquiryPool():Promise<void>{
 const old=pool;pool=null;if(old)await old.end();
}
