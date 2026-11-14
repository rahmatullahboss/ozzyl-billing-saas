import {randomBytes,createHash} from 'node:crypto';
import {resolveCname,resolveTxt} from 'node:dns/promises';
import {domainToASCII} from 'node:url';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {pool} from './db.js';
import {HttpError} from './http-error.js';
import type {ShopActor} from './auth.js';
import {cookieName} from './auth.js';
import {orderRead} from './order-delivery-repository.js';
import {domainControlWrite} from './domain-control-db.js';

const shopParams=z.strictObject({shopId:z.string().uuid()});
const domainInput=z.strictObject({hostname:z.string().trim().max(253)});
type DomainRow={id:string;shop_id:string;hostname:string;verification_token:string;status:string;
  cloudflare_hostname_id:string|null;ssl_status:string};
const cnameTarget=()=>process.env.OZZYL_STOREFRONT_CNAME_TARGET?.trim().toLowerCase().replace(/\.$/,'')||null;
const cfZone=()=>process.env.OZZYL_CF_SAAS_ZONE_ID??null;
const cfToken=()=>process.env.OZZYL_CF_SAAS_API_TOKEN??null;
export function normalizedStorefrontHostname(input:string):string{
  let raw=input.trim().toLowerCase().replace(/\.$/,'');
  if(raw.includes('://')||raw.includes('/')||raw.includes(':')||raw.startsWith('*.')||raw.includes('@'))
    throw new HttpError(422,'INVALID_DOMAIN','শুধু subdomain লিখুন, URL বা port নয়');
  raw=domainToASCII(raw);
  const labels=raw.split('.');
  if(raw.length>253||labels.length<3||labels.some(label=>label.length<1||label.length>63||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))||
    labels.at(-1)!.length<2||!/[a-z]/.test(labels.at(-1)!)||
    raw==='billing.ozzyl.com'||raw.endsWith('.ozzyl.com')||raw.endsWith('.localhost')||
    raw.endsWith('.local')||raw.endsWith('.internal'))
    throw new HttpError(422,'INVALID_DOMAIN','বৈধ public shop subdomain দিন (যেমন shop.example.com)');
  return raw;
}
export function canonicalHost(header:unknown):string|null{
  if(typeof header!=='string'||header.length>270||!header||header.includes(',')||header.includes('/')||header.includes('@'))return null;
  try{
    const url=new URL('http://'+header);
    if(!url.hostname||url.username||url.password)return null;
    const name=domainToASCII(url.hostname.toLowerCase().replace(/\.$/,''));
    return /^[a-z0-9.-]{1,253}$/.test(name)?name:null;
  }catch{return null;}
}
export async function findActiveCustomStore(hostHeader:unknown):Promise<{shopId:string;slug:string;hostname:string}|null>{
  const host=canonicalHost(hostHeader);
  if(!host)return null;
  const rows=await pool.query(
    "SELECT id,slug,storefront_active_hostname FROM shops WHERE storefront_active_hostname=$1 AND storefront_enabled=true AND subscription_disabled_at IS NULL AND (subscription_mode='ONGOING' OR active_until>clock_timestamp())",
    [host]);
  return rows.rows[0]?{shopId:rows.rows[0].id,slug:rows.rows[0].slug,hostname:host}:null;
}
export const isPrimaryStorefrontHost=(hostHeader:unknown):boolean=>{
  const host=canonicalHost(hostHeader);
  const primary=canonicalHost(new URL(process.env.APP_ORIGIN??'http://127.0.0.1:5175').host);
  return host!==null&&(host===primary||host==='127.0.0.1'||host==='localhost');
};
function cloudflareConfiguration(){
  const zone=cfZone(),token=cfToken(),target=cnameTarget();
  if(!zone||!token||!target||!/^[0-9a-f]{32}$/i.test(zone)||
    !/^[a-z0-9.-]{3,253}$/.test(target))
    throw new HttpError(503,'CUSTOM_DOMAIN_EDGE_NOT_CONFIGURED',
      'Cloudflare SaaS zone, API token ও CNAME target এখনো কনফিগার হয়নি');
  return {zone,token,target};
}
const dnsTxtName=(host:string)=>'_ozzyl-verify.'+host;
export async function checkOwnershipDns(hostname:string,token:string):Promise<boolean>{
  try{
    const records=await resolveTxt(dnsTxtName(hostname));
    return records.some(parts=>parts.join('')==='ozzyl-verification='+token);
  }catch{return false;}
}
export async function checkCnameDns(hostname:string,target:string):Promise<boolean>{
  try{
    const records=await resolveCname(hostname);
    return records.some(v=>v.toLowerCase().replace(/\.$/,'')===target);
  }catch{return false;}
}
async function cloudflare(method:'POST'|'GET'|'DELETE',path:string,payload?:unknown):Promise<Record<string,unknown>>{
  const cfg=cloudflareConfiguration();
  const url='https://api.cloudflare.com/client/v4/zones/'+cfg.zone+'/custom_hostnames'+path;
  let response:Response;
  try{
    response=await fetch(url,{method,redirect:'error',
      headers:{authorization:'Bearer '+cfg.token,'content-type':'application/json'},
      ...(payload?{body:JSON.stringify(payload)}:{}),
      signal:AbortSignal.timeout(8000)
    });
  }catch{throw new HttpError(503,'EDGE_RESULT_UNKNOWN','Cloudflare উত্তর নিশ্চিত নয়; পুনরায় create করবেন না');}
  const raw=await response.text();
  if(raw.length>16_384)throw new HttpError(503,'EDGE_RESULT_UNKNOWN','Cloudflare উত্তর যাচাই করা যাচ্ছে না');
  let json:Record<string,unknown>|null=null;
  try{json=JSON.parse(raw) as Record<string,unknown>;}catch{/* malformed */}
  if(!response.ok||json?.success!==true)
    throw new HttpError(503,'EDGE_NOT_READY','Cloudflare custom hostname সক্রিয় করা যাচ্ছে না');
  if(method==='DELETE'&&json.success===true)return {};
  const result=json.result;
  if(!result||typeof result!=='object')throw new HttpError(503,'EDGE_RESULT_UNKNOWN','Cloudflare উত্তর অসম্পূর্ণ');
  return result as Record<string,unknown>;
}
const view=(r:DomainRow)=>({hostname:r.hostname,status:r.status,sslStatus:r.ssl_status,
  txtName:dnsTxtName(r.hostname),txtValue:'ozzyl-verification='+r.verification_token,
  cnameTarget:cnameTarget(),edgeConfigured:Boolean(cfZone()&&cfToken()&&cnameTarget())});
async function requiredDomain(tx:PoolClient,shopId:string,lock=false):Promise<DomainRow>{
  const r=await tx.query('SELECT * FROM storefront_custom_domains WHERE shop_id=$1'+(lock?' FOR UPDATE':''),[shopId]);
  if(!r.rowCount)throw new HttpError(404,'CUSTOM_DOMAIN_NOT_FOUND','Custom domain এখনও সেট করা হয়নি');
  return r.rows[0] as DomainRow;
}
export function registerStorefrontDomainRoutes(app:FastifyInstance,deps:{
 requireShop:(request:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
 requireActive:(actor:ShopActor)=>void;
}){
  const owner=async(req:FastifyRequest,id:string,write:boolean)=>{
    const actor=await deps.requireShop(req,id,true);
    if(actor.role!=='OWNER'||actor.shopId!==id)
      throw new HttpError(403,'OWNER_ONLY','শুধু দোকানের মালিক domain পরিবর্তন করতে পারবেন');
    if(write)deps.requireActive(actor);
    return actor;
  };
  const domainWrite=<T>(req:FastifyRequest,actor:ShopActor,fn:(tx:PoolClient)=>Promise<T>)=>{
    const session=req.cookies[cookieName];
    if(!session)throw new HttpError(401,'UNAUTHENTICATED','লগইন সেশন পাওয়া যায়নি');
    return domainControlWrite(actor.shopId,actor.id,createHash('sha256').update(session).digest('hex'),fn);
  };
  app.get('/api/shops/:shopId/storefront/domain',async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,false);
    return orderRead(actor,async tx=>{
      const row=await tx.query('SELECT * FROM storefront_custom_domains WHERE shop_id=$1',[shopId]);
      return row.rowCount?view(row.rows[0]):null;
    });
  });
  app.put('/api/shops/:shopId/storefront/domain',async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,true);
    const {hostname:input}=domainInput.parse(req.body);
    const hostname=normalizedStorefrontHostname(input);
    return domainWrite(req,actor,async tx=>{
      const previous=await tx.query('SELECT hostname,status FROM storefront_custom_domains WHERE shop_id=$1 FOR UPDATE',[shopId]);
      if(previous.rowCount&&previous.rows[0].hostname===hostname&&previous.rows[0].status!=='DISABLED')
        return view(await requiredDomain(tx,shopId));
      // Do not silently unbind live domains with an active certificate/traffic.
      if(previous.rows[0]?.status==='ACTIVE'||previous.rows[0]?.status==='PROVISIONING'||
         previous.rows[0]?.status==='RECONCILE_REQUIRED')
        throw new HttpError(409,'DOMAIN_CHANGE_REQUIRES_OFFBOARD','সক্রিয়/অনিশ্চিত domain আগে নিরাপদভাবে অফবোর্ড করতে হবে');
      const token=randomBytes(32).toString('hex');
      try{
        const r=await tx.query(
          "INSERT INTO storefront_custom_domains(shop_id,hostname,verification_token,status) VALUES($1,$2,$3,'PENDING') ON CONFLICT(shop_id) DO UPDATE SET hostname=excluded.hostname,verification_token=excluded.verification_token,status='PENDING',ssl_status='PENDING',cloudflare_hostname_id=NULL,verified_at=NULL,activated_at=NULL,updated_at=clock_timestamp() RETURNING *",
          [shopId,hostname,token]);
        await tx.query(
          "INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'STOREFRONT_CUSTOM_DOMAIN_REQUESTED',$3::jsonb)",
          [shopId,actor.id,JSON.stringify({hostname})]);
        return view(r.rows[0]);
      }catch(e){
        if((e as {code?:string}).code==='23505')
          throw new HttpError(409,'DOMAIN_TAKEN','এই domain অন্য একটি দোকানে আগে থেকেই সেট করা আছে');
        throw e;
      }
    });
  });
  app.post('/api/shops/:shopId/storefront/domain/verify',async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,true);
    const row=await orderRead(actor,tx=>requiredDomain(tx,shopId));
    if(row.status==='ACTIVE')return view(row);
    if(row.status!=='PENDING'&&row.status!=='DNS_VERIFIED')
      throw new HttpError(409,'DOMAIN_STATE_CONFLICT','এই domain আগে যাচাই/সমন্বয় করতে হবে');
    const owns=await checkOwnershipDns(row.hostname,row.verification_token);
    if(!owns)throw new HttpError(409,'DNS_PROOF_MISSING','DNS TXT ownership record এখনও পাওয়া যায়নি');
    return domainWrite(req,actor,async tx=>{
      const current=await requiredDomain(tx,shopId,true);
      if(current.hostname!==row.hostname||current.verification_token!==row.verification_token)
        throw new HttpError(409,'DOMAIN_CHANGED','DNS verification চলার সময় domain বদলে গেছে');
      // DNS lookup ran outside the transaction: another request may have
      // started provisioning/offboarding during that lookup. A stale verify
      // must never move that state backwards to DNS_VERIFIED.
      if(current.status!=='PENDING'&&current.status!=='DNS_VERIFIED')
        throw new HttpError(409,'DOMAIN_STATE_CONFLICT','DNS যাচাই চলার সময় domain-এর অবস্থা বদলে গেছে');
      const changed=await tx.query(
        "UPDATE storefront_custom_domains SET status='DNS_VERIFIED',verified_at=clock_timestamp(),updated_at=clock_timestamp() WHERE shop_id=$1 RETURNING *",[shopId]);
      return view(changed.rows[0]);
    });
  });
  app.post('/api/shops/:shopId/storefront/domain/provision',async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,true);
    const cfg=cloudflareConfiguration();
    const row=await orderRead(actor,tx=>requiredDomain(tx,shopId));
    if(row.status!=='DNS_VERIFIED'||row.cloudflare_hostname_id)
      throw new HttpError(409,'DOMAIN_NOT_PROVISIONABLE','DNS যাচাই ছাড়া বা আগের edge request থাকলে নতুন hostname তৈরি হবে না');
    if(!await checkCnameDns(row.hostname,cfg.target))
      throw new HttpError(409,'DOMAIN_CNAME_MISSING','দোকানের CNAME এখনো Ozzyl target-এ যায়নি');
    await domainWrite(req,actor,async tx=>{
      const current=await requiredDomain(tx,shopId,true);
      if(current.status!=='DNS_VERIFIED'||current.verification_token!==row.verification_token)
        throw new HttpError(409,'DOMAIN_STATE_CONFLICT','Domain state পরিবর্তিত হয়েছে');
      await tx.query(
        "UPDATE storefront_custom_domains SET status='PROVISIONING',updated_at=clock_timestamp() WHERE shop_id=$1",[shopId]);
    });
    let cloudflareId:string;
    try{
      const result=await cloudflare('POST','',{hostname:row.hostname,ssl:{method:'http',type:'dv'}});
      if(typeof result.id!=='string'||result.id.length>150)
        throw new HttpError(503,'EDGE_RESULT_UNKNOWN','Cloudflare hostname ID পাওয়া যায়নি');
      cloudflareId=result.id;
    }catch{
      await domainWrite(req,actor,async tx=>{
        await tx.query("UPDATE storefront_custom_domains SET status='RECONCILE_REQUIRED',updated_at=clock_timestamp() WHERE shop_id=$1 AND status='PROVISIONING'",[shopId]);
      });
      throw new HttpError(503,'DOMAIN_EDGE_RECONCILE_REQUIRED',
        'Edge registration-এর ফল নিশ্চিত নয়; Cloudflare থেকে যাচাই না করে নতুন request পাঠানো যাবে না');
    }
    return domainWrite(req,actor,async tx=>{
      const saved=await tx.query(
        "UPDATE storefront_custom_domains SET cloudflare_hostname_id=$2,updated_at=clock_timestamp() WHERE shop_id=$1 AND status='PROVISIONING' AND hostname=$3 RETURNING *",
        [shopId,cloudflareId,row.hostname]);
      if(!saved.rowCount)throw new HttpError(409,'DOMAIN_STATE_CONFLICT','Edge state পরিবর্তিত হয়েছে');
      return view(saved.rows[0]);
    });
  });
  app.post('/api/shops/:shopId/storefront/domain/refresh',async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,true);
    const row=await orderRead(actor,tx=>requiredDomain(tx,shopId));
    if(!row.cloudflare_hostname_id)
      throw new HttpError(409,'DOMAIN_EDGE_NOT_LINKED','Edge hostname ID নেই; Cloudflare reconciliation প্রয়োজন');
    if(row.status!=='PROVISIONING'&&row.status!=='ACTIVE')
      throw new HttpError(409,'DOMAIN_STATE_CONFLICT','অপেক্ষমাণ বা নিষ্ক্রিয় domain refresh করা যাবে না');
    const cfg=cloudflareConfiguration();
    const [provider,cnameValid,txtValid]=await Promise.all([
      cloudflare('GET','/'+encodeURIComponent(row.cloudflare_hostname_id)),
      checkCnameDns(row.hostname,cfg.target),
      checkOwnershipDns(row.hostname,row.verification_token)
    ]);
    const ssl=provider.ssl&&typeof provider.ssl==='object'?provider.ssl as Record<string,unknown>:{};
    // Cloudflare hostname ID must still resolve to exactly this tenant's
    // configured hostname. Never activate on an unrelated ID's active cert.
    const live=provider.hostname===row.hostname&&provider.status==='active'&&
      ssl.status==='active'&&cnameValid&&txtValid;
    return domainWrite(req,actor,async tx=>{
      const current=await requiredDomain(tx,shopId,true);
      if(current.hostname!==row.hostname||current.cloudflare_hostname_id!==row.cloudflare_hostname_id)
        throw new HttpError(409,'DOMAIN_CHANGED','Domain refresh চলার সময় সেটিংস বদলে গেছে');
      // Prevent a concurrent domain disable / reconciliation from being
      // overturned after an external Cloudflare read returns.
      if(current.status!=='PROVISIONING'&&current.status!=='ACTIVE')
        throw new HttpError(409,'DOMAIN_STATE_CONFLICT','Domain refresh চলার সময় domain বন্ধ/পরিবর্তন হয়েছে');
      const r=await tx.query(
        'UPDATE storefront_custom_domains SET status=$2,ssl_status=$3,activated_at=CASE WHEN $4 THEN COALESCE(activated_at,clock_timestamp()) ELSE NULL END,updated_at=clock_timestamp() WHERE shop_id=$1 RETURNING *',
        [shopId,live?'ACTIVE':'PROVISIONING',ssl.status==='active'?'ACTIVE':'PENDING',live]);
      await tx.query(
        'UPDATE shops SET storefront_active_hostname=$2 WHERE id=$1',
        [shopId,live?row.hostname:null]);
      return view(r.rows[0]);
    });
  });
  app.post('/api/shops/:shopId/storefront/domain/disable',async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,true);
    const row=await domainWrite(req,actor,async tx=>{
      const current=await requiredDomain(tx,shopId,true);
      if(current.status==='RECONCILE_REQUIRED')
        throw new HttpError(409,'DOMAIN_RECONCILE_REQUIRED','আগের edge request সমন্বয় না করে domain বদলানো যাবে না');
      // Stop serving the hostname BEFORE asking the external edge to delete it.
      await tx.query('UPDATE shops SET storefront_active_hostname=NULL WHERE id=$1',[shopId]);
      if(!current.cloudflare_hostname_id){
        await tx.query("UPDATE storefront_custom_domains SET status='DISABLED',ssl_status='PENDING',updated_at=clock_timestamp() WHERE shop_id=$1",[shopId]);
        return {...current,cloudflare_hostname_id:null};
      }
      await tx.query(
        "UPDATE storefront_custom_domains SET status='RECONCILE_REQUIRED',updated_at=clock_timestamp() WHERE shop_id=$1",
        [shopId]);
      return current;
    });
    if(!row.cloudflare_hostname_id)return {status:'DISABLED'};
    try{
      await cloudflare('DELETE','/'+encodeURIComponent(row.cloudflare_hostname_id));
    }catch{
      throw new HttpError(503,'DOMAIN_OFFBOARD_RECONCILE_REQUIRED',
        'Domain-এর Cloudflare deletion নিশ্চিত নয়। পুনরায় register করবেন না; edge audit দরকার।');
    }
    return domainWrite(req,actor,async tx=>{
      const removed=await tx.query(
        "UPDATE storefront_custom_domains SET status='DISABLED',cloudflare_hostname_id=NULL,ssl_status='PENDING',activated_at=NULL,updated_at=clock_timestamp() WHERE shop_id=$1 AND cloudflare_hostname_id=$2 AND status='RECONCILE_REQUIRED' RETURNING id",
        [shopId,row.cloudflare_hostname_id]);
      if(!removed.rowCount)throw new HttpError(409,'DOMAIN_STATE_CONFLICT','Domain state পরিবর্তিত হয়েছে');
      await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,detail) VALUES($1,$2,'STOREFRONT_CUSTOM_DOMAIN_DISABLED',$3::jsonb)",
        [shopId,actor.id,JSON.stringify({hostname:row.hostname})]);
      return {status:'DISABLED'};
    });
  });
  app.get('/api/storefront/host',async(req,reply)=>{
    const store=await findActiveCustomStore(req.headers.host);
    if(!store)throw new HttpError(404,'STORE_DOMAIN_NOT_ACTIVE','Custom domain এখনও প্রস্তুত নয়');
    return reply.header('cache-control','no-store').send({slug:store.slug});
  });
}
