import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest, shopActor, cookieName, type ShopActor} from '../auth.js';
import {createBudgetPlan,listBudgetPlans,getBudgetVsActual} from './budget-repository.js';

const shopParams=z.object({shopId:z.string().uuid()});
type Err={statusCode:number;code:string;message:string};
function isErr(e:unknown):e is Err{ return !!e && typeof e==='object' && 'statusCode' in e && 'code' in e; }

async function requireOwner(request:FastifyRequest, shopId:string):Promise<ShopActor>{
  const actor = await actorFromRequest(request);
  if (!actor) throw {statusCode:401,code:'NOT_AUTHENTICATED',message:'লগইন করুন'};
  const member = await shopActor(request, shopId);
  if (!member || member.role !== 'OWNER') throw {statusCode:403,code:'FORBIDDEN',message:'এই দোকানে অনুমতি নেই'};
  return member;
}
async function guarded(reply:FastifyReply, run:()=>Promise<unknown>){
  try { return await run(); }
  catch (e) {
    if (isErr(e)) return reply.code(e.statusCode).send({code:e.code,message:e.message});
    if (e instanceof ZodError) return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফর্মের তথ্য সঠিক নয়'});
    throw e;
  }
}

export async function registerBudgetRoutes(app:FastifyInstance):Promise<void>{
  const mutation = {config:{rateLimit:{max:30,timeWindow:'1 minute'}}} as const;

  app.get('/api/shops/:shopId/budgets', (request,reply)=>guarded(reply, async()=>{
    const {shopId}=shopParams.parse((request as any).params);
    await requireOwner(request, shopId);
    return listBudgetPlans(shopId);
  }));

  app.post('/api/shops/:shopId/budgets', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId}=shopParams.parse((request as any).params);
    const member=await requireOwner(request, shopId);
    return createBudgetPlan({id:member.id,shopId,role:member.role}, (request as any).body);
  }));

  app.get('/api/shops/:shopId/budgets/:budgetId/vs-actual', (request,reply)=>guarded(reply, async()=>{
    const p=z.object({shopId:z.string().uuid(),budgetId:z.string().uuid()}).parse((request as any).params);
    await requireOwner(request, p.shopId);
    return getBudgetVsActual(p.shopId,p.budgetId,request.cookies[cookieName]??'');
  }));
}
