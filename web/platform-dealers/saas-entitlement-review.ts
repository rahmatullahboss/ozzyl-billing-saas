import type {EntitlementRow} from './saas-entitlement-admin-api.js';

/** Read-only review triage over rows actually loaded into the Finance browser.
 * NOT provider settlement confirmation, Shop entitlement revocation,
 * commission accrual, or payout authorization.
 */
export function getRefundReviewSnapshot(rows:readonly EntitlementRow[],onlyReview:boolean){
  const seen=new Set<string>();
  const unique:EntitlementRow[]=[];
  let reviewCount=0;
  let refunded=0n;
  let remaining=0n;
  for(const row of rows){
    if(seen.has(row.id))continue;
    seen.add(row.id);
    if(!/^[1-9]\d{0,14}$/.test(row.paid_price_minor)||
       !/^(0|[1-9]\d{0,14})$/.test(row.refunded_minor))
      throw new Error('Refund review amounts invalid');
    const paid=BigInt(row.paid_price_minor),returned=BigInt(row.refunded_minor);
    if(returned>paid||
       row.review_status!==(returned>0n?'REFUND_REVIEW_REQUIRED':'UNREFUNDED'))
      throw new Error('Refund review status inconsistent with immutable source');
    if(returned>0n){
      reviewCount++;
      refunded+=returned;
      remaining+=paid-returned;
    }
    unique.push(row);
  }
  return {
    rows:onlyReview?unique.filter(r=>r.review_status==='REFUND_REVIEW_REQUIRED'):unique,
    loadedCount:unique.length,
    reviewCount,
    refundedMinor:refunded.toString(),
    remainingMinor:remaining.toString()
  };
}
