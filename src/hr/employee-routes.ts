import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest, shopActor, type ShopActor} from '../auth.js';
import {createHrEmployee,listHrEmployees,updateHrEmployee} from './employee-repository.js';

const shopParams=z.object({shopId:z.string().uuid()});
const empParams=z.object({shopId:z.string().uuid(),employeeId:z.string().uuid()});

type HrErr={statusCode:number;code:string;message:string};
function isHrErr(e:unknown):e is HrErr{ return !!e && typeof e==='object' && 'statusCode' in e && 'code' in e; }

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
    if (isHrErr(e)) return reply.code(e.statusCode).send({code:e.code,message:e.message});
    if (e instanceof ZodError) return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফর্মের তথ্য সঠিক নয়'});
    throw e;
  }
}

export async function registerHrEmployeeRoutes(app:FastifyInstance):Promise<void>{
  const mutation = {config:{rateLimit:{max:30,timeWindow:'1 minute'}}} as const;

  app.get('/api/shops/:shopId/hr/employees', (request,reply)=>guarded(reply, async()=>{
    const {shopId}=shopParams.parse((request as any).params);
    await requireOwner(request, shopId);
    return listHrEmployees(shopId);
  }));

  app.post('/api/shops/:shopId/hr/employees', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId}=shopParams.parse((request as any).params);
    const member=await requireOwner(request, shopId);
    return createHrEmployee({id:member.id,shopId,role:member.role,active:member.active}, (request as any).body);
  }));

  app.patch('/api/shops/:shopId/hr/employees/:employeeId', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId,employeeId}=empParams.parse((request as any).params);
    const member=await requireOwner(request, shopId);
    return updateHrEmployee({id:member.id,shopId,role:member.role,active:member.active}, employeeId, (request as any).body);
  }));
}
