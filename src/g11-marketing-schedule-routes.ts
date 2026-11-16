/** Owner-only G11 scheduling and delivery-evidence analytics.
 * Never includes recipients, contact details, secrets or an activation toggle.
 */
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor} from './auth.js';
import {G11CampaignStoreError} from './g11-campaign-store.js';
import {scheduleG11VerifiedCampaign} from './g11-durable-schedule.js';
import {cancelG11Campaign} from './g11-campaign-control.js';
import {scopedTx} from './db.js';
import {registerG11ShopDispatchPolicyRoutes} from './g11-shop-dispatch-policy.js';

const params=z.strictObject({shopId:z.uuid(),campaignId:z.uuid()});
type Deps=Readonly<{
  principal:(r:FastifyRequest,shopId:string)=>Promise<string|null>;
  schedule:(shopId:string,owner:string,campaignId:string)=>
    ReturnType<typeof scheduleG11VerifiedCampaign>;
  cancel?:(shopId:string,owner:string,campaignId:string)=>ReturnType<typeof cancelG11Campaign>;
}>;
const defaultDeps:Deps={
  principal:async (r,shopId)=>{
    const actor=await actorFromRequest(r);
    if(!actor)return null;
    const membership=await shopActor(r,shopId);
    if(membership?.role!=='OWNER')throw new G11CampaignStoreError(403,'G11_OWNER_REQUIRED');
    return actor.id;
  },
  schedule:scheduleG11VerifiedCampaign,
  cancel:cancelG11Campaign
};
export function registerG11MarketingScheduleRoutes(app:FastifyInstance,deps:Deps=defaultDeps):void{
  registerG11ShopDispatchPolicyRoutes(app);
  app.post('/api/shops/:shopId/g11/campaigns/:campaignId/schedule',
    {config:{rateLimit:{max:6,timeWindow:'1 hour'}}},async(request,reply)=>{
      reply.header('cache-control','private, no-store');
      try{
        const ids=params.parse(request.params);
        if(request.headers['x-ozzyl-client']!=='1')
          throw new G11CampaignStoreError(403,'G11_CSRF_DENIED');
        const actor=await deps.principal(request,ids.shopId);
        if(!actor)return reply.code(401).send({code:'NOT_AUTHENTICATED'});
        return await deps.schedule(ids.shopId,actor,ids.campaignId);
      }catch(error){
        if(error instanceof G11CampaignStoreError)
          return reply.code(error.statusCode).send({code:error.code});
        if(error instanceof ZodError)return reply.code(422).send({code:'G11_INVALID_SCOPE'});
        throw error;
      }
    });
  app.post('/api/shops/:shopId/g11/campaigns/:campaignId/cancel',
    {config:{rateLimit:{max:6,timeWindow:'1 hour'}}},async(request,reply)=>{
      reply.header('cache-control','private, no-store');
      try{
        const ids=params.parse(request.params);
        if(request.headers['x-ozzyl-client']!=='1')
          throw new G11CampaignStoreError(403,'G11_CSRF_DENIED');
        const actor=await deps.principal(request,ids.shopId);
        if(!actor)return reply.code(401).send({code:'NOT_AUTHENTICATED'});
        if(!deps.cancel)return reply.code(503).send({code:'G11_CANCEL_NOT_READY'});
        return await deps.cancel(ids.shopId,actor,ids.campaignId);
      }catch(error){
        if(error instanceof G11CampaignStoreError)
          return reply.code(error.statusCode).send({code:error.code});
        if(error instanceof ZodError)return reply.code(422).send({code:'G11_INVALID_SCOPE'});
        throw error;
      }
    });
  app.get('/api/shops/:shopId/g11/campaigns/:campaignId/delivery-evidence',
    async(request,reply)=>{
      reply.header('cache-control','private, no-store');
      try{
        const ids=params.parse(request.params);
        const actor=await deps.principal(request,ids.shopId);
        if(!actor)return reply.code(401).send({code:'NOT_AUTHENTICATED'});
        return await scopedTx(ids.shopId,async tx=>{
          const campaign=await tx.query(`
            SELECT 1 FROM g11_campaigns WHERE shop_id=$1 AND id=$2
              AND created_by=$3
          `,[ids.shopId,ids.campaignId,actor]);
          if(!campaign.rowCount)
            throw new G11CampaignStoreError(404,'G11_CAMPAIGN_NOT_FOUND');
          const jobs=await tx.query<{
            queued:string;leased:string;awaiting:string;unknown:string;
            confirmed:string;failed:string;suppressed:string;
          }>(`
            SELECT COUNT(*) FILTER(WHERE status='QUEUED')::text AS queued,
              COUNT(*) FILTER(WHERE status='LEASED')::text AS leased,
              COUNT(*) FILTER(WHERE status='UNKNOWN_ACCEPTANCE')::text AS unknown,
              COUNT(*) FILTER(WHERE status='AWAITING_RECEIPT')::text AS awaiting,
              COUNT(*) FILTER(WHERE status='DONE')::text AS confirmed,
              COUNT(*) FILTER(WHERE status='FAILED')::text AS failed,
              COUNT(*) FILTER(WHERE status='SUPPRESSED')::text AS suppressed
            FROM g11_campaign_jobs WHERE shop_id=$1 AND campaign_id=$2
          `,[ids.shopId,ids.campaignId]);
          const finance=await tx.query<{
            billed_count:string;total_cost:string|null;missing_count:string;
            attempted_count:string;delivered_event_count:string
          }>(`
            SELECT COUNT(*) FILTER(WHERE event_type='ATTEMPTED')::text AS attempted_count,
              COUNT(*) FILTER(WHERE event_type='DELIVERED')::text AS delivered_event_count,
              COUNT(*) FILTER(WHERE verified_cost_minor IS NOT NULL)::text AS billed_count,
              SUM(verified_cost_minor)::text AS total_cost,
              COUNT(*) FILTER(WHERE event_type='DELIVERED' AND
                verified_cost_minor IS NULL)::text AS missing_count
            FROM g11_campaign_delivery_events
            WHERE shop_id=$1 AND campaign_id=$2 AND origin='VERIFIED_PROVIDER'
          `,[ids.shopId,ids.campaignId]);
          return {campaignId:ids.campaignId,providerDeliveredCount:jobs.rows[0]?.confirmed??'0',
            awaitingProviderCount:jobs.rows[0]?.awaiting??'0',
            leasedCount:jobs.rows[0]?.leased??'0',
            unknownAcceptanceCount:jobs.rows[0]?.unknown??'0',
            verifiedProviderAttempts:finance.rows[0]?.attempted_count??'0',
            verifiedDeliveryEvents:finance.rows[0]?.delivered_event_count??'0',
            queuedCount:jobs.rows[0]?.queued??'0',
            failedCount:jobs.rows[0]?.failed??'0',
            suppressedCount:jobs.rows[0]?.suppressed??'0',
            verifiedProviderBilledEvents:finance.rows[0]?.billed_count??'0',
            // An empty ledger (or a delivery receipt without a provider bill) is
            // never proof of zero provider charges. Billing reconciliation
            // has no authoritative source in M3/M4/M5, so fail closed.
            actualProviderCostMinor:null,
            actualCostKnown:false,
            attributedConversions:null,
            testAdapterReceiptsExcluded:true};
        },{isolation:'REPEATABLE READ',readOnly:true});
      }catch(error){
        if(error instanceof G11CampaignStoreError)
          return reply.code(error.statusCode).send({code:error.code});
        if(error instanceof ZodError)return reply.code(422).send({code:'G11_INVALID_SCOPE'});
        throw error;
      }
    });
}
