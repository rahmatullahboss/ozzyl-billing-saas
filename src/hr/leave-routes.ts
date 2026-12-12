import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest, shopActor, cookieName, sessionTokenHash, type ShopActor} from '../auth.js';
import {createHrLeaveRequest,listHrLeaveRequests,decideHrLeaveRequest} from './leave-repository.js';

const shopParams=z.object({shopId:z.string().uuid()});
const leaveParams=z.object({shopId:z.string().uuid(),leaveId:z.string().uuid()});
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
    // The PG18 partial GiST exclusion guard, when admitted, returns 23P01.
    // Map only our specific constraint to avoid concealing unrelated DB errors.
    if((e as {code?:string;constraint?:string})?.code==='23P01' &&
       (e as {constraint?:string})?.constraint==='hr_leave_approved_no_overlap')
      return reply.code(409).send({code:'LEAVE_APPROVAL_OVERLAP',
        message:'এই কর্মীর একই তারিখে আরেকটি অনুমোদিত ছুটি রয়েছে'});
    if (isHrErr(e)) return reply.code(e.statusCode).send({code:e.code,message:e.message});
    if (e instanceof ZodError) return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফর্মের তথ্য সঠিক নয়'});
    throw e;
  }
}

export async function registerHrLeaveRoutes(app:FastifyInstance):Promise<void>{
  const mutation = {config:{rateLimit:{max:30,timeWindow:'1 minute'}}} as const;

  app.get('/api/shops/:shopId/hr/leaves', (request,reply)=>guarded(reply, async()=>{
    const {shopId}=shopParams.parse((request as any).params);
    await requireOwner(request, shopId);
    return listHrLeaveRequests(shopId);
  }));

  app.post('/api/shops/:shopId/hr/leaves', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId}=shopParams.parse((request as any).params);
    const member=await requireOwner(request, shopId);
    return createHrLeaveRequest({id:member.id,shopId,role:member.role}, (request as any).body);
  }));

  app.post('/api/shops/:shopId/hr/leaves/:leaveId/decision', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId,leaveId}=leaveParams.parse((request as any).params);
    const member=await requireOwner(request, shopId);
    const body=z.strictObject({status:z.enum(['APPROVED','REJECTED','CANCELLED'])}).parse((request as any).body);
    return decideHrLeaveRequest({id:member.id,shopId,role:member.role,
      sessionTokenHash:sessionTokenHash(request.cookies[cookieName]??'')}, leaveId, body.status);
  }));
}
