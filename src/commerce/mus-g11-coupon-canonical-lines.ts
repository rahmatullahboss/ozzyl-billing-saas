/**
 * MUS/G11 authoritative coupon targeting at the SAME canonical checkout boundary.
 *
 * Only feed rows already resolved by the server-side bundle expander and
 * selling-unit price resolver. Original browser draft rows, including bundle
 * placeholders, are never eligible product evidence.
 */
export type CanonicalCouponPriceLine = Readonly<{lineTotalMinor:number}>;
export type CanonicalCouponProductLine = Readonly<{productId?:string|null}>;
export type CanonicalCouponEligibleLine = Readonly<{
  productId:string|null;lineTotalMinor:string
}>;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const MAX_MINOR=9_007_199_254_740_991n;

export class CouponCanonicalMoneyError extends Error {
  constructor(public readonly code:string){
    super(code);
    this.name='CouponCanonicalMoneyError';
  }
}

/** Fail closed if expansion/pricing and canonical invoice totals ever diverge. */
export function couponLinesFromCanonicalCheckout(
  effectiveLines:readonly CanonicalCouponProductLine[],
  pricedLines:readonly CanonicalCouponPriceLine[],
  authoritativeSubtotalMinor:number
):CanonicalCouponEligibleLine[]{
  if(!Number.isSafeInteger(authoritativeSubtotalMinor)||
     authoritativeSubtotalMinor<0||effectiveLines.length<1||
     effectiveLines.length!==pricedLines.length||
     effectiveLines.length>50)
    throw new CouponCanonicalMoneyError('G11_CANONICAL_COUPON_LINES_INVALID');
  let total=0n;
  const lines=effectiveLines.map((source,index)=>{
    const amount=pricedLines[index]?.lineTotalMinor;
    const productId=source?.productId??null;
    if(!Number.isSafeInteger(amount)||amount<0||
       (productId!==null&&!UUID.test(productId)))
      throw new CouponCanonicalMoneyError('G11_CANONICAL_COUPON_LINE_INVALID');
    total+=BigInt(amount);
    if(total>MAX_MINOR)
      throw new CouponCanonicalMoneyError('G11_CANONICAL_COUPON_MONEY_OVERFLOW');
    return {productId,lineTotalMinor:String(amount)};
  });
  if(total!==BigInt(authoritativeSubtotalMinor))
    throw new CouponCanonicalMoneyError('G11_CANONICAL_COUPON_TOTAL_MISMATCH');
  return lines;
}
