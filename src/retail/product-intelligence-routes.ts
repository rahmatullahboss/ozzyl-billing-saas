import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor} from '../auth.js';
import {getProductIntelligence,ProductIntelligenceError} from './product-intelligence-service.js';

const params=z.object({shopId:z.string().uuid()}).strict();
export const productIntelligenceQuery=z.object({
  windowDays:z.coerce.number().int().refine(n=>[30,60,90].includes(n)).default(30),
  page:z.coerce.number().int().min(1).max(10000).default(1),
  pageSize:z.coerce.number().int().min(1).max(100).default(20),
  view:z.enum(['ALL','FAST','SLOW','NORMAL','NEW','UNSOLD','DEAD_STOCK','ZERO_SALES','UNKNOWN']).default('ALL'),
  search:z.string().trim().max(80).default('')
}).strict();

// A00 registration hook: registerProductIntelligenceRoutes(app) inside src/app.ts.
// This file deliberately does not change the shared router or navigation.
export function registerProductIntelligenceRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/retail/product-intelligence',
    async(request:FastifyRequest,reply)=>{
      const actor=await actorFromRequest(request);
      if(!actor)return reply.code(401).send({code:'NOT_AUTHENTICATED',message:'লগইন করুন'});
      try{
        const {shopId}=params.parse(request.params);
        const member=await shopActor(request,shopId);
        if(!member||member.role!=='OWNER')
          return reply.code(403).send({code:'FORBIDDEN',message:'এই রিপোর্ট শুধু মালিকের জন্য'});
        const filter=productIntelligenceQuery.parse(request.query);
        return await getProductIntelligence(shopId,actor.id,{
          ...filter,windowDays:filter.windowDays as 30|60|90
        });
      }catch(error){
        if(error instanceof ProductIntelligenceError)
          return reply.code(error.statusCode).send({code:error.code,message:error.message});
        if(error instanceof ZodError)
          return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফিল্টার সঠিক নয়'});
        throw error;
      }
    });
}
