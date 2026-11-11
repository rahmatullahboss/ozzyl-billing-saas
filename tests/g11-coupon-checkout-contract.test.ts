import test from 'node:test';
import assert from 'node:assert/strict';
import {
  redeemCouponInsideCheckout, planCouponCompensation, CouponPostingError,
  type CouponActor, type CouponCheckoutCommand, type CouponPostingPort,
  type CouponPostingTransaction, type CouponRedemptionReceipt
} from '../src/g11-coupon-checkout-contract.js';

const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
const owner: CouponActor = {shopId:uuid(1),userId:uuid(2),role:'OWNER'};
const command: CouponCheckoutCommand = {shopId:uuid(1),customerId:uuid(3),
  code:'G11SAVE',idempotencyKey:'idem_checkout_001'};
const offer = {id:uuid(4),shopId:uuid(1),code:'G11SAVE',active:true,
  discountMode:'FIXED_MINOR' as const,discountValue:'1250',minimumSubtotalMinor:'100',
  maximumCouponDiscountMinor:null,startsAt:'2026-11-01T00:00:00+06:00',
  endsAt:'2026-12-01T00:00:00+06:00',campaignUseLimit:'1',
  customerUseLimit:'1',stackingPolicy:'EXCLUSIVE' as const};

// Test-only transactional emulator: staged writes are committed only after the
// work callback returns. It is NOT a production repository/PG18 QA substitute.
function createPort(){
  let completed: CouponRedemptionReceipt | null=null;
  let attempts=0, posts=0, lock:Promise<void> = Promise.resolve();
  let failInsert=false, foreign=false, forgedDiscount=false, revoked=false, disabled=false;
  let manualMinor='0', asOf='2026-11-11T19:00:00+06:00';
  const port: CouponPostingPort={
    async withExistingCheckoutTransaction(_shopId, work){
      const prev=lock; let release:()=>void=()=>{};
      lock=new Promise<void>(resolve=>{release=resolve;});
      await prev;
      try{
        let staged:CouponRedemptionReceipt|null=null;
        const tx:CouponPostingTransaction={
          async assertActiveCheckoutActor(actor){if(revoked||actor.shopId!==owner.shopId)
            throw new CouponPostingError('COUPON_ACTOR_REVOKED');},
          async lockCoupon(code){return code===offer.code?{...offer,active:!disabled,shopId:foreign?uuid(99):offer.shopId}:null;},
          async loadRedemptionByKey(key){return key===command.idempotencyKey?completed:null;},
          async authoritativeCheckoutPricing(_customer){return {
            subtotalMinor:'10000',eligibleSubtotalMinor:'10000',
            existingManualDiscountMinor:manualMinor,asOf
          };},
          async readLockedUsage(){return {campaignUses:completed?'1':'0',
            customerUses:completed?'1':'0'};},
          async postExistingInvoiceWithCoupon(discountMinor){attempts++;
            if(forgedDiscount)discountMinor='999';
            return {shopId:owner.shopId,invoiceId:uuid(5),
              customerId:command.customerId,couponDiscountMinor:discountMinor};},
          async appendImmutableRedemption(receipt){if(failInsert)throw Error('synthetic insert failure');
            staged=receipt;}
        };
        const result=await work(tx);
        if(staged){completed=staged;posts++;}
        return result;
      } finally {release();}
    }
  };
  return {port,stats:()=>({posts,attempts,completed}),
    setFailInsert:(v:boolean)=>{failInsert=v;},setForeign:(v:boolean)=>{foreign=v;},
    setForgedDiscount:(v:boolean)=>{forgedDiscount=v;},
    setDisabled:(v:boolean)=>{disabled=v;},
    setRevoked:(v:boolean)=>{revoked=v;},setManual:(v:string)=>{manualMinor=v;},
    setAsOf:(v:string)=>{asOf=v;}};
}

test('M1: exact-poisha quote posts with invoice, then appends matching receipt',async()=>{
  const x=createPort();const r=await redeemCouponInsideCheckout(x.port,owner,command);
  assert.deepEqual(r,{invoiceId:uuid(5),couponDiscountMinor:'1250',replayed:false});
  assert.equal(x.stats().completed?.discountMinor,'1250');
});
test('M1: same idempotency key replays without invoice or ledger duplication',async()=>{
  const x=createPort();await redeemCouponInsideCheckout(x.port,owner,command);
  const r=await redeemCouponInsideCheckout(x.port,owner,command);
  assert.equal(r.replayed,true);assert.deepEqual(x.stats().posts,1);assert.equal(x.stats().attempts,1);
});
test('M1: concurrent one-use same-key claims serialize; only one post',async()=>{
  const x=createPort();const [a,b]=await Promise.all([
    redeemCouponInsideCheckout(x.port,owner,command),
    redeemCouponInsideCheckout(x.port,owner,command)]);
  assert.equal([a,b].filter(r=>r.replayed).length,1);
  assert.equal(x.stats().posts,1);
});
test('M1: concurrent different keys lose one-use race without second invoice',async()=>{
  const x=createPort();const results=await Promise.allSettled([
    redeemCouponInsideCheckout(x.port,owner,command),
    redeemCouponInsideCheckout(x.port,owner,{...command,idempotencyKey:'idem_checkout_002'})]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(x.stats().posts,1);
});
test('M1: failed coupon append rolls back staged invoice write (fake transaction)',async()=>{
  const x=createPort();x.setFailInsert(true);
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,owner,command),/synthetic insert/);
  assert.equal(x.stats().posts,0);
});
test('M1: incorrect invoice discount proof aborts before ledger',async()=>{
  const x=createPort();x.setForgedDiscount(true);
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,owner,command),/INVOICE_INTEGRITY/);
  assert.equal(x.stats().posts,0);
});
test('M1: cashier cannot forge shop, customer, code or idempotency key',async()=>{
  const x=createPort();
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,{...owner,shopId:uuid(99)},command),/SCOPE_DENIED/);
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,owner,{...command,code:'sneaky'}),/CODE_INVALID/);
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,owner,{...command,idempotencyKey:'short'}),/IDEMPOTENCY_REQUIRED/);
  assert.equal(x.stats().posts,0);
});
test('M1: no usage if actor permission revoked, coupon belongs elsewhere, or expired',async()=>{
  const x=createPort();x.setRevoked(true);
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,owner,command),/ACTOR_REVOKED/);
  x.setRevoked(false);x.setForeign(true);
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,owner,command),/NOT_AVAILABLE/);
  x.setForeign(false);x.setAsOf('2026-12-01T00:00:00+06:00');
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,owner,command),/EXPIRED/);
  assert.equal(x.stats().posts,0);
});
test('M1: bargaining discount never silently stacks with coupon',async()=>{
  const x=createPort();x.setManual('1');
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,owner,command),/MANUAL_DISCOUNT_NOT_STACKABLE/);
  assert.equal(x.stats().posts,0);
});
test('M1: replay with altered customer or actor rejected rather than used as a fresh bill',async()=>{
  const x=createPort();await redeemCouponInsideCheckout(x.port,owner,command);
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,owner,{...command,customerId:uuid(30)}),/IDEMPOTENCY_CONFLICT/);
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,{...owner,userId:uuid(31)},command),/IDEMPOTENCY_CONFLICT/);
  assert.equal(x.stats().posts,1);
});
const baseReturn={shopId:uuid(1),originalInvoiceId:uuid(5),originalCouponDiscountMinor:'1250',
  reversalEventId:uuid(6),reversalType:'PARTIAL_RETURN' as const,
  couponCreditMinor:'500',priorCreditedMinor:'0',invoiceFullyReversed:false};
test('M1: partial return credit is bounded, never restores one-use claim',()=>{
  const r=planCouponCompensation(baseReturn);
  assert.equal(r.remainingDiscountMinor,'750');assert.equal(r.restoredUsage,false);
});
test('M1: final refund compensates exact remainder; usage restore only on full reversal',()=>{
  const r=planCouponCompensation({...baseReturn,priorCreditedMinor:'500',
    couponCreditMinor:'750',invoiceFullyReversed:true});
  assert.equal(r.restoredUsage,true);assert.equal(r.remainingDiscountMinor,'0');
});
test('M1: void/full refund require full original discount compensation',()=>{
  assert.throws(()=>planCouponCompensation({...baseReturn,reversalType:'VOID'}),/FULL_REVERSAL_INCOMPLETE/);
  assert.equal(planCouponCompensation({...baseReturn,reversalType:'VOID',
    couponCreditMinor:'1250',invoiceFullyReversed:true}).restoredUsage,true);
});
test('M1: duplicate/over-credit and forged reversal reference are refused',()=>{
  assert.throws(()=>planCouponCompensation({...baseReturn,
    priorCreditedMinor:'1000',couponCreditMinor:'300'}),/OVER_CREDIT/);
  assert.throws(()=>planCouponCompensation({...baseReturn,
    reversalEventId:'not-uuid'}),/EVIDENCE_INVALID/);
});
test('M1: reversal cannot use negative, floating, overflow or zero credit',()=>{
  for(const v of ['-1','1.1','9007199254740992','0'])
    assert.throws(()=>planCouponCompensation({...baseReturn,couponCreditMinor:v}),/COUPON_/);
});

test('M1: historical same-key replay survives offer deactivation, new claim is blocked',async()=>{
  const x=createPort();
  await redeemCouponInsideCheckout(x.port,owner,command);
  x.setDisabled(true);
  assert.equal((await redeemCouponInsideCheckout(x.port,owner,command)).replayed,true);
  await assert.rejects(()=>redeemCouponInsideCheckout(x.port,owner,{
    ...command,idempotencyKey:'idem_checkout_new_after_off'
  }),/COUPON_NOT_AVAILABLE/);
  assert.equal(x.stats().posts,1);
});
