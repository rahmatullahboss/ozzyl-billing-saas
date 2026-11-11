import {test} from 'node:test';
import assert from 'node:assert/strict';
import {quoteCouponDiscount,type CouponQuoteInput} from '../shared/g11-coupon-quote.js';

const base:CouponQuoteInput={
  subtotalMinor:'10001',eligibleSubtotalMinor:'10001',
  existingManualDiscountMinor:'0',minimumSubtotalMinor:'5000',
  mode:'PERCENT_BPS',discountValue:'1500',
  maximumCouponDiscountMinor:null,
  startsAt:'2026-11-01T00:00:00+06:00',
  endsAt:'2026-12-01T00:00:00+06:00',
  asOf:'2026-11-10T14:00:00+06:00',
  priorCampaignUses:'5',campaignUseLimit:'100',
  priorCustomerUses:'0',customerUseLimit:'1',
  stackingPolicy:'EXCLUSIVE'
};
function quote(input:Partial<CouponQuoteInput>={}){
  return quoteCouponDiscount({...base,...input});
}
test('G11 coupon: 15% exact poisha with half-up and no mutation side effect',()=>{
  const r=quote();
  assert.deepEqual(r,{
    quoteOnly:true,eligible:true,reason:'ELIGIBLE',discountMinor:'1500',
    subtotalAfterCouponMinor:'8501',exactMoney:true
  });
});
test('G11 coupon: 50% of one poisha uses half-up rather than floating point',()=>{
  assert.equal(quote({subtotalMinor:'1',eligibleSubtotalMinor:'1',
    minimumSubtotalMinor:'0',discountValue:'5000'}).discountMinor,'1');
});
test('G11 coupon: fixed coupon cannot exceed eligible items',()=>{
  const r=quote({mode:'FIXED_MINOR',discountValue:'50000',
    eligibleSubtotalMinor:'1500'});
  assert.equal(r.discountMinor,'1500');
  assert.equal(r.subtotalAfterCouponMinor,'8501');
});
test('G11 coupon: max discount cap applies in poisha',()=>{
  const r=quote({discountValue:'8000',maximumCouponDiscountMinor:'900'});
  assert.equal(r.discountMinor,'900');
});
test('G11 coupon: exact start inclusive, expiry exclusive and timezone explicit',()=>{
  assert.equal(quote({asOf:base.startsAt}).reason,'ELIGIBLE');
  assert.equal(quote({asOf:base.endsAt}).reason,'EXPIRED');
  assert.equal(quote({asOf:'2026-10-31T23:59:59+06:00'}).reason,'NOT_ACTIVE_YET');
  assert.throws(()=>quote({asOf:'2026-11-10T10:00:00'}),/timezone/);
});
test('G11 coupon: reject reversed or equal validity windows',()=>{
  assert.throws(()=>quote({startsAt:base.endsAt}),/window/);
  assert.throws(()=>quote({endsAt:base.startsAt}),/window/);
});
test('G11 coupon: below minimum cart price cannot redeem',()=>{
  const r=quote({subtotalMinor:'4999',eligibleSubtotalMinor:'4000'});
  assert.equal(r.eligible,false);assert.equal(r.reason,'BELOW_MINIMUM');
  assert.equal(r.discountMinor,'0');
});
test('G11 coupon: zero eligible price denies without reducing bill',()=>{
  const r=quote({eligibleSubtotalMinor:'0'});
  assert.equal(r.reason,'NO_ELIGIBLE_ITEMS');
  assert.equal(r.subtotalAfterCouponMinor,base.subtotalMinor);
});
test('G11 coupon: global use limit and per-customer use limit stop quote',()=>{
  assert.equal(quote({priorCampaignUses:'100'}).reason,'CAMPAIGN_USES_EXHAUSTED');
  assert.equal(quote({priorCampaignUses:'99'}).reason,'ELIGIBLE');
  assert.equal(quote({priorCustomerUses:'1'}).reason,'CUSTOMER_LIMIT_EXHAUSTED');
});
test('G11 coupon: bargaining discount cannot stack implicitly',()=>{
  const r=quote({existingManualDiscountMinor:'1'});
  assert.equal(r.reason,'MANUAL_DISCOUNT_NOT_STACKABLE');
  assert.equal(r.discountMinor,'0');
  assert.throws(()=>quote({stackingPolicy:'ALLOW' as 'EXCLUSIVE'}),/stacking/);
});
test('G11 coupon: one-shop rule cannot use forged negative or decimal amounts',()=>{
  for(const bad of ['-1','1.2','+1','01','1e6','1 000','']){
    assert.throws(()=>quote({subtotalMinor:bad}),RangeError,bad);
  }
});
test('G11 coupon: reject malformed use counters, over percent, zero and unsafe sum',()=>{
  assert.throws(()=>quote({priorCampaignUses:'-1'}),/nonnegative/);
  assert.throws(()=>quote({discountValue:'10001'}),/bound/);
  assert.throws(()=>quote({discountValue:'0'}),/positive/);
  assert.throws(()=>quote({maximumCouponDiscountMinor:'0'}),/positive/);
  assert.throws(()=>quote({subtotalMinor:'9007199254740992'}),/bound/);
});
test('G11 coupon: cannot claim more eligible amount or manual discount than total',()=>{
  assert.throws(()=>quote({eligibleSubtotalMinor:'10002'}),/subtotals/);
  assert.throws(()=>quote({existingManualDiscountMinor:'10002'}),/subtotals/);
});
test('G11 coupon: fixed redemption amount uses exact invoice subtotal',()=>{
  const r=quote({mode:'FIXED_MINOR',discountValue:'1250',eligibleSubtotalMinor:'4000'});
  assert.equal(r.discountMinor,'1250');
  assert.equal(r.subtotalAfterCouponMinor,'8751');
});
test('G11 coupon: all provider/DB responsibilities remain external to pure quote',()=>{
  const r=quote();
  assert.equal(r.quoteOnly,true);
  assert.equal('couponRedeemed' in r,false);
  assert.equal('messageSent' in r,false);
  assert.equal('invoicePosted' in r,false);
});
test('G11 coupon: 4,004 deterministic half-up/cap scenarios cannot produce negative totals',()=>{
  let cases=0;
  for(let subtotal=1;subtotal<=1001;subtotal++){
    for(const bps of [1,3333,5000,10000]){
      const r=quote({subtotalMinor:String(subtotal),
        eligibleSubtotalMinor:String(subtotal),
        minimumSubtotalMinor:'0',discountValue:String(bps)});
      const discounted=BigInt(r.discountMinor);
      const expected=(BigInt(subtotal)*BigInt(bps)+5000n)/10000n;
      // A half-up result of zero poisha must be safely ineligible; it
      // cannot be represented as a successful coupon redemption.
      assert.equal(r.eligible,expected>0n);
      if(expected===0n)assert.equal(r.reason,'NO_ELIGIBLE_ITEMS');
      assert.equal(discounted,expected);
      assert.ok(discounted>=0n&&discounted<=BigInt(subtotal));
      assert.equal(BigInt(r.subtotalAfterCouponMinor)+discounted,BigInt(subtotal));
      cases++;
    }
  }
  assert.equal(cases,4004);
});
