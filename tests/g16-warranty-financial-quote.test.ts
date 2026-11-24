import test from 'node:test';
import assert from 'node:assert/strict';
import {quoteG16ExactWarrantyFinances} from '../src/commerce/exchange-g16-financial-quote.js';
const original='00000000-0000-4000-8000-000000000001';
const line='00000000-0000-4000-8000-000000000002';
const f={originalInvoiceId:original,originalLineId:line,
  originalTotalMinor:'1000',originalPaidMinor:'200',originalDiscountMinor:'0',
  lines:[{id:line,quantity:'1.000',deliveredQuantity:'1.000',totalMinor:'1000'}],
  priorReturnCreditMinor:'0',priorRefundMinor:'0',selectedPriorReturnedQuantity:'0.000',
  selectedPriorReturnedCreditMinor:'0',replacementPriceMinor:'1000',
  selectedOriginalUnitCode:'PCS',selectedOriginalBaseUnitsPerSellingUnit:'1'};
const quote=(x:Partial<typeof f>={})=>quoteG16ExactWarrantyFinances({...f,...x});
test('ACTIVE original EMI: exact return value releases unpaid principal, not a fictitious refund',()=>{
  const r=quote();
  assert.equal(r.returnedCreditMinor,'1000');
  assert.equal(r.originalPriorRemainingDueMinor,'800');
  assert.equal(r.originalDueReleasedMinor,'800');
  assert.equal(r.originalRemainingDueAfterMinor,'0');
  assert.equal(r.refundablePaidBackingMinor,'200');
  assert.equal(r.internalCreditPossibleMinor,'200');
  assert.equal(r.newCollectionOrAgreementMinor,'800');
  assert.equal(r.physicalRefundPossibleMinor,'0');
  assert.equal(r.originalPlanRevisionRequired,false);
  assert.equal(r.postingAllowed,false);
});
test('one of two delivered pieces retains original paid order and releases only remaining original due',()=>{
  const r=quote({originalTotalMinor:'20000',originalPaidMinor:'15000',
    lines:[{id:line,quantity:'2.000',deliveredQuantity:'2.000',totalMinor:'20000'}],
    replacementPriceMinor:'12000'});
  assert.equal(r.returnedCreditMinor,'10000');
  assert.equal(r.originalDueReleasedMinor,'5000');
  assert.equal(r.refundablePaidBackingMinor,'5000');
  assert.equal(r.originalRemainingDueAfterMinor,'0');
  assert.equal(r.newCollectionOrAgreementMinor,'7000');
});
test('zero paid-backed refund retains actual original receivable and requires original plan revision',()=>{
  const r=quote({originalTotalMinor:'20000',originalPaidMinor:'5000',
    lines:[{id:line,quantity:'2',deliveredQuantity:'2',totalMinor:'20000'}],
    replacementPriceMinor:'12000'});
  assert.equal(r.originalPriorRemainingDueMinor,'15000');
  assert.equal(r.originalDueReleasedMinor,'10000');
  assert.equal(r.originalRemainingDueAfterMinor,'5000');
  assert.equal(r.refundablePaidBackingMinor,'0');
  assert.equal(r.internalCreditPossibleMinor,'0');
  assert.equal(r.newCollectionOrAgreementMinor,'12000');
  assert.equal(r.originalPlanRevisionRequired,true);
});
test('fully paid discount and lower-priced replacement produce only actual cash entitlement',()=>{
  const second='00000000-0000-4000-8000-000000000003';
  const r=quote({originalTotalMinor:'1800',originalPaidMinor:'1800',
    originalDiscountMinor:'200',lines:[
      {id:line,quantity:'1',deliveredQuantity:'1',totalMinor:'1000'},
      {id:second,quantity:'1',deliveredQuantity:'1',totalMinor:'1000'}],
    replacementPriceMinor:'700'});
  assert.equal(r.returnedCreditMinor,'900');
  assert.equal(r.refundablePaidBackingMinor,'900');
  assert.equal(r.internalCreditPossibleMinor,'700');
  assert.equal(r.physicalRefundPossibleMinor,'200');
  assert.equal(r.originalRemainingDueAfterMinor,'0');
});
test('previous return and previous actual refund retain independent money and telescope exact quantities',()=>{
  const r=quote({originalTotalMinor:'10000',originalPaidMinor:'9000',
    lines:[{id:line,quantity:'5',deliveredQuantity:'5',totalMinor:'10000'}],
    priorReturnCreditMinor:'2000',priorRefundMinor:'1000',
    selectedPriorReturnedQuantity:'1.000',selectedPriorReturnedCreditMinor:'2000',
    replacementPriceMinor:'1000'});
  assert.equal(r.returnedCreditMinor,'2000');
  assert.equal(r.refundablePaidBackingMinor,'2000');
  assert.equal(r.originalDueReleasedMinor,'0');
  assert.equal(r.originalRemainingDueAfterMinor,'0');
  assert.equal(r.physicalRefundPossibleMinor,'1000');
  assert.equal(r.originalPriorReturnHistory,true);
});
test('forged/ambiguous original identities, discount, delivered quantity and payment are not quoted',()=>{
  const cases=[
    {originalTotalMinor:'9007199254740992'},
    {originalTotalMinor:'1001'},
    {originalPaidMinor:'1001'},
    {originalLineId:'foreign'},
    {lines:[{id:line,quantity:'2',deliveredQuantity:'1',totalMinor:'1000'}],
     selectedPriorReturnedQuantity:'1.000'},
    {lines:[{id:line,quantity:'1.5',deliveredQuantity:'1.5',totalMinor:'1000'}]},
    {lines:[{id:line,quantity:'1',deliveredQuantity:'1',totalMinor:'1000'},
       {id:line,quantity:'1',deliveredQuantity:'1',totalMinor:'0'}]},
    {priorReturnCreditMinor:'1001'},
    {priorRefundMinor:'201'},
    // A refund cannot exceed the already earned original return credit,
    // even when prior paid cash is sufficient to conceal the corruption.
    {priorReturnCreditMinor:'0',priorRefundMinor:'10'},
    {originalPaidMinor:'700',priorReturnCreditMinor:'600',priorRefundMinor:'0'},
    {replacementPriceMinor:'0'},
    {selectedOriginalUnitCode:'KG'},
    {selectedOriginalBaseUnitsPerSellingUnit:'2'},
    {selectedOriginalBaseUnitsPerSellingUnit:'12'},
    {selectedPriorReturnedQuantity:'0',selectedPriorReturnedCreditMinor:'1'}
  ];
  for(const x of cases)assert.throws(()=>quote(x as Partial<typeof f>),
    (e:any)=>String(e.code).startsWith('G16_EXCHANGE_FINANCE_'));
});
