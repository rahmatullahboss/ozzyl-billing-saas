import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import {actorFromRequest} from '../auth.js';
import {lifecycleAcceptance,lifecycleReason,lifecycleShopParams,lifecycleStaffParams} from './staff-lifecycle-schema.js';
import {StaffLifecycleError,acceptCashierReactivation,disableCashier,listStaffLifecycle,
  reissueCashierInvitation,requestReactivation} from './staff-lifecycle-service.js';

async function authenticated(request:FastifyRequest){
  const actor=await actorFromRequest(request);
  if(!actor)throw new StaffLifecycleError(401,'NOT_AUTHENTICATED','লগইন করুন');
  return actor.id;
}
async function guard<T>(reply:FastifyReply,handler:()=>Promise<T>){
  try{return await handler();}
  catch(e){
    if(e instanceof StaffLifecycleError)
      return reply.code(e.statusCode).send({code:e.code,message:e.message});
    throw e;
  }
}
/** Agent 00 registers this exported function after existing cookies, CSRF, rate limit and error handling. */
export function registerStaffLifecycleRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/staff-lifecycle',async(request,reply)=>guard(reply,async()=>{
    const {shopId}=lifecycleShopParams.parse(request.params);
    return listStaffLifecycle(shopId,await authenticated(request));
  }));
  app.post('/api/shops/:shopId/staff/:userId/lifecycle/disable',
    {config:{rateLimit:{max:30,timeWindow:'1 hour'}}},
    async(request,reply)=>guard(reply,async()=>{
      const {shopId,userId}=lifecycleStaffParams.parse(request.params);
      const {reason}=lifecycleReason.parse(request.body);
      return disableCashier(shopId,await authenticated(request),userId,reason);
    }));
  app.post('/api/shops/:shopId/staff/:userId/lifecycle/reactivate',
    {config:{rateLimit:{max:15,timeWindow:'1 hour'}}},
    async(request,reply)=>guard(reply,async()=>{
      const {shopId,userId}=lifecycleStaffParams.parse(request.params);
      const {reason}=lifecycleReason.parse(request.body);
      return requestReactivation(shopId,await authenticated(request),userId,reason);
    }));
  app.post('/api/shops/:shopId/staff/:userId/lifecycle/reissue-invitation',
    {config:{rateLimit:{max:15,timeWindow:'1 hour'}}},
    async(request,reply)=>guard(reply,async()=>{
      const {shopId,userId}=lifecycleStaffParams.parse(request.params);
      const {reason}=lifecycleReason.parse(request.body);
      return reissueCashierInvitation(shopId,await authenticated(request),userId,reason);
    }));
  app.post('/api/auth/staff-reactivation/accept',
    {config:{rateLimit:{max:15,timeWindow:'1 hour'}}},
    async(request,reply)=>guard(reply,async()=>{
      const {token}=lifecycleAcceptance.parse(request.body);
      return acceptCashierReactivation(token);
    }));
}
