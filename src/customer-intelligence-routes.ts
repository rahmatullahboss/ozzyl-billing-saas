import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor} from './auth.js';
import {customerUuid} from './customer-schema.js';
import {getCustomerIntelligence,CustomerIntelligenceError} from './customer-intelligence-service.js';
import type {CustomerIntelligenceQuery,CustomerIntelligenceResponse} from '../shared/customer-intelligence-contract.js';

const shopParams=z.strictObject({shopId:customerUuid});
const filters=z.strictObject({
  segment:z.enum(['top','repeat','oneTime','zeroPurchase']).default('top'),
  windowDays:z.coerce.number().int().refine(v=>[30,60,90].includes(v)).optional(),
  page:z.coerce.number().int().min(1).max(10000).default(1),
  limit:z.coerce.number().int().min(1).max(50).default(20)
});
type Actor={id:string};
type Member={role:string};
export type CustomerIntelligenceRouteDeps={
  currentActor:(request:FastifyRequest)=>Promise<Actor|null>;
  currentMember:(request:FastifyRequest,shopId:string)=>Promise<Member|null>;
  load:(shopId:string,userId:string,query:CustomerIntelligenceQuery)=>Promise<CustomerIntelligenceResponse>;
};
const defaultDeps:CustomerIntelligenceRouteDeps={
  currentActor:actorFromRequest,
  currentMember:shopActor,
  load:getCustomerIntelligence
};
/**
 * A00 registers this function in app.ts. No shared-route mutation in RI-03.
 * HTTP authentication happens before DB access; service independently rechecks
 * active OWNER membership inside a scoped REPEATABLE READ READ ONLY transaction.
 */
export function registerCustomerIntelligenceRoutes(
  app:FastifyInstance,deps:CustomerIntelligenceRouteDeps=defaultDeps
):void{
  app.get('/api/shops/:shopId/customers/intelligence',async(request,reply)=>{
    try{
      const {shopId}=shopParams.parse(request.params);
      const actor=await deps.currentActor(request);
      if(!actor)return reply.code(401).send({code:'NOT_AUTHENTICATED',message:'লগইন করুন'});
      const member=await deps.currentMember(request,shopId);
      if(!member||member.role!=='OWNER')
        return reply.code(403).send({code:'FORBIDDEN',message:'শুধু দোকানের মালিক এই প্রতিবেদন দেখতে পারবেন'});
      const input=filters.parse(request.query);
      return deps.load(shopId,actor.id,{
        segment:input.segment,
        windowDays:input.windowDays===30?30:input.windowDays===60?60:input.windowDays===90?90:null,
        page:input.page,limit:input.limit
      });
    }catch(error){
      if(error instanceof CustomerIntelligenceError)
        return reply.code(error.statusCode).send({code:error.code,message:error.message});
      if(error instanceof ZodError)
        return reply.code(422).send({code:'VALIDATION_ERROR',message:'রিপোর্টের ফিল্টার সঠিক নয়'});
      throw error;
    }
  });
}
