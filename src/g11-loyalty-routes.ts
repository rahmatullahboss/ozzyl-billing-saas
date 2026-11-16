/** G11-10/11/12/15: existing Fastify shop session / CSRF, no external sender. */
import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify';
import {z,ZodError} from 'zod';
import type {ShopActor} from './auth.js';
import {scopedTx} from './db.js';
import {HttpError} from './http-error.js';
import {LoyaltyPolicyError} from '../shared/g11-loyalty-contract.js';
import {
  loyaltySchemaPresent,loyaltyManagementEnabled,loyaltyPostingEnabled,
  readLoyaltyPolicyTx,setLoyaltyPolicyTx,changeLoyaltyMembershipTx,
  upsertLoyaltyPriceRuleTx,listLoyaltyPriceRulesTx,
  quoteLoyaltyProductPricesTx,issueLoyaltyReferralCodeTx,
  loyaltyCustomerOverviewTx,loyaltyOwnerDashboardTx,
  readLoyaltyMembershipTx,balanceLoyaltyPointsTx
} from './g11-loyalty-repository.js';

type Deps={requireShop:(req:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
  requireActive:(actor:ShopActor)=>void};
const uuid=z.uuid();
const params=z.strictObject({shopId:uuid});
const customerParams=params.extend({customerId:uuid});
const amount=z.string().regex(/^(0|[1-9][0-9]{0,15})$/);
const policy=z.strictObject({
  enabled:z.boolean(),
  earnUnitMinor:amount,
  redeemMinorPerPoint:amount,
  referralBonusPoints:amount,
  referralMinInvoiceMinor:amount,
  expiryDays:z.number().int().min(1).max(3650)
});
const membership=z.strictObject({
  tier:z.enum(['SILVER','GOLD','VIP']),
  customerGroup:z.enum(['RETAIL','WHOLESALE']),
  pointsMultiplierBps:z.number().int().min(0).max(30000),
  tierDiscountBps:z.number().int().min(0).max(3000)
});
const priceRule=z.strictObject({
  productId:uuid,ruleKind:z.enum(['TIER','WHOLESALE']),
  segment:z.enum(['SILVER','GOLD','VIP','WHOLESALE']),
  unitPriceMinor:amount,active:z.boolean()
});
const quote=z.strictObject({
  customerId:uuid,mode:z.enum(['TIER','WHOLESALE']),
  productIds:z.array(uuid).min(1).max(50)
});
function assertEnabled(manage=false){
  if(!loyaltySchemaPresent()||(manage&&!loyaltyManagementEnabled()))
    throw new HttpError(409,'LOYALTY_NOT_ACTIVATED','লয়্যালটি সিস্টেম এখনো চালু হয়নি');
}
const actor=(a:ShopActor)=>({shopId:a.shopId,userId:a.id,role:a.role});
async function respond<T>(reply:FastifyReply,body:()=>Promise<T>){
  try{return await body();}
  catch(e){
    if(e instanceof ZodError)return reply.code(422).send({
      code:'LOYALTY_SCHEMA_INVALID',message:'লয়্যালটির তথ্য সঠিক নয়'});
    if(e instanceof LoyaltyPolicyError)return reply.code(409).send({
      code:e.code,message:'লয়্যালটি নিয়ম বা অনুমতি যাচাই হয়নি'});
    if(e instanceof HttpError)return reply.code(e.statusCode).send({
      code:e.code,message:e.message});
    if((e as {code?:string})?.code==='23505')return reply.code(409).send({
      code:'LOYALTY_DUPLICATE',message:'এই তথ্য আগে থেকেই সংরক্ষিত আছে'});
    if((e as {code?:string})?.code==='23514'||(e as {code?:string})?.code==='23503')
      return reply.code(409).send({
        code:'LOYALTY_CONSTRAINT_DENIED',message:'লয়্যালটির শর্ত যাচাই হয়নি'});
    throw e;
  }
}
export function registerG11LoyaltyRoutes(app:FastifyInstance,deps:Deps){
  app.get('/api/shops/:shopId/g11/loyalty/status',async(req,reply)=>respond(reply,async()=>{
    const {shopId}=params.parse(req.params);
    await deps.requireShop(req,shopId);
    return {schemaPresent:loyaltySchemaPresent(),
      managementEnabled:loyaltyManagementEnabled(),postingEnabled:loyaltyPostingEnabled()};
  }));
  app.get('/api/shops/:shopId/g11/loyalty/benefits/:customerId',async(req,reply)=>
    respond(reply,async()=>{
      const {shopId,customerId}=customerParams.parse(req.params);
      await deps.requireShop(req,shopId);assertEnabled();
      return scopedTx(shopId,async tx=>{
        const member=await readLoyaltyMembershipTx(tx,shopId,customerId);
        const policy=await readLoyaltyPolicyTx(tx,shopId);
        const balance=member?await balanceLoyaltyPointsTx(tx,shopId,customerId):null;
        return {membership:member,policy:{
          enabled:policy.enabled,
          redeemMinorPerPoint:policy.redeemMinorPerPoint
        },availablePoints:balance?.availablePoints??'0',debtPoints:balance?.debtPoints??'0'};
      },{isolation:'REPEATABLE READ',readOnly:true});
    }));
  app.get('/api/shops/:shopId/g11/loyalty/dashboard',async(req,reply)=>respond(reply,async()=>{
    const {shopId}=params.parse(req.params);
    await deps.requireShop(req,shopId,true);assertEnabled();
    return scopedTx(shopId,tx=>loyaltyOwnerDashboardTx(tx,shopId),{
      isolation:'REPEATABLE READ',readOnly:true});
  }));
  app.get('/api/shops/:shopId/g11/loyalty/policy',async(req,reply)=>respond(reply,async()=>{
    const {shopId}=params.parse(req.params);
    await deps.requireShop(req,shopId,true);assertEnabled();
    return {policy:await scopedTx(shopId,tx=>readLoyaltyPolicyTx(tx,shopId),{
      isolation:'REPEATABLE READ',readOnly:true})};
  }));
  app.put('/api/shops/:shopId/g11/loyalty/policy',async(req,reply)=>respond(reply,async()=>{
    const {shopId}=params.parse(req.params),user=await deps.requireShop(req,shopId,true);
    deps.requireActive(user);assertEnabled(true);
    const data=policy.parse(req.body);
    return {policy:await scopedTx(shopId,tx=>setLoyaltyPolicyTx(tx,actor(user),data))};
  }));
  app.get('/api/shops/:shopId/g11/loyalty/customers/:customerId',async(req,reply)=>
    respond(reply,async()=>{
      const {shopId,customerId}=customerParams.parse(req.params);
      await deps.requireShop(req,shopId,true);assertEnabled();
      return scopedTx(shopId,tx=>loyaltyCustomerOverviewTx(tx,shopId,customerId),{
        isolation:'REPEATABLE READ',readOnly:true});
    }));
  app.put('/api/shops/:shopId/g11/loyalty/customers/:customerId',async(req,reply)=>
    respond(reply,async()=>{
      const {shopId,customerId}=customerParams.parse(req.params);
      const user=await deps.requireShop(req,shopId,true);deps.requireActive(user);assertEnabled(true);
      const input=membership.parse(req.body);
      return {membership:await scopedTx(shopId,tx=>
        changeLoyaltyMembershipTx(tx,actor(user),customerId,input))};
    }));
  app.post('/api/shops/:shopId/g11/loyalty/customers/:customerId/referral-code',
    async(req,reply)=>respond(reply,async()=>{
      const {shopId,customerId}=customerParams.parse(req.params);
      const user=await deps.requireShop(req,shopId,true);deps.requireActive(user);assertEnabled(true);
      return scopedTx(shopId,tx=>issueLoyaltyReferralCodeTx(tx,actor(user),customerId));
    }));
  app.get('/api/shops/:shopId/g11/loyalty/prices',async(req,reply)=>respond(reply,async()=>{
    const {shopId}=params.parse(req.params);
    await deps.requireShop(req,shopId,true);assertEnabled();
    return {rules:await scopedTx(shopId,tx=>listLoyaltyPriceRulesTx(tx,shopId),{
      isolation:'REPEATABLE READ',readOnly:true})};
  }));
  app.put('/api/shops/:shopId/g11/loyalty/prices',async(req,reply)=>respond(reply,async()=>{
    const {shopId}=params.parse(req.params),user=await deps.requireShop(req,shopId,true);
    deps.requireActive(user);assertEnabled(true);
    const input=priceRule.parse(req.body);
    return {rule:await scopedTx(shopId,tx=>upsertLoyaltyPriceRuleTx(tx,actor(user),input))};
  }));
  app.post('/api/shops/:shopId/g11/loyalty/prices/quote',async(req,reply)=>
    respond(reply,async()=>{
      const {shopId}=params.parse(req.params);
      await deps.requireShop(req,shopId);assertEnabled();
      const body=quote.parse(req.body);
      return {lines:await scopedTx(shopId,tx=>
        quoteLoyaltyProductPricesTx(tx,shopId,body.customerId,body.mode,body.productIds),
        // FOR SHARE price/catalog locks require a read-write transaction;
        // this quote performs SELECT only, with no financial mutation.
        {isolation:'REPEATABLE READ'})};
    }));
}
