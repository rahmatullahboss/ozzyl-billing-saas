/**
 * G11 owner-configurable dispatch limits. A policy is NOT provider activation.
 * Only the isolated marketing writer may persist it. Independent A00 approval
 * of credentials/templates is still required before outbound send.
 */
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor,activeSubscription} from './auth.js';
import {scopedTx} from './db.js';
import {withG11MarketingWriteTx,G11MarketingNotReady} from './g11-marketing-db.js';
import {G11CampaignStoreError} from './g11-campaign-store.js';

const scope=z.strictObject({shopId:z.uuid()});
const body=z.strictObject({
  enabled:z.boolean(),
  sendStartMinute:z.number().int().min(0).max(1439),
  sendEndMinute:z.number().int().min(1).max(1440),
  maxAttemptsPerMinute:z.number().int().min(1).max(60),
  dailyBudgetMinor:z.string().regex(/^(0|[1-9][0-9]{0,15})$/)
}).refine(x=>x.sendStartMinute<x.sendEndMinute&&
  BigInt(x.dailyBudgetMinor)<=9007199254740991n);
type PolicyInput=z.infer<typeof body>;
type Row={
  enabled:boolean;send_start_minute:number;send_end_minute:number;
  max_attempts_per_minute:number;daily_budget_minor:string;
};
const defaults=()=>({
  enabled:false,sendStartMinute:540,sendEndMinute:1200,
  maxAttemptsPerMinute:5,dailyBudgetMinor:'0',sendingEnabled:false as const
});
function present(row:Row){
  return {enabled:row.enabled,sendStartMinute:row.send_start_minute,
    sendEndMinute:row.send_end_minute,
    maxAttemptsPerMinute:row.max_attempts_per_minute,
    dailyBudgetMinor:String(row.daily_budget_minor),sendingEnabled:false as const};
}
function mapError(error:unknown){
  if(error instanceof G11CampaignStoreError)
    return {status:error.statusCode,code:error.code};
  if(error instanceof G11MarketingNotReady||
     ['42P01','42501','42703'].includes((error as {code?:string})?.code??''))
    return {status:503,code:'G11_POLICY_SCHEMA_OR_WRITER_NOT_READY'};
  if(error instanceof ZodError)return {status:422,code:'G11_POLICY_INVALID'};
  return null;
}
async function owner(request:FastifyRequest,shopId:string):Promise<string>{
  const actor=await actorFromRequest(request);
  if(!actor)throw new G11CampaignStoreError(401,'NOT_AUTHENTICATED');
  const membership=await shopActor(request,shopId);
  if(membership?.role!=='OWNER')
    throw new G11CampaignStoreError(403,'G11_OWNER_REQUIRED');
  return actor.id;
}
export function registerG11ShopDispatchPolicyRoutes(app:FastifyInstance):void{
  app.get('/api/shops/:shopId/g11/campaigns/dispatch-policy',async(request,reply)=>{
    reply.header('cache-control','private, no-store');
    try{
      const {shopId}=scope.parse(request.params);
      await owner(request,shopId);
      return await scopedTx(shopId,async tx=>{
        const result=await tx.query<Row>(`
          SELECT enabled,send_start_minute,send_end_minute,
            max_attempts_per_minute,daily_budget_minor::text
          FROM g11_shop_dispatch_policy WHERE shop_id=$1
        `,[shopId]);
        return result.rows[0]?present(result.rows[0]):defaults();
      },{readOnly:true,isolation:'REPEATABLE READ'});
    }catch(e){
      const err=mapError(e);if(err)return reply.code(err.status).send({code:err.code});
      throw e;
    }
  });
  app.put('/api/shops/:shopId/g11/campaigns/dispatch-policy',
    {config:{rateLimit:{max:8,timeWindow:'1 hour'}}},async(request,reply)=>{
      reply.header('cache-control','private, no-store');
      try{
        const {shopId}=scope.parse(request.params);
        if(request.headers['x-ozzyl-client']!=='1')
          throw new G11CampaignStoreError(403,'G11_CSRF_DENIED');
        const actor=await owner(request,shopId);
        const input=body.parse(request.body) as PolicyInput;
        if(input.enabled){
          const member=await shopActor(request,shopId);
          if(!member||!activeSubscription(member))
            throw new G11CampaignStoreError(403,'SUBSCRIPTION_EXPIRED');
        }
        return await withG11MarketingWriteTx(shopId,async tx=>{
          const member=await tx.query(`
            SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
              AND role='OWNER' AND active=true AND invite_revoked_at IS NULL
          `,[shopId,actor]);
          if(member.rowCount!==1)
            throw new G11CampaignStoreError(403,'G11_OWNER_REQUIRED');
          const row=await tx.query<Row>(`
            INSERT INTO g11_shop_dispatch_policy
              (shop_id,updated_by,enabled,send_start_minute,send_end_minute,
               max_attempts_per_minute,daily_budget_minor)
            VALUES($1,$2,$3,$4,$5,$6,$7::bigint)
            ON CONFLICT(shop_id) DO UPDATE SET
              updated_by=EXCLUDED.updated_by,enabled=EXCLUDED.enabled,
              send_start_minute=EXCLUDED.send_start_minute,
              send_end_minute=EXCLUDED.send_end_minute,
              max_attempts_per_minute=EXCLUDED.max_attempts_per_minute,
              daily_budget_minor=EXCLUDED.daily_budget_minor,
              updated_at=clock_timestamp()
            RETURNING enabled,send_start_minute,send_end_minute,
              max_attempts_per_minute,daily_budget_minor::text
          `,[shopId,actor,input.enabled,input.sendStartMinute,
            input.sendEndMinute,input.maxAttemptsPerMinute,input.dailyBudgetMinor]);
          return present(row.rows[0]!);
        });
      }catch(e){
        const err=mapError(e);if(err)return reply.code(err.status).send({code:err.code});
        throw e;
      }
    });
}
