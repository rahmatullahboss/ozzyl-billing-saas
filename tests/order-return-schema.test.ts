import {test} from 'node:test';
import assert from 'node:assert/strict';
import {orderReturnInput} from '../src/order-delivery-schema.js';
test('tracked return requires explicit full-unhanded confirmation and exact integer manual refund',()=>{
  const body={confirmed:true,scope:'FULL_UNDELIVERED',reason:'Customer cancelled before delivery',
    expectedCreditMinor:9000,refundAmountMinor:9000,method:'CASH'};
  assert.equal(orderReturnInput.safeParse(body).success,true);
  // A bill can total more than one installment's 1e12 cap while remaining
  // safely representable in the original BIGINT refund/credit tables.
  assert.equal(orderReturnInput.safeParse({...body,expectedCreditMinor:2_000_000_000_000,refundAmountMinor:2_000_000_000_000}).success,true);
  for(const invalid of [
    {...body,confirmed:false},{...body,scope:'PARTIAL'},
    {...body,physicalReceived:true},{...body,restock:true},
    {...body,refundAmountMinor:0},{...body,refundAmountMinor:0.5},
    {...body,expectedCreditMinor:Number.MAX_SAFE_INTEGER+1},
    {...body,method:'GATEWAY'},{...body,items:[]}
  ])assert.equal(orderReturnInput.safeParse(invalid).success,false);
});

test('tracked original EMI return accepts only explicit owner-confirmed immutable plan revision terms',()=>{
  const planId='22222222-2222-4222-8222-222222222222';
  const original={confirmed:true,scope:'PARTIAL_ITEMS',
    reason:'Inspected exact serial returned',expectedCreditBeforeMinor:0,
    expectedCreditMinor:5000,refundAmountMinor:0,
    items:[{invoiceLineId:'33333333-3333-4333-8333-333333333333',
      quantity:'1',receivedQuantity:'1',inspected:true,restockable:false}]};
  const terms={frequency:'MONTHLY',firstDueOn:'2027-01-15',installmentCount:3,
    reason:'Owner approved remaining original EMI'};
  const signed={action:'RESCHEDULE',planId,expectedRevision:1,
    ownerConfirmed:true,expectedRemainingDueMinor:3000,terms};
  assert.equal(orderReturnInput.safeParse({...original,emiReconciliation:signed}).success,true);
  assert.equal(orderReturnInput.safeParse({...original,emiReconciliation:{
    action:'CANCEL',planId,expectedRevision:1,ownerConfirmed:true,expectedRemainingDueMinor:0,
    reason:'Owner signed full original cancellation'}}).success,true);
  for(const invalid of [
    {...signed,ownerConfirmed:false},{...signed,ownerConfirmed:undefined},
    {...signed,expectedRevision:0},{...signed,planId:'another tenant'},
    {...signed,expectedRemainingDueMinor:undefined},{...signed,expectedRemainingDueMinor:0},
    {...signed,expectedRemainingDueMinor:-1},{...signed,expectedRemainingDueMinor:1.5},
    {...signed,expectedRemainingDueMinor:Number.MAX_SAFE_INTEGER+1},
    {action:'CANCEL',planId,expectedRevision:1,ownerConfirmed:true,expectedRemainingDueMinor:1,
      reason:'Owner approved cancellation'},
    {...signed,terms:{...terms,frequency:'DAILY'}},
    {...signed,terms:{...terms,installmentCount:61}},
    {...signed,terms:{...terms,firstDueOn:'2027-02-31'}},
    {...signed,terms:{...terms,reason:'short'}},
    {...signed,extra:'forged'},
    {action:'CANCEL',planId,expectedRevision:1,ownerConfirmed:true,
      terms,reason:'Owner approved cancellation'},
    {action:'CANCEL',planId,expectedRevision:1,ownerConfirmed:true,reason:'x'}
  ])assert.equal(orderReturnInput.safeParse({...original,emiReconciliation:invalid}).success,false,
    JSON.stringify(invalid));
});
