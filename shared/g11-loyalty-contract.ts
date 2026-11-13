/**
 * G11-10/11/12/15: optional shop-customer rewards.
 * NEVER confused with the platform/shop SaaS subscription.
 * Currency values are integer poisha; points are integer NON-CURRENCY units.
 * Ordinary POS checkout remains authoritative for invoice/stock/refunds.
 */
export type CustomerTier='SILVER'|'GOLD'|'VIP';
export type CustomerGroup='RETAIL'|'WHOLESALE';
export type LoyaltyPricingMode='STANDARD'|'TIER'|'WHOLESALE'|'POINTS';
export type LoyaltyPrecedenceInput=Readonly<{
  pricingMode:LoyaltyPricingMode;
  couponCode?:string|null;
  manualDiscount?:boolean;
  pointsToRedeem?:string|null;
}>;
export class LoyaltyPolicyError extends Error{
  constructor(public readonly code:string){super(code);this.name='LoyaltyPolicyError';}
}
const MAX=9_007_199_254_740_991n;
export function exactNonnegative(input:string|number|bigint,code='LOYALTY_INVALID_AMOUNT'):bigint{
  if(typeof input==='number'&&(!Number.isSafeInteger(input)||input<0))
    throw new LoyaltyPolicyError(code);
  const value=String(input);
  if(!/^(0|[1-9][0-9]*)$/.test(value))throw new LoyaltyPolicyError(code);
  const parsed=BigInt(value);
  if(parsed>MAX)throw new LoyaltyPolicyError(code);
  return parsed;
}
/** A sale may have exactly one exclusive pricing/discount program. */
export function assertLoyaltyPricingPrecedence(input:LoyaltyPrecedenceInput):void{
  const coupon=Boolean(input.couponCode);
  const manual=input.manualDiscount===true;
  const points=exactNonnegative(input.pointsToRedeem??'0','LOYALTY_POINTS_INVALID');
  if(input.pricingMode==='POINTS'){
    if(points===0n||coupon||manual)
      throw new LoyaltyPolicyError('LOYALTY_EXCLUSIVE_DISCOUNT');
  }else if(input.pricingMode==='TIER'||input.pricingMode==='WHOLESALE'){
    if(points>0n||coupon||manual)
      throw new LoyaltyPolicyError('LOYALTY_EXCLUSIVE_DISCOUNT');
  }else if(input.pricingMode==='STANDARD'){
    if(points>0n)throw new LoyaltyPolicyError('LOYALTY_POINTS_MODE_REQUIRED');
    if(coupon&&manual)throw new LoyaltyPolicyError('LOYALTY_EXCLUSIVE_DISCOUNT');
  }else throw new LoyaltyPolicyError('LOYALTY_PRICING_MODE_INVALID');
}
export function pointsEarned(netPaidMinor:string|number|bigint,earnUnitMinor:string|number|bigint,
  multiplierBps:number):string{
  const paid=exactNonnegative(netPaidMinor),unit=exactNonnegative(earnUnitMinor);
  if(unit===0n||!Number.isInteger(multiplierBps)||multiplierBps<0||multiplierBps>30000)
    throw new LoyaltyPolicyError('LOYALTY_EARN_POLICY_INVALID');
  return (paid*BigInt(multiplierBps)/(unit*10000n)).toString();
}
/** Tier fallback only when no explicit owner-set product tier price exists. */
export function tierDiscountedUnitPrice(listMinor:string|number|bigint,bps:number):string{
  const price=exactNonnegative(listMinor);
  if(!Number.isInteger(bps)||bps<0||bps>3000)
    throw new LoyaltyPolicyError('LOYALTY_TIER_DISCOUNT_INVALID');
  return ((price*BigInt(10000-bps)+5000n)/10000n).toString();
}
export function pointsDiscount(points:string,minorPerPoint:string,subtotalMinor:string):string{
  const count=exactNonnegative(points,'LOYALTY_POINTS_INVALID');
  const minor=exactNonnegative(minorPerPoint),subtotal=exactNonnegative(subtotalMinor);
  if(count===0n||minor===0n)throw new LoyaltyPolicyError('LOYALTY_POINTS_INVALID');
  const discount=count*minor;
  if(discount>subtotal||discount>MAX)
    throw new LoyaltyPolicyError('LOYALTY_DISCOUNT_EXCEEDS_SUBTOTAL');
  return discount.toString();
}
export type LoyaltyLot=Readonly<{id:string;remaining:string;expiresAt:string}>;
export function allocateRedeemedPoints(lots:readonly LoyaltyLot[],points:string,now:Date):
  ReadonlyArray<{sourceEventId:string;points:string}>{
  const requested=exactNonnegative(points,'LOYALTY_POINTS_INVALID');
  if(requested===0n)throw new LoyaltyPolicyError('LOYALTY_POINTS_INVALID');
  const sorted=[...lots].sort((a,b)=>Date.parse(a.expiresAt)-Date.parse(b.expiresAt)||a.id.localeCompare(b.id));
  let remaining=requested;
  const result:Array<{sourceEventId:string;points:string}>=[];
  for(const lot of sorted){
    if(Date.parse(lot.expiresAt)<=now.getTime())continue;
    const available=exactNonnegative(lot.remaining);
    const take=available<remaining?available:remaining;
    if(take>0n)result.push({sourceEventId:lot.id,points:take.toString()});
    remaining-=take;
    if(remaining===0n)break;
  }
  if(remaining>0n)throw new LoyaltyPolicyError('LOYALTY_INSUFFICIENT_POINTS');
  return result;
}
