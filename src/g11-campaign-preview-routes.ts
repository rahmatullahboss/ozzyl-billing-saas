/**
 * G11-M2 candidate route (NOT registered in app.ts).
 * POST /api/shops/:shopId/g11/campaigns/preview
 * Strict draft-only contract, no contact export, send or persistence.
 * Existing global app hook performs origin/CSRF checks; this route checks
 * them independently, so isolated registration cannot weaken protection.
 */
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor} from './auth.js';
import {config} from './config.js';
import {
  reviewG11CampaignDraft,G11CampaignDraftError,type G11CampaignDraftReview
} from '../shared/g11-campaign-draft.js';
import type {CampaignDraftPreview} from '../shared/g11-campaign-preview.js';
import {getG11ServerCampaignPreview,G11PreviewError} from './g11-campaign-preview-service.js';

const uuid=z.uuid();
const params=z.strictObject({shopId:uuid});
const body=z.strictObject({
  previewOnly:z.literal(true),sendingEnabled:z.literal(false),
  approvalStatus:z.literal('NOT_REQUESTED'),
  shopId:uuid,kind:z.enum(['NEW_ARRIVAL','SEASONAL','BIRTHDAY']),
  channel:z.enum(['SMS','EMAIL','WHATSAPP']),
  purpose:z.enum(['PROMOTIONAL_OFFERS','LOYALTY_OFFERS']),
  segment:z.enum(['top','repeat','oneTime','zeroPurchase']),
  windowDays:z.union([z.literal(30),z.literal(60),z.literal(90),z.null()]),
  language:z.enum(['bn','en']),title:z.string(),body:z.string(),
  productId:uuid.nullable(),startsAt:z.string(),endsAt:z.string(),
  estimatedUnitCostMinor:z.string(),budgetMinor:z.string()
});
export type G11PreviewRouteDeps=Readonly<{
  currentActor:(request:FastifyRequest)=>Promise<{id:string}|null>;
  currentMember:(request:FastifyRequest,shopId:string)=>Promise<{role:string}|null>;
  preview:(shopId:string,userId:string,draft:G11CampaignDraftReview)=>Promise<CampaignDraftPreview>;
  assertCsrf:(request:FastifyRequest)=>Promise<void>;
}>;
const defaultDeps:G11PreviewRouteDeps={
  currentActor:actorFromRequest,
  currentMember:shopActor,
  preview:getG11ServerCampaignPreview,
  assertCsrf:async request=>{
    const origin=request.headers.origin;
    if(request.headers['x-ozzyl-client']!=='1'||
      (origin!==undefined&&origin!==config.appOrigin))
      throw new G11PreviewError(403,'G11_CSRF_DENIED','অনুরোধ অনুমোদিত নয়');
  }
};
export function registerG11CampaignPreviewRoutes(
  app:FastifyInstance,deps:G11PreviewRouteDeps=defaultDeps
):void{
  app.post('/api/shops/:shopId/g11/campaigns/preview',
    {config:{rateLimit:{max:12,timeWindow:'1 hour'}}},
    async(request,reply)=>{
      reply.header('cache-control','private, no-store');
      try{
        const {shopId}=params.parse(request.params);
        await deps.assertCsrf(request);
        const actor=await deps.currentActor(request);
        if(!actor)return reply.code(401).send({
          code:'NOT_AUTHENTICATED',message:'লগইন প্রয়োজন'});
        const member=await deps.currentMember(request,shopId);
        if(!member||member.role!=='OWNER')
          return reply.code(403).send({
            code:'G11_OWNER_REQUIRED',message:'শুধু দোকানের মালিক প্রিভিউ দেখতে পারবেন'});
        const checked=body.parse(request.body);
        if(checked.shopId!==shopId)
          return reply.code(403).send({code:'G11_PREVIEW_SCOPE_DENIED',
            message:'ভিন্ন দোকানের ড্রাফট ব্যবহার করা যাবে না'});
        // Server recomputes all domain validation; client review is not an authority.
        const draft=reviewG11CampaignDraft(checked);
        return await deps.preview(shopId,actor.id,draft);
      }catch(error){
        if(error instanceof G11PreviewError)
          return reply.code(error.statusCode).send({code:error.code,message:error.message});
        if(error instanceof G11CampaignDraftError)
          return reply.code(422).send({code:error.code,message:'ড্রাফট যাচাই করা যায়নি'});
        if(error instanceof ZodError)
          return reply.code(422).send({code:'G11_DRAFT_SCHEMA_INVALID',
            message:'ড্রাফটের ফর্ম্যাট সঠিক নয়'});
        throw error;
      }
    });
}
