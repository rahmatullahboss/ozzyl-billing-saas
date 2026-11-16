/**
 * G11 Coupon Owner operations + cashier quote. Default OFF in production.
 * Reuses existing Fastify app, auth cookies, CSRF, quote and PG transaction.
 * Never sends messages or posts financial evidence; only the unchanged
 * POST /bills can redeem a coupon when its separate posting gate is approved.
 */
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from './auth.js';
import {config} from './config.js';
import {HttpError} from './http-error.js';
import {scopedG11CouponCheckoutTx} from './g11-coupon-checkout-db.js';
import {g11CouponLedgerPresent,g11CouponPostingEnabled} from './g11-coupon-aware-financial-tx.js';
import {
  issueG11CouponOfferTx,activateG11CouponOfferTx,closeG11CouponOfferTx,
  quoteG11CouponInCheckoutTx
} from './g11-coupon-pg-repository.js';
import {CouponPostingError} from './g11-coupon-checkout-contract.js';
import {calculateLines} from './money.js';
import {configureG11CouponScopeTx,readG11CouponScopeTx} from './g11-coupon-eligibility-repository.js';
import {G11CouponScopeError} from '../shared/g11-coupon-eligibility.js';
import {assertG11CouponActorTx} from './g11-coupon-pg-repository.js';
const uuid=z.uuid();
const params=z.strictObject({shopId:uuid});
const offerParams=params.extend({offerId:uuid});
const minor=z.string().regex(/^(0|[1-9][0-9]{0,15})$/);
const draft=z.strictObject({
  code:z.string().regex(/^[A-Z0-9][A-Z0-9_-]{3,31}$/),
  discountMode:z.enum(['FIXED_MINOR','PERCENT_BPS']),
  discountValue:minor,
  minimumSubtotalMinor:minor,
  maximumCouponDiscountMinor:minor.nullable(),
  startsAt:z.string().datetime({offset:true}),
  endsAt:z.string().datetime({offset:true}),
  campaignUseLimit:z.string().regex(/^[1-9][0-9]{0,8}$/),
  customerUseLimit:z.string().regex(/^[1-9][0-9]{0,8}$/)
});
const scopeDraft=z.strictObject({
  mode:z.enum(['ALL','PRODUCT','CATEGORY','PRODUCT_OR_CATEGORY']),
  productIds:z.array(uuid).max(100),categoryIds:z.array(uuid).max(100),
  seasonCode:z.string().regex(/^[A-Z0-9_-]{2,32}$/).nullable(),
  seasonStartsAt:z.string().datetime({offset:true}).nullable(),
  seasonEndsAt:z.string().datetime({offset:true}).nullable()
});
const preview=z.strictObject({
  customerId:uuid,
  couponCode:z.string().regex(/^[A-Z0-9][A-Z0-9_-]{3,31}$/),
  lines:z.array(z.strictObject({
    description:z.string().trim().min(1).max(200),
    quantity:z.string(),unitPriceMinor:z.number().int().nonnegative().safe(),
    productId:uuid.optional()
  })).min(1).max(80)
});
function csrf(request:FastifyRequest){
  if(request.headers['x-ozzyl-client']!=='1'||
    (request.headers.origin!==undefined&&request.headers.origin!==config.appOrigin))
    throw new HttpError(403,'G11_COUPON_CSRF_DENIED','অনুরোধ যাচাই করা যায়নি');
}
async function member(request:FastifyRequest,shopId:string,ownerOnly:boolean){
  const a=await actorFromRequest(request);
  if(!a)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const m=await shopActor(request,shopId);
  if(!m||ownerOnly&&m.role!=='OWNER')
    throw new HttpError(403,'G11_COUPON_SCOPE_DENIED','এই দোকানে অনুমতি নেই');
  if(!activeSubscription(m))
    throw new HttpError(403,'SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ');
  return m;
}
const manageEnabled=()=>g11CouponLedgerPresent()&&
  process.env.G11_COUPON_MANAGEMENT_ENABLED==='true';
function requireManage(){
  if(!manageEnabled())
    throw new HttpError(409,'G11_COUPON_MANAGEMENT_DISABLED','কুপন ম্যানেজমেন্ট এখনো চালু হয়নি');
}
function requireQuote(){
  if(!g11CouponPostingEnabled())
    throw new HttpError(409,'G11_COUPON_POSTING_DISABLED','কুপন বিলিং এখনো চালু হয়নি');
}
const actor=(m:ShopActor)=>({shopId:m.shopId,userId:m.id,role:m.role});
async function handle<T>(fn:()=>Promise<T>,reply:{code:(v:number)=>{send:(x:unknown)=>unknown}}){
  try{return await fn();}
  catch(error){
    if(error instanceof ZodError)
      return reply.code(422).send({code:'G11_COUPON_SCHEMA_INVALID',message:'কুপন তথ্য সঠিক নয়'});
    if(error instanceof G11CouponScopeError)
      return reply.code(409).send({code:error.code,message:'কুপন পণ্য/ক্যাটাগরি/সিজন নিয়ম যাচাই হয়নি'});
    if(error instanceof CouponPostingError)
      return reply.code(409).send({code:error.code,message:'কুপন শর্ত বা অনুমতি যাচাই করা যায়নি'});
    if(error instanceof HttpError)
      return reply.code(error.statusCode).send({code:error.code,message:error.message});
    // The independent coupon credential may be absent, revoked or unsafe.
    // Report a stable 503 without leaking pool/PG identity, passwords or SQL.
    // This must not affect ordinary POS billing while coupon is disabled.
    if((error as {code?:string})?.code==='G11_COUPON_CHECKOUT_WRITER_NOT_READY')
      return reply.code(503).send({code:'G11_COUPON_CHECKOUT_WRITER_NOT_READY',
        message:'কুপন সেবা সাময়িকভাবে উপলব্ধ নয়'});
    const pg=error as {code?:string};
    if(pg?.code==='23505')
      return reply.code(409).send({code:'G11_COUPON_DUPLICATE_CODE',message:'এই কুপন কোড আগেই আছে'});
    if(pg?.code==='23514')
      return reply.code(409).send({code:'G11_COUPON_RULE_DENIED',message:'কুপন নিয়ম যাচাই করা যায়নি'});
    throw error;
  }
}
export function registerG11CouponRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/g11/coupons/status',async(request,reply)=>
    handle(async()=>{
      const {shopId}=params.parse(request.params);
      await member(request,shopId,false);
      return {ledgerPresent:g11CouponLedgerPresent(),managementEnabled:manageEnabled(),
        postingEnabled:g11CouponPostingEnabled(),
        eligibilitySchemaPresent:process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT==='true'};
    },reply)
  );
  app.get('/api/shops/:shopId/g11/coupons',async(request,reply)=>
    handle(async()=>{
      const {shopId}=params.parse(request.params);
      await member(request,shopId,true);
      if(!manageEnabled())return {available:false,offers:[]};
      const offers=await scopedG11CouponCheckoutTx(shopId,async tx=>{
        const rows=await tx.query(`SELECT o.id,o.code,o.active,o.ever_activated,
          o.discount_mode AS "discountMode",o.discount_value::text AS "discountValue",
          o.minimum_subtotal_minor::text AS "minimumSubtotalMinor",
          o.maximum_discount_minor::text AS "maximumCouponDiscountMinor",
          o.starts_at AS "startsAt",o.ends_at AS "endsAt",
          o.campaign_use_limit::text AS "campaignUseLimit",
          o.customer_use_limit::text AS "customerUseLimit",
          (SELECT count(*)::int FROM g11_coupon_redemptions r
            WHERE r.shop_id=o.shop_id AND r.offer_id=o.id) AS "claims"
          FROM g11_coupon_offers o WHERE o.shop_id=$1
          ORDER BY o.recorded_at DESC,o.id DESC LIMIT 100`,[shopId]);
        return rows.rows;
      });
      return {available:true,offers};
    },reply)
  );
  app.post('/api/shops/:shopId/g11/coupons',
    {config:{rateLimit:{max:12,timeWindow:'1 hour'}}},
    async(request,reply)=>handle(async()=>{
      const {shopId}=params.parse(request.params);
      csrf(request);
      const m=await member(request,shopId,true);
      requireManage();
      const data=draft.parse(request.body);
      const offer=await scopedG11CouponCheckoutTx(shopId,async tx=>{
        const o=await issueG11CouponOfferTx(tx,actor(m),data);
        await tx.query(`INSERT INTO audit_events
          (shop_id,user_id,action,target_id,detail)
          VALUES($1,$2,'G11_COUPON_DRAFT_CREATED',$3,$4::jsonb)`,
          [shopId,m.id,o.id,JSON.stringify({code:o.code,active:false})]);
        return o;
      });
      return reply.code(201).send({offer});
    },reply)
  );
  // Draft eligibility is stored separately from the immutable 065 offer.
  // The owner must configure all targets BEFORE the first activation.
  app.get('/api/shops/:shopId/g11/coupons/:offerId/scope',async(request,reply)=>
    handle(async()=>{
      const {shopId,offerId}=offerParams.parse(request.params);
      await member(request,shopId,true);requireManage();
      if(process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT!=='true')
        throw new HttpError(409,'G11_SCOPE_NOT_ACTIVATED','কুপন স্কোপ মাইগ্রেশন সক্রিয় নয়');
      return {scope:await scopedG11CouponCheckoutTx(shopId,tx=>
        readG11CouponScopeTx(tx,shopId,offerId))};
    },reply)
  );
  app.put('/api/shops/:shopId/g11/coupons/:offerId/scope',async(request,reply)=>
    handle(async()=>{
      const {shopId,offerId}=offerParams.parse(request.params);
      csrf(request);
      const m=await member(request,shopId,true);requireManage();
      const body=scopeDraft.parse(request.body);
      const scope=await scopedG11CouponCheckoutTx(shopId,async tx=>{
        await assertG11CouponActorTx(tx,actor(m),true);
        const saved=await configureG11CouponScopeTx(tx,shopId,offerId,body);
        await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
          VALUES($1,$2,'G11_COUPON_SCOPE_CONFIGURED',$3,$4::jsonb)`,
          [shopId,m.id,offerId,JSON.stringify({mode:saved.mode,
            productCount:saved.productIds.length,categoryCount:saved.categoryIds.length,
            seasonCode:saved.seasonCode})]);
        return saved;
      });
      return {scope};
    },reply)
  );
  for(const action of ['activate','close'] as const){
    app.post('/api/shops/:shopId/g11/coupons/:offerId/'+action,
      {config:{rateLimit:{max:12,timeWindow:'1 hour'}}},
      async(request,reply)=>handle(async()=>{
        const {shopId,offerId}=offerParams.parse(request.params);
        csrf(request);
        const m=await member(request,shopId,true);
        requireManage();
        const offer=await scopedG11CouponCheckoutTx(shopId,async tx=>{
          const out=action==='activate'
            ?await activateG11CouponOfferTx(tx,actor(m),offerId)
            :await closeG11CouponOfferTx(tx,actor(m),offerId);
          await tx.query(`INSERT INTO audit_events
            (shop_id,user_id,action,target_id,detail)
            VALUES($1,$2,$3,$4,$5::jsonb)`,
            [shopId,m.id,action==='activate'?'G11_COUPON_ACTIVATED':'G11_COUPON_CLOSED',
              offerId,JSON.stringify({code:action==='activate'?out?.code:null})]);
          return action==='activate'?out:null;
        });
        return {ok:true,offer};
      },reply)
    );
  }
  app.post('/api/shops/:shopId/g11/coupons/quote',
    {config:{rateLimit:{max:30,timeWindow:'1 minute'}}},
    async(request,reply)=>handle(async()=>{
      const {shopId}=params.parse(request.params);
      csrf(request);
      const m=await member(request,shopId,false);
      requireQuote();
      const data=preview.parse(request.body);
      // Price is recomputed on the server; never accept client-submitted
      // subtotal/discount/usage counts as financial authority.
      const computed=calculateLines(data.lines);
      if(computed.totalMinor<=0)throw new HttpError(422,
        'G11_COUPON_CART_EMPTY','বিলে পণ্য যোগ করুন');
      const result=await scopedG11CouponCheckoutTx(shopId,tx=>
        quoteG11CouponInCheckoutTx(tx,actor(m),{
          customerId:data.customerId,code:data.couponCode,
          authoritativeSubtotalMinor:String(computed.totalMinor),
          authoritativeEligibleSubtotalMinor:String(computed.totalMinor),
          authoritativeLines:computed.lines.map((line,i)=>({
            productId:data.lines[i].productId??null,lineTotalMinor:String(line.lineTotalMinor)
          })),
          existingManualDiscountMinor:'0'
        }));
      reply.header('cache-control','private, no-store');
      return {code:result.offer.code,eligible:result.quote.eligible,
        reason:result.quote.reason,discountMinor:result.quote.discountMinor,
        subtotalMinor:computed.totalMinor,notFinal:true};
    },reply)
  );
}
