import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLoyaltyPricingPrecedence,pointsEarned,pointsDiscount,tierDiscountedUnitPrice,
  allocateRedeemedPoints,LoyaltyPolicyError,type LoyaltyLot
} from '../shared/g11-loyalty-contract.js';

const rejected=(fn:()=>unknown,code:string)=>assert.throws(fn,error=>
  error instanceof LoyaltyPolicyError&&error.code===code);
const first='00000000-0000-4000-8000-000000000001';
const second='00000000-0000-4000-8000-000000000002';
const now=new Date('2026-11-13T10:00:00.000Z');
const lots:LoyaltyLot[]=[
  {id:second,remaining:'70',expiresAt:'2027-05-13T00:00:00.000Z'},
  {id:first,remaining:'50',expiresAt:'2027-01-01T00:00:00.000Z'}
];
test('loyalty: Silver/Gold/VIP share safe exclusive tier mode',()=>{
  for(const mode of ['TIER','WHOLESALE'] as const)
    assert.doesNotThrow(()=>assertLoyaltyPricingPrecedence({pricingMode:mode}));
});
test('loyalty: coupon and manual are exclusive in standard checkout',()=>{
  rejected(()=>assertLoyaltyPricingPrecedence({
    pricingMode:'STANDARD',couponCode:'SALE2026',manualDiscount:true
  }),'LOYALTY_EXCLUSIVE_DISCOUNT');
});
test('loyalty: coupon never stacks with tier wholesale or points',()=>{
  for(const mode of ['TIER','WHOLESALE','POINTS'] as const){
    rejected(()=>assertLoyaltyPricingPrecedence({
      pricingMode:mode,couponCode:'SAVE2026',pointsToRedeem:mode==='POINTS'?'1':'0'
    }),'LOYALTY_EXCLUSIVE_DISCOUNT');
  }
});
test('loyalty: manual bargaining never stacks with tier or wholesale',()=>{
  for(const mode of ['TIER','WHOLESALE'] as const)
    rejected(()=>assertLoyaltyPricingPrecedence({pricingMode:mode,manualDiscount:true}),
      'LOYALTY_EXCLUSIVE_DISCOUNT');
});
test('loyalty: points require exclusive POINTS mode',()=>{
  rejected(()=>assertLoyaltyPricingPrecedence({pricingMode:'STANDARD',pointsToRedeem:'5'}),
    'LOYALTY_POINTS_MODE_REQUIRED');
  rejected(()=>assertLoyaltyPricingPrecedence({pricingMode:'POINTS'}),
    'LOYALTY_EXCLUSIVE_DISCOUNT');
});
test('loyalty: fixed poisha rate cannot round through float',()=>{
  assert.equal(pointsEarned('9007199254740991','100',10000),'90071992547409');
  assert.equal(pointsDiscount('123','45','10000'),'5535');
});
test('loyalty: tier multiplier and integer floor rounding',()=>{
  assert.equal(pointsEarned('9999','10000',10000),'0');
  assert.equal(pointsEarned('9999','10000',15000),'1');
  assert.equal(pointsEarned('25000','10000',20000),'5');
  assert.equal(pointsEarned('25000','10000',0),'0');
});
test('loyalty: cannot convert points into fictional positive cash',()=>{
  rejected(()=>pointsDiscount('11','100','1000'),'LOYALTY_DISCOUNT_EXCEEDS_SUBTOTAL');
});
test('loyalty: negative, decimal, exponential and unsafe numeric input denied',()=>{
  for(const text of ['-1','1.1','1e5','+3','03','9007199254740992']){
    rejected(()=>pointsDiscount(text,'1','100'),text==='9007199254740992'?
      'LOYALTY_POINTS_INVALID':'LOYALTY_POINTS_INVALID');
  }
});
test('loyalty: tier price fallback has exact integer-poisha rounding',()=>{
  assert.equal(tierDiscountedUnitPrice('101',2500),'76');
  assert.equal(tierDiscountedUnitPrice('10000',3000),'7000');
  assert.equal(tierDiscountedUnitPrice('123',0),'123');
  rejected(()=>tierDiscountedUnitPrice('100',3001),'LOYALTY_TIER_DISCOUNT_INVALID');
});
test('loyalty: earliest-expiry lot allocation (FIFO by expiry)',()=>{
  assert.deepEqual(allocateRedeemedPoints(lots,'80',now),[
    {sourceEventId:first,points:'50'},{sourceEventId:second,points:'30'}
  ]);
});
test('loyalty: exact allocation never overdraws a lot',()=>{
  assert.equal(allocateRedeemedPoints(lots,'120',now).reduce((n,x)=>n+BigInt(x.points),0n),120n);
  rejected(()=>allocateRedeemedPoints(lots,'121',now),'LOYALTY_INSUFFICIENT_POINTS');
});
test('loyalty: expired lots cannot be redeemed',()=>{
  const expired=[...lots,{id:'00000000-0000-4000-8000-000000000003',
    remaining:'999',expiresAt:'2026-11-12T00:00:00.000Z'}];
  rejected(()=>allocateRedeemedPoints(expired,'121',now),'LOYALTY_INSUFFICIENT_POINTS');
});
test('loyalty: expiry boundary is exclusive',()=>{
  const boundary=[{id:first,remaining:'10',expiresAt:now.toISOString()}];
  rejected(()=>allocateRedeemedPoints(boundary,'1',now),'LOYALTY_INSUFFICIENT_POINTS');
});
test('loyalty: allocation rejects non-positive and oversized point amounts',()=>{
  rejected(()=>allocateRedeemedPoints(lots,'0',now),'LOYALTY_POINTS_INVALID');
  rejected(()=>allocateRedeemedPoints(lots,'9999999999999999999',now),'LOYALTY_POINTS_INVALID');
});
test('loyalty: no bonus when earn unit or multiplier are invalid',()=>{
  rejected(()=>pointsEarned('1000','0',10000),'LOYALTY_EARN_POLICY_INVALID');
  rejected(()=>pointsEarned('1000','100',-1),'LOYALTY_EARN_POLICY_INVALID');
  rejected(()=>pointsEarned('1000','100',30001),'LOYALTY_EARN_POLICY_INVALID');
});
