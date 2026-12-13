import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,cookieName,sessionTokenHash} from '../auth.js';
import {readLeaveEntitlement,saveLeaveEntitlement} from './entitlement-repository.js';
const params=z.strictObject({shopId:z.string().uuid()});
async function actor(request:FastifyRequest,shopId:string,write:boolean){
 if(!await actorFromRequest(request))throw Object.assign(Error('NOT_AUTHENTICATED'),{statusCode:401,code:'NOT_AUTHENTICATED'});
 const m=await shopActor(request,shopId);
 if(!m||m.role!=='OWNER'||(write&&!activeSubscription(m)))throw Object.assign(Error('FORBIDDEN'),{statusCode:403,code:'FORBIDDEN'});
 return {...m,sessionTokenHash:sessionTokenHash(request.cookies[cookieName]??'')};
}
async function guarded(reply:FastifyReply,run:()=>Promise<unknown>){
 reply.header('cache-control','no-store');
 try{return await run();}catch(e){
  if(e instanceof ZodError)return reply.code(422).send({code:'VALIDATION_ERROR'});
  const err=e as {code?:string;statusCode?:number};
  if(err?.code==='23505')return reply.code(409).send({code:'ENTITLEMENT_REQUEST_CONFLICT'});
  if(err?.statusCode&&[401,403,404,409,503].includes(err.statusCode))return reply.code(err.statusCode).send({code:err.code});
  throw e;
 }
}
export function registerHrEntitlementRoutes(app:FastifyInstance){
 const path='/api/shops/:shopId/hr/leave-entitlement';
 app.get(path,(request,reply)=>guarded(reply,async()=>{
  const {shopId}=params.parse(request.params);return readLeaveEntitlement(await actor(request,shopId,false),request.query);
 }));
 app.put(path,{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{
  const {shopId}=params.parse(request.params);return saveLeaveEntitlement(await actor(request,shopId,true),request.body);
 }));
}
