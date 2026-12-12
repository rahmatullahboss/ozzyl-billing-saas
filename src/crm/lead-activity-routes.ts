import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest, shopActor, type ShopActor} from '../auth.js';
import {createCrmLeadActivity,listCrmLeadActivities} from './lead-activity-repository.js';

const params=z.object({shopId:z.string().uuid(),leadId:z.string().uuid()});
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

export async function registerCrmLeadActivityRoutes(app:FastifyInstance):Promise<void>{
  const mutation = {config:{rateLimit:{max:60,timeWindow:'1 minute'}}} as const;

  app.get('/api/shops/:shopId/crm/leads/:leadId/activities', (request,reply)=>guarded(reply, async()=>{
    const {shopId,leadId}=params.parse((request as any).params);
    await requireOwner(request, shopId);
    return listCrmLeadActivities(shopId,leadId);
  }));

  app.post('/api/shops/:shopId/crm/leads/:leadId/activities', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId,leadId}=params.parse((request as any).params);
    const member=await requireOwner(request, shopId);
    return createCrmLeadActivity({id:member.id,shopId,role:member.role}, {...((request as any).body as object), leadId});
  }));
}
