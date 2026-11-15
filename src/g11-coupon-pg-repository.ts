/**
 * G11-M1 Coupon financial ledger adapter (candidate 065, NOT REGISTERED).
 *
 * These operations accept the caller's EXACT EXISTING checkout/return
 * PostgreSQL PoolClient. They never create a second transaction, bill,
 * customer, stock movement, payment, refund or invoice number.
 *
 * Safe activation requires an independent server-only LOGIN inheriting both
 * ozzyl_app and the NOLOGIN ozzyl_coupon_writer group. Generic app SQL has
 * zero INSERT grants on these tables. This code is not reachable from HTTP.
 */
import {createHash} from 'node:crypto';
import {G11CouponScopeError} from '../shared/g11-coupon-eligibility.js';
import {readG11CouponScopeTx,authoritativeG11EligibleSubtotalTx,
  type AuthoritativeCouponLine} from './g11-coupon-eligibility-repository.js';
import type {PoolClient} from 'pg';
import {
  quoteCouponDiscount,type CouponQuoteResult,type CouponDiscountMode
} from '../shared/g11-coupon-quote.js';
import {
  planCouponCompensation,type CouponActor,type CouponCheckoutCommand,
  type CouponCompensationPlan,CouponPostingError
} from './g11-coupon-checkout-contract.js';

type Tx=Pick<PoolClient,'query'>;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE=/^[A-Z0-9][A-Z0-9_-]{3,31}$/;
const KEY=/^[A-Za-z0-9_-]{16,100}$/;
const MINOR=/^(0|[1-9][0-9]*)$/;
const MAX=9_007_199_254_740_991n;
const value=(input:string)=>MINOR.test(input)&&BigInt(input)<=MAX;
export type G11CouponRule=Readonly<{
  code:string;discountMode:CouponDiscountMode;discountValue:string;
  minimumSubtotalMinor:string;maximumCouponDiscountMinor:string|null;
  startsAt:string;endsAt:string;campaignUseLimit:string;
  customerUseLimit:string;
}>;
export type G11CouponOffer=Readonly<{
  id:string;shopId:string;code:string;active:boolean;
  discountMode:CouponDiscountMode;discountValue:string;
  minimumSubtotalMinor:string;maximumCouponDiscountMinor:string|null;
  startsAt:string;endsAt:string;campaignUseLimit:string;
  customerUseLimit:string;
}>;
export type G11CouponQuote=Readonly<{
  offer:G11CouponOffer;quote:CouponQuoteResult;
}>;
const fail=(code:string):never=>{throw new CouponPostingError(code);};
function checkActor(actor:CouponActor){
  if(!UUID.test(actor.shopId)||!UUID.test(actor.userId)||
      !['OWNER','CASHIER'].includes(actor.role))
    fail('G11_COUPON_ACTOR_INVALID');
}
export async function assertG11CouponActorTx(tx:Tx,actor:CouponActor,ownerOnly=false){
  checkActor(actor);
  const r=await tx.query(`
    SELECT m.role,m.active,m.invite_revoked_at,s.subscription_mode,
      s.subscription_disabled_at,s.active_until
    FROM shops s JOIN memberships m ON m.shop_id=s.id
    WHERE s.id=$1 AND m.user_id=$2 FOR SHARE OF s,m`,
    [actor.shopId,actor.userId]);
  const x=r.rows[0];
  if(!x||!x.active||x.invite_revoked_at||
    x.role!==actor.role||(ownerOnly&&x.role!=='OWNER'))
    fail('G11_COUPON_ACTOR_REVOKED');
  if(x.subscription_disabled_at||
    (x.subscription_mode!=='ONGOING'&&new Date(x.active_until)<=new Date()))
    fail('G11_COUPON_SUBSCRIPTION_EXPIRED');
}
function checkRule(rule:G11CouponRule){
  if(!CODE.test(rule.code)||!value(rule.discountValue)||
    !value(rule.minimumSubtotalMinor)||
    (rule.maximumCouponDiscountMinor!==null&&!value(rule.maximumCouponDiscountMinor))||
    !MINOR.test(rule.campaignUseLimit)||!MINOR.test(rule.customerUseLimit)||
    BigInt(rule.campaignUseLimit)<1n||BigInt(rule.customerUseLimit)<1n||
    BigInt(rule.campaignUseLimit)>1_000_000_000n||
    BigInt(rule.customerUseLimit)>1_000_000_000n||
    (rule.discountMode!=='FIXED_MINOR'&&rule.discountMode!=='PERCENT_BPS')||
    (rule.discountMode==='PERCENT_BPS'&&BigInt(rule.discountValue)>10000n)||
    BigInt(rule.discountValue)<1n||
    (rule.maximumCouponDiscountMinor!==null&&BigInt(rule.maximumCouponDiscountMinor)<1n)||
    !Number.isFinite(Date.parse(rule.startsAt))||
    !Number.isFinite(Date.parse(rule.endsAt))||
    Date.parse(rule.startsAt)>=Date.parse(rule.endsAt))
    fail('G11_COUPON_RULE_INVALID');
}
/** Called only in an authenticated Owner command's existing PG transaction. */
export async function issueG11CouponOfferTx(
  tx:Tx,actor:CouponActor,rule:G11CouponRule,active=false
):Promise<G11CouponOffer>{
  await assertG11CouponActorTx(tx,actor,true);
  checkRule(rule);
  // The default is deliberately INACTIVE. Activation must be Owner-authorized
  // and transactionally audited, never implicit from a rule JSON import.
  if(active)fail('G11_COUPON_ACTIVATION_NOT_READY');
  const r=await tx.query(`INSERT INTO g11_coupon_offers
      (shop_id,code,created_by,active,discount_mode,discount_value,
       minimum_subtotal_minor,maximum_discount_minor,starts_at,ends_at,
       campaign_use_limit,customer_use_limit,stacking_policy)
     VALUES($1,$2,$3,FALSE,$4,$5,$6,$7,$8,$9,$10,$11,'EXCLUSIVE')
     RETURNING id,shop_id,code,active,discount_mode,discount_value::text,
       minimum_subtotal_minor::text,maximum_discount_minor::text,
       starts_at,ends_at,campaign_use_limit::text,customer_use_limit::text`,
    [actor.shopId,rule.code,actor.userId,rule.discountMode,rule.discountValue,
      rule.minimumSubtotalMinor,rule.maximumCouponDiscountMinor,
      rule.startsAt,rule.endsAt,rule.campaignUseLimit,rule.customerUseLimit]);
  const offer=r.rows[0];
  return mapOffer(offer);
}
/** Existing Owner transaction only: explicit one-time DRAFT -> ACTIVE.
 * SQL forbids reactivation after even a single successful closure.
 */
export async function activateG11CouponOfferTx(
  tx:Tx,actor:CouponActor,offerId:string
):Promise<G11CouponOffer>{
  await assertG11CouponActorTx(tx,actor,true);
  if(!UUID.test(offerId))fail('G11_COUPON_OFFER_INVALID');
  const row=await tx.query(`UPDATE g11_coupon_offers SET active=TRUE
    WHERE shop_id=$1 AND id=$2 AND active=FALSE AND ever_activated=FALSE
    RETURNING id,shop_id,code,active,discount_mode,discount_value::text,
      minimum_subtotal_minor::text,maximum_discount_minor::text,
      starts_at,ends_at,campaign_use_limit::text,customer_use_limit::text`,
    [actor.shopId,offerId]);
  if(row.rowCount!==1)fail('G11_COUPON_ACTIVATION_DENIED');
  return mapOffer(row.rows[0]);
}
export async function closeG11CouponOfferTx(
  tx:Tx,actor:CouponActor,offerId:string
):Promise<void>{
  await assertG11CouponActorTx(tx,actor,true);
  if(!UUID.test(offerId))fail('G11_COUPON_OFFER_INVALID');
  const r=await tx.query(`UPDATE g11_coupon_offers SET active=FALSE
    WHERE shop_id=$1 AND id=$2 AND active=TRUE AND ever_activated=TRUE
    RETURNING id`,[actor.shopId,offerId]);
  if(r.rowCount!==1)fail('G11_COUPON_CLOSE_NOT_AVAILABLE');
}
function mapOffer(x:Record<string,unknown>):G11CouponOffer{
  return {id:String(x.id),shopId:String(x.shop_id),code:String(x.code),
    active:x.active===true,discountMode:x.discount_mode as CouponDiscountMode,
    discountValue:String(x.discount_value),
    minimumSubtotalMinor:String(x.minimum_subtotal_minor),
    maximumCouponDiscountMinor:x.maximum_discount_minor===null?null:
      String(x.maximum_discount_minor),
    startsAt:new Date(String(x.starts_at)).toISOString(),
    endsAt:new Date(String(x.ends_at)).toISOString(),
    campaignUseLimit:String(x.campaign_use_limit),
    customerUseLimit:String(x.customer_use_limit)};
}
/** Lock order: existing shop/membership -> offer; before any new invoice. */
export async function quoteG11CouponInCheckoutTx(
  tx:Tx,actor:CouponActor,input:Readonly<{
    customerId:string;code:string;
    /** From canonical calculateLines, never client-supplied money. */
    authoritativeSubtotalMinor:string;
    authoritativeEligibleSubtotalMinor:string;
    existingManualDiscountMinor:string;
    /** A00 must supply these from canonical calculateLines + resolved product IDs. */
    authoritativeLines?:readonly AuthoritativeCouponLine[];
  }>
):Promise<G11CouponQuote>{
  await assertG11CouponActorTx(tx,actor);
  if(!UUID.test(input.customerId)||!CODE.test(input.code)||
    !value(input.authoritativeSubtotalMinor)||
    !value(input.authoritativeEligibleSubtotalMinor)||
    !value(input.existingManualDiscountMinor))
    fail('G11_COUPON_QUOTE_INPUT_INVALID');
  // Guard customer archival without exposing any new contact/PII in API.
  const customer=await tx.query(`SELECT active FROM customers
    WHERE shop_id=$1 AND id=$2 FOR SHARE`,[actor.shopId,input.customerId]);
  if(customer.rows[0]?.active!==true)fail('G11_COUPON_CUSTOMER_NOT_ACTIVE');
  const r=await tx.query(`SELECT id,shop_id,code,active,discount_mode,
     discount_value::text,minimum_subtotal_minor::text,
     maximum_discount_minor::text,starts_at,ends_at,
     campaign_use_limit::text,customer_use_limit::text
     FROM g11_coupon_offers WHERE shop_id=$1 AND code=$2 FOR UPDATE`,
    [actor.shopId,input.code]);
  if(!r.rows[0])fail('G11_COUPON_NOT_AVAILABLE');
  const offer=mapOffer(r.rows[0]);
  if(!offer.active)fail('G11_COUPON_NOT_AVAILABLE');
  const usage=await tx.query(`
    SELECT COUNT(*)::text AS campaign,
      COUNT(*) FILTER (WHERE r.customer_id=$3)::text AS customer
    FROM g11_coupon_redemptions r WHERE r.shop_id=$1 AND r.offer_id=$2
     AND (SELECT COALESCE(SUM(v.credited_minor),0) FROM g11_coupon_reversals v
          WHERE v.shop_id=r.shop_id AND v.redemption_id=r.id)<r.discount_minor`,
    [actor.shopId,offer.id,input.customerId]);
  const current=await tx.query('SELECT transaction_timestamp() AS at');
  const asOf=new Date(current.rows[0].at).toISOString();
  const scope=await readG11CouponScopeTx(tx,actor.shopId,offer.id);
  let authoritativeEligibleSubtotalMinor=input.authoritativeEligibleSubtotalMinor;
  if(scope.mode!=='ALL'||scope.seasonCode!==null){
    // Fail CLOSED until the existing checkout supplies its verified line evidence.
    // The old all-items coupons still use the unchanged 065 quote path.
    const lines=input.authoritativeLines;
    if(!lines)
      throw new CouponPostingError('G11_COUPON_SCOPED_LINES_REQUIRED');
    try{
      authoritativeEligibleSubtotalMinor=await authoritativeG11EligibleSubtotalTx(
        tx,actor.shopId,scope,lines,
        input.authoritativeSubtotalMinor,asOf);
    }catch(error){
      if(error instanceof G11CouponScopeError)fail(error.code);
      throw error;
    }
  }
  const quote=quoteCouponDiscount({
    subtotalMinor:input.authoritativeSubtotalMinor,
    eligibleSubtotalMinor:authoritativeEligibleSubtotalMinor,
    existingManualDiscountMinor:input.existingManualDiscountMinor,
    mode:offer.discountMode,discountValue:offer.discountValue,
    minimumSubtotalMinor:offer.minimumSubtotalMinor,
    maximumCouponDiscountMinor:offer.maximumCouponDiscountMinor,
    startsAt:offer.startsAt,endsAt:offer.endsAt,
    asOf,
    priorCampaignUses:String(usage.rows[0].campaign),
    priorCustomerUses:String(usage.rows[0].customer),
    campaignUseLimit:offer.campaignUseLimit,
    customerUseLimit:offer.customerUseLimit,
    stackingPolicy:'EXCLUSIVE'
  });
  return {offer,quote};
}
const fingerprint=(actor:CouponActor,command:CouponCheckoutCommand)=>
  createHash('sha256').update(JSON.stringify({
    shopId:command.shopId,customerId:command.customerId,
    code:command.code,idempotencyKey:command.idempotencyKey,actorId:actor.userId
  })).digest('hex');
/** The existing invoice/stock/payment/audit/idempotency writes must already
 * be staged in THIS tx; the SQL trigger rechecks the invoice discount snapshot.
 */
export async function recordG11CouponRedemptionTx(
  tx:Tx,actor:CouponActor,command:CouponCheckoutCommand,
  offerId:string,invoiceId:string,discountMinor:string
):Promise<string>{
  checkActor(actor);
  if(actor.shopId!==command.shopId||!UUID.test(command.customerId)||
    !UUID.test(invoiceId)||!UUID.test(offerId)||!CODE.test(command.code)||
    !KEY.test(command.idempotencyKey)||!value(discountMinor)||
    BigInt(discountMinor)<1n)
    fail('G11_COUPON_REDEMPTION_INVALID');
  const r=await tx.query(`
    INSERT INTO g11_coupon_redemptions(shop_id,offer_id,customer_id,
      invoice_id,actor_user_id,idem_key,request_fingerprint,discount_minor)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [actor.shopId,offerId,command.customerId,invoiceId,actor.userId,
      command.idempotencyKey,fingerprint(actor,command),discountMinor]);
  return String(r.rows[0].id);
}
export type G11CouponReversal=Readonly<{
  redemptionId:string;invoiceId:string;reversalEventId:string;
  kind:'VOID'|'FULL_RETURN'|'PARTIAL_RETURN';
}>;
/** Call AFTER the existing canonical refund/return/void event and status
 * update, BEFORE COMMIT, with the SAME tx. No second refund or cash movement.
 */
export async function recordG11CouponReversalTx(
  tx:Tx,actor:CouponActor,input:G11CouponReversal
):Promise<{recorded:boolean;creditMinor:string;plan:CouponCompensationPlan|null}>{
  await assertG11CouponActorTx(tx,actor,input.kind!=='FULL_RETURN');
  if(!UUID.test(input.redemptionId)||!UUID.test(input.invoiceId)||
    !UUID.test(input.reversalEventId))
    fail('G11_COUPON_REVERSAL_INVALID');
  const rr=await tx.query(`SELECT r.id,r.discount_minor::text,r.invoice_id,
     r.offer_id,i.total_minor::text,i.status
    FROM g11_coupon_redemptions r JOIN invoices i
      ON i.shop_id=r.shop_id AND i.id=r.invoice_id
    WHERE r.shop_id=$1 AND r.id=$2`,[actor.shopId,input.redemptionId]);
  const redemption=rr.rows[0];
  if(!redemption||redemption.invoice_id!==input.invoiceId)
    fail('G11_COUPON_REDEMPTION_NOT_FOUND');
  // The offer serializes all competing redemption/refund operations.
  await tx.query('SELECT id FROM g11_coupon_offers WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [actor.shopId,redemption.offer_id]);
  const prior=await tx.query(`SELECT COALESCE(SUM(credited_minor),0)::text AS value
    FROM g11_coupon_reversals WHERE shop_id=$1 AND redemption_id=$2`,
    [actor.shopId,input.redemptionId]);
  const used=BigInt(prior.rows[0].value),original=BigInt(redemption.discount_minor);
  if(used>=original)fail('G11_COUPON_ALREADY_REVERSED');
  let credit:bigint;
  if(input.kind==='PARTIAL_RETURN'){
    const e=await tx.query(`SELECT credit_minor::text,recorded_at,id
      FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2
        AND id=$3`,[actor.shopId,input.invoiceId,input.reversalEventId]);
    if(!e.rows[0])fail('G11_COUPON_PARTIAL_EVENT_NOT_FOUND');
    // Preserve PostgreSQL's microsecond timestamps entirely inside SQL.
    // Passing recorded_at through JavaScript Date truncates to milliseconds
    // and may incorrectly exclude the very event being compensated.
    const cumulative=await tx.query(`SELECT COALESCE(SUM(credit_minor),0)::text AS value
      FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2
        AND (recorded_at,id)<=(SELECT recorded_at,id
          FROM invoice_order_partial_returns
          WHERE shop_id=$1 AND invoice_id=$2 AND id=$3)`,
      [actor.shopId,input.invoiceId,input.reversalEventId]);
    const net=BigInt(redemption.total_minor);
    if(net<1n)fail('G11_COUPON_ZERO_NET_INVOICE');
    const cumulativeCredit=BigInt(cumulative.rows[0].value);
    if(cumulativeCredit>net)fail('G11_COUPON_RETURN_HISTORY_INVALID');
    const intended=original*cumulativeCredit/net;
    if(intended<used)fail('G11_COUPON_RETURN_OUT_OF_ORDER');
    credit=intended-used;
  }else{
    credit=original-used;
  }
  if(credit===0n)return {recorded:false,creditMinor:'0',plan:null};
  const plan=planCouponCompensation({
    shopId:actor.shopId,originalInvoiceId:input.invoiceId,
    originalCouponDiscountMinor:original.toString(),
    reversalEventId:input.reversalEventId,
    reversalType:input.kind,
    couponCreditMinor:credit.toString(),priorCreditedMinor:used.toString(),
    invoiceFullyReversed:['VOIDED','REFUNDED'].includes(redemption.status)
  });
  await tx.query(`INSERT INTO g11_coupon_reversals
    (shop_id,redemption_id,invoice_id,reversal_event_id,reversal_type,credited_minor)
    VALUES($1,$2,$3,$4,$5,$6)`,
    [actor.shopId,input.redemptionId,input.invoiceId,input.reversalEventId,
      input.kind,credit.toString()]);
  return {recorded:true,creditMinor:credit.toString(),plan};
}
