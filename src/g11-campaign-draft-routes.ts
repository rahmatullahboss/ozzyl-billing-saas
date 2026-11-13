/** Owner-only G11 draft persistence; no send, provider or checkout side effects. */
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor} from './auth.js';
import {config} from './config.js';
import {reviewG11CampaignDraft,G11CampaignDraftError,
  type G11CampaignDraftReview} from '../shared/g11-campaign-draft.js';
import {saveG11CampaignDraft,listG11CampaignDrafts,
  G11CampaignStoreError,type G11CampaignCreateReceipt,
  type G11SavedCampaign} from './g11-campaign-store.js';

const uuid=z.uuid();
const params=z.strictObject({shopId:uuid});
const draftSchema=z.strictObject({
  previewOnly:z.literal(true),sendingEnabled:z.literal(false),
  approvalStatus:z.literal('NOT_REQUESTED'),shopId:uuid,
  kind:z.enum(['NEW_ARRIVAL','SEASONAL','BIRTHDAY']),
  channel:z.enum(['SMS','WHATSAPP']),
  purpose:z.enum(['PROMOTIONAL_OFFERS','LOYALTY_OFFERS']),
  segment:z.enum(['top','repeat','oneTime','zeroPurchase']),
  windowDays:z.union([z.literal(30),z.literal(60),z.literal(90),z.null()]),
  language:z.enum(['bn','en']),title:z.string(),body:z.string(),
  productId:uuid.nullable(),startsAt:z.string(),endsAt:z.string(),
  estimatedUnitCostMinor:z.string(),budgetMinor:z.string()
});
const createBody=z.strictObject({requestKey:uuid,draft:draftSchema});
export type G11CampaignDraftDeps=Readonly<{
  actor:(r:FastifyRequest)=>Promise<{id:string}|null>;
  membership:(r:FastifyRequest,shopId:string)=>Promise<{role:string}|null>;
  csrf:(r:FastifyRequest)=>Promise<void>;
  create:(shopId:string,userId:string,draft:G11CampaignDraftReview,key:string)=>
    Promise<G11CampaignCreateReceipt>;
  list:(shopId:string,userId:string)=>Promise<Readonly<{
    campaigns:readonly G11SavedCampaign[];sendingEnabled:false
  }>>;
}>;
const defaultDeps:G11CampaignDraftDeps={
  actor:actorFromRequest,
  membership:shopActor,
  csrf:async request=>{
    if(request.headers['x-ozzyl-client']!=='1'||
       (request.headers.origin&&request.headers.origin!==config.appOrigin))
      throw new G11CampaignStoreError(403,'G11_CSRF_DENIED');
  },
  create:saveG11CampaignDraft,
  list:listG11CampaignDrafts
};
function errorReply(reply:{
  code:(code:number)=>{send:(data:unknown)=>unknown}
},error:unknown):unknown{
  if(error instanceof G11CampaignStoreError)
    return reply.code(error.statusCode).send({code:error.code,message:error.message});
  if(error instanceof G11CampaignDraftError||error instanceof ZodError)
    return reply.code(422).send({code:'G11_CAMPAIGN_INPUT_INVALID',
      message:'Campaign draft data is invalid'});
  throw error;
}
export function registerG11CampaignDraftRoutes(
  app:FastifyInstance,deps:G11CampaignDraftDeps=defaultDeps
):void{
  const authorize=async (request:FastifyRequest,shopId:string)=>{
    const actor=await deps.actor(request);
    if(!actor)throw new G11CampaignStoreError(401,'NOT_AUTHENTICATED');
    const membership=await deps.membership(request,shopId);
    if(membership?.role!=='OWNER')
      throw new G11CampaignStoreError(403,'G11_OWNER_REQUIRED');
    return actor.id;
  };
  app.get('/api/shops/:shopId/g11/campaigns/drafts',async(request,reply)=>{
    reply.header('cache-control','private, no-store');
    try{
      const {shopId}=params.parse(request.params);
      const actor=await authorize(request,shopId);
      return await deps.list(shopId,actor);
    }catch(error){return errorReply(reply,error);}
  });
  app.post('/api/shops/:shopId/g11/campaigns/drafts',
    {config:{rateLimit:{max:10,timeWindow:'1 hour'}}},async(request,reply)=>{
    reply.header('cache-control','private, no-store');
    try{
      const {shopId}=params.parse(request.params);
      await deps.csrf(request);
      const actor=await authorize(request,shopId);
      const checked=createBody.parse(request.body);
      if(checked.draft.shopId!==shopId)
        throw new G11CampaignStoreError(403,'G11_SHOP_MISMATCH');
      const draft=reviewG11CampaignDraft(checked.draft);
      const result=await deps.create(shopId,actor,draft,checked.requestKey);
      return reply.code(result.created?201:200).send(result);
    }catch(error){return errorReply(reply,error);}
  });
}
