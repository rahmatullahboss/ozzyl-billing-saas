import type {FastifyInstance,FastifyReply,FastifyRequest} from 'fastify';
import {actorFromRequest,shopActor,activeSubscription,sessionTokenHash,cookieName,type ShopActor} from '../auth.js';
import {auditClientIp} from './audit-repository.js';
import {
  RefundError,RefundShopParams,RefundBillParams,RefundInput,
  RefundPolicyInput,RefundIdempotencyKey,type RefundActor
} from './refund-schema.js';
import {recordFullRefund,readInvoiceRefund,readRefundPolicy,updateRefundPolicy,readImmediateRefundContext} from './refund-repository.js';

async function refundActor(request:FastifyRequest,shopId:string,ownerOnly=false):Promise<ShopActor>{
  const session=await actorFromRequest(request);
  if(!session)throw new RefundError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const member=await shopActor(request,shopId);
  if(!member||(ownerOnly&&member.role!=='OWNER'))
    throw new RefundError(403,'FORBIDDEN','এই দোকানে অনুমতি নেই');
  if(!activeSubscription(member))
    throw new RefundError(403,'SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে');
  return member;
}
async function respond<T>(reply:FastifyReply,handler:()=>Promise<T>){
  try{return await handler();}
  catch(error){
    if(error instanceof RefundError)
      return reply.code(error.statusCode).send({code:error.code,message:error.message});
    throw error;
  }
}

/** Agent 00 registers once after the shared auth, CSRF, and rate-limit hooks. */
export function registerRetailRefundRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/refund-policy',async(request,reply)=>respond(reply,async()=>{
    const {shopId}=RefundShopParams.parse(request.params);
    const owner=await refundActor(request,shopId,true);
    return readRefundPolicy(shopId,owner.id);
  }));
  app.put('/api/shops/:shopId/refund-policy',
    {config:{rateLimit:{max:12,timeWindow:'1 hour'}}},
    async(request,reply)=>respond(reply,async()=>{
      const {shopId}=RefundShopParams.parse(request.params);
      const owner=await refundActor(request,shopId,true);
      const body=RefundPolicyInput.parse(request.body);
      return updateRefundPolicy(shopId,owner.id,body,auditClientIp(request));
    }));
  app.get('/api/shops/:shopId/bills/:billId/refund-context',async(request,reply)=>respond(reply,async()=>{
    reply.header('cache-control','private, no-store');
    const {shopId,billId}=RefundBillParams.parse(request.params);
    return readImmediateRefundContext(await refundActor(request,shopId),billId);
  }));
  app.get('/api/shops/:shopId/bills/:billId/refund',async(request,reply)=>respond(reply,async()=>{
    const {shopId,billId}=RefundBillParams.parse(request.params);
    const actor=await refundActor(request,shopId);
    const refund=await readInvoiceRefund(actor,billId);
    if(!refund)throw new RefundError(404,'REFUND_NOT_FOUND','এই বিলের রিফান্ড রেকর্ড নেই');
    return refund;
  }));
  app.post('/api/shops/:shopId/bills/:billId/refund',
    {config:{rateLimit:{max:15,timeWindow:'1 hour'}}},
    async(request,reply)=>respond(reply,async()=>{
      const {shopId,billId}=RefundBillParams.parse(request.params);
      const actor=await refundActor(request,shopId);
      const key=RefundIdempotencyKey.safeParse(request.headers['idempotency-key']);
      if(!key.success)
        throw new RefundError(422,'IDEMPOTENCY_REQUIRED','প্রতিটি রিফান্ডে একটি নিরাপদ অনুরোধ আইডি প্রয়োজন');
      const input=RefundInput.parse(request.body);
      const token=request.cookies[cookieName];
      const result=await recordFullRefund(actor,billId,input,key.data,auditClientIp(request),token?{actor,sessionHash:sessionTokenHash(token)}:undefined);
      return reply.code(result.replayed?200:201).send(result);
    }));
}
