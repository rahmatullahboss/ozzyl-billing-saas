/**
 * G11-M1 optional coupon *quote*, not a redemption or server-issued discount.
 *
 * Tenant scope, OWNER-issued rule, product/category eligibility, verified
 * customer and atomic uses are enforced by a future PostgreSQL repository.
 * This module does NOT write invoices, decrement coupon use, send campaigns,
 * read customers or invoke external providers.
 *
 * Ordinary POS billing MUST remain independent when G11 is OFF/unavailable.
 */
const MONEY_MAX=9_007_199_254_740_991n;
const COUNT_MAX=1_000_000_000n;
const BPS=10_000n;
const POSITIVE_INT=/^(?:0|[1-9][0-9]*)$/;
const DATETIME=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export type CouponDiscountMode='FIXED_MINOR'|'PERCENT_BPS';
export type CouponEligibilityReason=
  'ELIGIBLE'|'NOT_ACTIVE_YET'|'EXPIRED'|'BELOW_MINIMUM'|
  'NO_ELIGIBLE_ITEMS'|'CAMPAIGN_USES_EXHAUSTED'|'CUSTOMER_LIMIT_EXHAUSTED'|
  'MANUAL_DISCOUNT_NOT_STACKABLE';

export interface CouponQuoteInput {
  /** Original checkout subtotal, before tax, manual discount or coupon. */
  subtotalMinor:string;
  /** The portion proven eligible for this rule (before discount). */
  eligibleSubtotalMinor:string;
  /** Existing manual bargaining discount. V1 is deliberately exclusive. */
  existingManualDiscountMinor:string;
  minimumSubtotalMinor:string;
  mode:CouponDiscountMode;
  /** Fixed amount in poisha, or percent in basis points (10000=100%). */
  discountValue:string;
  /** Nullable: no extra cap; otherwise positive integer poisha. */
  maximumCouponDiscountMinor:string|null;
  /** Inclusive start, exclusive end; timezone must be explicit. */
  startsAt:string;
  endsAt:string;
  asOf:string;
  /** Transactionally confirmed usage snapshot, NOT a trusted client claim. */
  priorCampaignUses:string;
  campaignUseLimit:string;
  priorCustomerUses:string;
  customerUseLimit:string;
  /** In this first slice only EXCLUSIVE is valid; NO silent stack. */
  stackingPolicy:'EXCLUSIVE';
}

export interface CouponQuoteResult {
  quoteOnly:true;
  eligible:boolean;
  reason:CouponEligibilityReason;
  discountMinor:string;
  /** Subtotal after coupon ONLY; no tax, payment or stock effect. */
  subtotalAfterCouponMinor:string;
  exactMoney:true;
}

function exact(raw:string,label:string,max:bigint):bigint{
  if(typeof raw!=='string'||!POSITIVE_INT.test(raw))
    throw new RangeError(label+' must be a nonnegative integer string');
  const value=BigInt(raw);
  if(value>max)throw new RangeError(label+' exceeds supported safe bound');
  return value;
}
function instant(value:string,label:string):number{
  if(typeof value!=='string'||!DATETIME.test(value))
    throw new RangeError(label+' must contain an explicit ISO 8601 timezone');
  const millis=Date.parse(value);
  if(!Number.isFinite(millis))throw new RangeError(label+' is invalid');
  return millis;
}
function min(a:bigint,b:bigint):bigint{return a<b?a:b;}

/** Pure server-side preview; NEVER claim code redeemed from this result. */
export function quoteCouponDiscount(input:CouponQuoteInput):CouponQuoteResult{
  if(!input||typeof input!=='object')throw new RangeError('invalid coupon quote');
  if(input.stackingPolicy!=='EXCLUSIVE')
    throw new RangeError('unsupported coupon stacking policy');
  if(input.mode!=='FIXED_MINOR'&&input.mode!=='PERCENT_BPS')
    throw new RangeError('unsupported coupon mode');

  const total=exact(input.subtotalMinor,'subtotalMinor',MONEY_MAX);
  const eligible=exact(input.eligibleSubtotalMinor,'eligibleSubtotalMinor',MONEY_MAX);
  const manual=exact(input.existingManualDiscountMinor,'existingManualDiscountMinor',MONEY_MAX);
  const minimum=exact(input.minimumSubtotalMinor,'minimumSubtotalMinor',MONEY_MAX);
  const discountValue=exact(input.discountValue,'discountValue',
    input.mode==='PERCENT_BPS'?BPS:MONEY_MAX);
  const cap=input.maximumCouponDiscountMinor===null?null:
    exact(input.maximumCouponDiscountMinor,'maximumCouponDiscountMinor',MONEY_MAX);
  const campaignUses=exact(input.priorCampaignUses,'priorCampaignUses',COUNT_MAX);
  const campaignLimit=exact(input.campaignUseLimit,'campaignUseLimit',COUNT_MAX);
  const customerUses=exact(input.priorCustomerUses,'priorCustomerUses',COUNT_MAX);
  const customerLimit=exact(input.customerUseLimit,'customerUseLimit',COUNT_MAX);
  const from=instant(input.startsAt,'startsAt');
  const until=instant(input.endsAt,'endsAt');
  const now=instant(input.asOf,'asOf');

  if(until<=from)throw new RangeError('invalid offer validity window');
  if(eligible>total||manual>total)throw new RangeError('invalid checkout subtotals');
  if(discountValue===0n||cap===0n)
    throw new RangeError('coupon discount must be positive');

  const decline=(reason:CouponEligibilityReason):CouponQuoteResult=>({
    quoteOnly:true,eligible:false,reason,discountMinor:'0',
    subtotalAfterCouponMinor:total.toString(),exactMoney:true
  });

  if(now<from)return decline('NOT_ACTIVE_YET');
  if(now>=until)return decline('EXPIRED');
  if(total<minimum)return decline('BELOW_MINIMUM');
  if(eligible===0n)return decline('NO_ELIGIBLE_ITEMS');
  if(campaignUses>=campaignLimit)return decline('CAMPAIGN_USES_EXHAUSTED');
  if(customerUses>=customerLimit)return decline('CUSTOMER_LIMIT_EXHAUSTED');
  if(manual!==0n)return decline('MANUAL_DISCOUNT_NOT_STACKABLE');

  // Half-up to the nearest poisha. No JavaScript floating-point money.
  const raw=input.mode==='FIXED_MINOR'?discountValue:
    (eligible*discountValue+BPS/2n)/BPS;
  const amount=min(min(raw,eligible),cap===null?eligible:cap);
  if(amount===0n)return decline('NO_ELIGIBLE_ITEMS');
  return {
    quoteOnly:true,eligible:true,reason:'ELIGIBLE',
    discountMinor:amount.toString(),
    subtotalAfterCouponMinor:(total-amount).toString(),exactMoney:true
  };
}
