import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,cookieName,sessionTokenHash} from '../auth.js';
import {assignRoster,listRoster} from './roster-repository.js';
import {hrEmployeeUuid} from './employee-schema.js';

const params=z.strictObject({shopId:hrEmployeeUuid});
async function owner(request:FastifyRequest,shopId:string,write:boolean){
  const actor=await actorFromRequest(request);
  if(!actor)throw Object.assign(new Error('NOT_AUTHENTICATED'),{statusCode:401,code:'NOT_AUTHENTICATED'});
  const member=await shopActor(request,shopId);
  if(!member||member.role!=='OWNER')throw Object.assign(new Error('FORBIDDEN'),{statusCode:403,code:'FORBIDDEN'});
  if(write&&!activeSubscription(member))throw Object.assign(new Error('SUBSCRIPTION_REQUIRED'),{statusCode:403,code:'SUBSCRIPTION_REQUIRED'});
  return member;
}
async function guarded(reply:FastifyReply,run:()=>Promise<unknown>){
  reply.header('cache-control','no-store');
  try{return await run();}
  catch(e){
    if(e instanceof ZodError)return reply.code(422).send({code:'VALIDATION_ERROR'});
    const err=e as {code?:string;statusCode?:number};
    if(err?.code==='23505')return reply.code(409).send({code:'ROSTER_REQUEST_CONFLICT'});
    if(err?.statusCode&&[401,403,404,409,503].includes(err.statusCode))
      return reply.code(err.statusCode).send({code:err.code});
    throw e;
  }
}
/** Do not mount until the migration, restricted writer boundary and local QA are admitted by A00. */
export function registerHrRosterRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/hr/roster',(request,reply)=>guarded(reply,async()=>{
    const {shopId}=params.parse(request.params);
    const actor=await owner(request,shopId,false);
    return listRoster({...actor,sessionTokenHash:sessionTokenHash(request.cookies[cookieName]??'')},request.query);
  }));
  app.put('/api/shops/:shopId/hr/roster',{config:{rateLimit:{max:60,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{
    const {shopId}=params.parse(request.params);
    const actor=await owner(request,shopId,true);
    return assignRoster({...actor,sessionTokenHash:sessionTokenHash(request.cookies[cookieName]??'')},request.body);
  }));
}
