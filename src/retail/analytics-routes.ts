import type {FastifyInstance,FastifyRequest} from 'fastify';
import {ZodError} from 'zod';
import {actorFromRequest,shopActor} from '../auth.js';
import {retailAnalyticsParams,retailAnalyticsQuery} from './analytics-schema.js';
import {getRetailAnalytics,RetailAnalyticsError} from './analytics-service.js';

/** Agent 00: register once inside the existing app, before ready(); no second dashboard. */
export function registerRetailAnalyticsRoutes(app:FastifyInstance):void {
  app.get('/api/shops/:shopId/retail/analytics/insights',async(request:FastifyRequest,reply)=>{
    try {
      const {shopId}=retailAnalyticsParams.parse(request.params);
      const range=retailAnalyticsQuery.parse(request.query);
      const actor=await actorFromRequest(request);
      if(!actor)return reply.code(401).send({code:'NOT_AUTHENTICATED',message:'লগইন করুন'});
      const member=await shopActor(request,shopId);
      if(!member||member.role!=='OWNER')
        return reply.code(403).send({code:'FORBIDDEN',message:'শুধু দোকানের মালিক এই রিপোর্ট দেখতে পারবেন'});
      return getRetailAnalytics(shopId,actor.id,range);
    } catch(error){
      if(error instanceof RetailAnalyticsError)
        return reply.code(error.statusCode).send({code:error.code,message:error.message});
      if(error instanceof ZodError)
        return reply.code(422).send({code:'VALIDATION_ERROR',message:'তারিখ বা ক্যাটাগরি সঠিক নয়'});
      throw error;
    }
  });
}
