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
import {domainControlWrite,type DomainCommand} from './domain-control-db.js';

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
  // Never trust the mirror alone. The narrow SECURITY DEFINER read only
  // discloses a PUBLIC slug after matching the canonical ACTIVE/TLS row.
  const rows=await pool.query(
    'SELECT shop_id,slug FROM public.resolve_active_storefront_hostname($1)',
    [host]);
  return rows.rows[0]?{shopId:rows.rows[0].shop_id,slug:rows.rows[0].slug,hostname:host}:null;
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
  const domainWrite=<T>(req:FastifyRequest,actor:ShopActor,fn:(run:DomainCommand)=>Promise<T>)=>{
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
  app.put('/api/shops/:shopId/storefront/domain',{config:{rateLimit:{max:6,timeWindow:'1 hour'}}},async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,true);
    const {hostname:input}=domainInput.parse(req.body);
    const hostname=normalizedStorefrontHostname(input);
    return domainWrite(req,actor,async cmd=>{
      // The SQL function checks the same Owner session, tenant, preexisting
      // edge state, unique hostname, and immutable audit within one commit.
      const token=randomBytes(32).toString('hex');
      return view(await cmd<DomainRow>('REQUEST',{hostname,token}));
    });
  });
  app.post('/api/shops/:shopId/storefront/domain/verify',{config:{rateLimit:{max:12,timeWindow:'10 minutes'}}},async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,true);
    const row=await orderRead(actor,tx=>requiredDomain(tx,shopId));
    if(row.status==='ACTIVE')return view(row);
    if(row.status!=='PENDING'&&row.status!=='DNS_VERIFIED')
      throw new HttpError(409,'DOMAIN_STATE_CONFLICT','এই domain আগে যাচাই/সমন্বয় করতে হবে');
    if(!await checkOwnershipDns(row.hostname,row.verification_token))
      throw new HttpError(409,'DNS_PROOF_MISSING','DNS TXT ownership record এখনও পাওয়া যায়নি');
    return domainWrite(req,actor,async cmd=>view(
      await cmd<DomainRow>('DNS_VERIFIED',{
        hostname:row.hostname,token:row.verification_token
      })));
  });
  app.post('/api/shops/:shopId/storefront/domain/provision',{config:{rateLimit:{max:3,timeWindow:'1 hour'}}},async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,true);
    const cfg=cloudflareConfiguration();
    const row=await orderRead(actor,tx=>requiredDomain(tx,shopId));
    if(row.status!=='DNS_VERIFIED'||row.cloudflare_hostname_id)
      throw new HttpError(409,'DOMAIN_NOT_PROVISIONABLE',
        'DNS যাচাই ছাড়া বা আগের edge request থাকলে নতুন hostname তৈরি হবে না');
    if(!await checkCnameDns(row.hostname,cfg.target))
      throw new HttpError(409,'DOMAIN_CNAME_MISSING',
        'দোকানের CNAME এখনো Ozzyl target-এ যায়নি');
    await domainWrite(req,actor,cmd=>cmd('PROVISION_BEGIN',{
      hostname:row.hostname,token:row.verification_token
    }));
    let cloudflareId:string;
    try{
      const result=await cloudflare('POST','',{
        hostname:row.hostname,ssl:{method:'http',type:'dv'}
      });
      if(typeof result.id!=='string'||result.id.length>150)
        throw new HttpError(503,'EDGE_RESULT_UNKNOWN','Cloudflare hostname ID পাওয়া যায়নি');
      cloudflareId=result.id;
    }catch{
      // Unknown provider outcome is NEVER retried as another create request.
      await domainWrite(req,actor,cmd=>cmd('MARK_RECONCILE',{
        hostname:row.hostname
      }));
      throw new HttpError(503,'DOMAIN_EDGE_RECONCILE_REQUIRED',
        'Edge registration-এর ফল নিশ্চিত নয়; Cloudflare থেকে যাচাই না করে নতুন request পাঠানো যাবে না');
    }
    return domainWrite(req,actor,async cmd=>view(
      await cmd<DomainRow>('SAVE_EDGE',{
        hostname:row.hostname,edgeId:cloudflareId
      })));
  });
  app.post('/api/shops/:shopId/storefront/domain/refresh',{config:{rateLimit:{max:12,timeWindow:'10 minutes'}}},async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,true);
    const row=await orderRead(actor,tx=>requiredDomain(tx,shopId));
    if(!row.cloudflare_hostname_id)
      throw new HttpError(409,'DOMAIN_EDGE_NOT_LINKED',
        'Edge hostname ID নেই; Cloudflare reconciliation প্রয়োজন');
    if(row.status!=='PROVISIONING'&&row.status!=='ACTIVE')
      throw new HttpError(409,'DOMAIN_STATE_CONFLICT',
        'অপেক্ষমাণ বা নিষ্ক্রিয় domain refresh করা যাবে না');
    const cfg=cloudflareConfiguration();
    const [provider,cnameValid,txtValid]=await Promise.all([
      cloudflare('GET','/'+encodeURIComponent(row.cloudflare_hostname_id)),
      checkCnameDns(row.hostname,cfg.target),
      checkOwnershipDns(row.hostname,row.verification_token)
    ]);
    const ssl=provider.ssl&&typeof provider.ssl==='object'
      ?provider.ssl as Record<string,unknown>:{};
    // Edge DNS, TXT proof, actual hostname and active TLS must ALL agree.
    const live=provider.hostname===row.hostname&&provider.status==='active'&&
      ssl.status==='active'&&cnameValid&&txtValid;
    return domainWrite(req,actor,async cmd=>view(
      await cmd<DomainRow>('REFRESH',{
        hostname:row.hostname,edgeId:row.cloudflare_hostname_id,
        live,sslActive:ssl.status==='active'
      })));
  });
  app.post('/api/shops/:shopId/storefront/domain/disable',{config:{rateLimit:{max:4,timeWindow:'1 hour'}}},async req=>{
    const {shopId}=shopParams.parse(req.params);
    const actor=await owner(req,shopId,true);
    // Command atomically removes the public mirror BEFORE any provider DELETE.
    // Unknown DELETE remains RECONCILE_REQUIRED, never silently reactivated.
    const row=await domainWrite(req,actor,cmd=>
      cmd<DomainRow>('DISABLE_BEGIN'));
    if(!row.cloudflare_hostname_id)return {status:'DISABLED'};
    try{
      await cloudflare('DELETE','/'+encodeURIComponent(row.cloudflare_hostname_id));
    }catch{
      throw new HttpError(503,'DOMAIN_OFFBOARD_RECONCILE_REQUIRED',
        'Domain-এর Cloudflare deletion নিশ্চিত নয়। পুনরায় register করবেন না; edge audit দরকার।');
    }
    return domainWrite(req,actor,async cmd=>{
      await cmd<DomainRow>('DISABLE_FINISH',{edgeId:row.cloudflare_hostname_id});
      return {status:'DISABLED'};
    });
  });
  app.get('/api/storefront/host',async(req,reply)=>{
    const store=await findActiveCustomStore(req.headers.host);
    if(!store)throw new HttpError(404,'STORE_DOMAIN_NOT_ACTIVE','Custom domain এখনও প্রস্তুত নয়');
    return reply.header('cache-control','no-store').send({slug:store.slug});
  });
}
