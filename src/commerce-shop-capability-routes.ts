/** A00 audited shop commerce-module enrollment. This is NOT a feature writer.
 * No HTTP request can independently post finance, stock, SMS or approve providers.
 * Global deployment flags and shop persisted preference are separate gates.
 */
import type {FastifyInstance} from 'fastify';
import {z,ZodError} from 'zod';
import {shopActor,activeSubscription} from './auth.js';
import {scopedTx,scopedCommerceCapabilityTx} from './db.js';
import {
 commerceCapabilities,commerceCapabilityCatalog,commerceDeploymentEnabled,
 commerceCapabilityReady,type CommerceCapability
} from '../shared/commerce-capability-policy.js';

const capability=z.enum(commerceCapabilities);
const uuid=z.string().uuid();
const shopParams=z.strictObject({shopId:uuid});
const changeParams=shopParams.extend({capability});
const changeInput=z.strictObject({
 enabled:z.boolean(),expectedVersion:z.number().int().min(0).max(1000000000),
 reason:z.string().trim().min(8).max(300)
});
class CapabilityError extends Error{
 constructor(readonly statusCode:number,readonly code:string){super(code);}
}
function fail(code:string,status=403):never{throw new CapabilityError(status,code);}
async function owner(req:Parameters<typeof shopActor>[0],shopId:string,write=false){
 const actor=await shopActor(req,shopId);
 if(!actor||actor.role!=='OWNER')fail('COMMERCE_OWNER_REQUIRED');
 if(write&&!activeSubscription(actor))fail('SUBSCRIPTION_EXPIRED');
 return actor;
}
function toError(e:unknown){
 if(e instanceof CapabilityError)return e;
 if(e instanceof ZodError)return new CapabilityError(422,'COMMERCE_INVALID_REQUEST');
 const code=(e as {code?:string;message?:string}).code;
 const msg=(e as Error).message??'';
 if(code==='COMMERCE_CAPABILITY_EXECUTOR_UNAVAILABLE')
   return new CapabilityError(503,'COMMERCE_CAPABILITY_EXECUTOR_UNAVAILABLE');
 if(code==='40001'||msg.includes('COMMERCE_CAPABILITY_STALE_VERSION'))
   return new CapabilityError(409,'COMMERCE_CAPABILITY_STALE_VERSION');
 if(code==='23505'||msg.includes('COMMERCE_CAPABILITY_IDEMPOTENCY_CONFLICT'))
   return new CapabilityError(409,'COMMERCE_CAPABILITY_IDEMPOTENCY_CONFLICT');
 if(msg.includes('COMMERCE_SMS_PROVIDER_NOT_CERTIFIED'))
   return new CapabilityError(409,'COMMERCE_SMS_PROVIDER_NOT_CERTIFIED');
 if(msg.includes('COMMERCE_WARRANTY_RUNTIME_NOT_CERTIFIED'))
   return new CapabilityError(409,'COMMERCE_WARRANTY_RUNTIME_NOT_CERTIFIED');
 if(code==='42501')return new CapabilityError(403,'COMMERCE_CAPABILITY_DENIED');
 return null;
}
async function guarded<T>(reply:{code:(n:number)=>{send:(body:unknown)=>unknown}},
 fn:()=>Promise<T>):Promise<T|unknown>{
 try{return await fn();}
 catch(e){const known=toError(e);if(known)return reply.code(known.statusCode)
   .send({code:known.code});throw e;}
}
async function installed(shopId:string){
 return scopedTx(shopId,async tx=>{
   const r=await tx.query<{ready:boolean}>(`SELECT
     to_regclass('public.commerce_shop_capabilities') IS NOT NULL AND
     to_regclass('public.commerce_capability_events') IS NOT NULL AND
     to_regclass('public.commerce_capability_commands') IS NOT NULL AS ready`);
   return r.rows[0]?.ready===true;
 },{readOnly:true});
}
async function readCapabilities(shopId:string){
 const ready=await installed(shopId);
 const records=ready?await scopedTx(shopId,async tx=>{
   const r=await tx.query<{capability:CommerceCapability;enabled:boolean;version:string;
     changed_at:Date;changed_by:string}>(`SELECT capability,enabled,version::text,
     changed_at,changed_by FROM commerce_shop_capabilities WHERE shop_id=$1`,[shopId]);
   return r.rows;
 },{readOnly:true}):[];
 const map=new Map(records.map(row=>[row.capability,row]));
 return {schemaReady:ready,capabilities:commerceCapabilities.map(id=>{
   const record=map.get(id);
   const deploymentEnabled=commerceDeploymentEnabled(id,'server',process.env);
   // Optional warranty enrollment is not an authority over legacy claims.
   // Block until the new-policy adapter is certified; never suggest that
   // toggling it disables contractual warranty obligations.
   const moduleCertified=id!=='WARRANTY';
   const optedIn=record?.enabled??false;
   return {id,name:commerceCapabilityCatalog[id].displayName,enabled:optedIn,
     version:record?Number(record.version):0,
     available:moduleCertified&&commerceCapabilityReady(id,{
       deploymentEnabled,shopOptedIn:optedIn,schemaCertified:ready,authorized:true,
       providerCertified:false
     }),
     deploymentEnabled:moduleCertified&&deploymentEnabled,
     providerRequiresIndependentApproval:id==='TRANSACTIONAL_SMS'};
 })};
}
export function registerCommerceShopCapabilityRoutes(app:FastifyInstance){
 app.get('/api/shops/:shopId/commerce/capabilities',async(req,reply)=>
   guarded(reply,async()=>{
     const {shopId}=shopParams.parse(req.params);
     await owner(req,shopId);
     reply.header('cache-control','private, no-store');
     return readCapabilities(shopId);
   }));
 app.get('/api/shops/:shopId/commerce/capabilities/history',async(req,reply)=>
   guarded(reply,async()=>{
     const {shopId}=shopParams.parse(req.params);
     await owner(req,shopId);
     reply.header('cache-control','private, no-store');
     if(!await installed(shopId))return {events:[]};
     return scopedTx(shopId,async tx=>{
       const r=await tx.query(`SELECT capability,enabled,version::text,actor_id,
         reason,recorded_at FROM commerce_capability_events WHERE shop_id=$1
         ORDER BY recorded_at DESC,id DESC LIMIT 100`,[shopId]);
       return {events:r.rows};
     },{readOnly:true});
   }));
 app.put('/api/shops/:shopId/commerce/capabilities/:capability',async(req,reply)=>
   guarded(reply,async()=>{
     const {shopId,capability:id}=changeParams.parse(req.params);
     const actor=await owner(req,shopId,true);
     const input=changeInput.parse(req.body);
     const key=req.headers['idempotency-key'];
     if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
       fail('COMMERCE_CAPABILITY_IDEMPOTENCY_REQUIRED',422);
     if(!await installed(shopId))
       fail('COMMERCE_CAPABILITY_SCHEMA_NOT_READY',503);
     const result=await scopedCommerceCapabilityTx(shopId,async tx=>{
       const r=await tx.query<{result:{enabled:boolean;version:number;replayed:boolean}}>(
         `SELECT commerce_set_shop_capability($1,$2,$3,$4,$5,$6,$7) AS result`,
         [shopId,actor.id,id,input.enabled,input.expectedVersion,key,input.reason]);
       return r.rows[0].result;
     });
     reply.header('cache-control','private, no-store');
     return result;
   }));
}
