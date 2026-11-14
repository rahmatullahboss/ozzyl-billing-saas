import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyG10FinancialEvents} from '../src/commerce/exchange-financial-classification.js';

test('G10 signed actual cash flow excludes noncash internal exchange pairing',()=>{
  const result=classifyG10FinancialEvents([
    {method:'MANUAL_MOBILE',amountMinor:'10000'},
    {method:'EXCHANGE_CREDIT',amountMinor:'5000'},
    {method:'MANUAL_MOBILE',amountMinor:'1000'}
  ],[{method:'EXCHANGE_CREDIT',amountMinor:'5000'}]);
  assert.equal(result.actualCollectedMinor,'11000');
  assert.equal(result.actualRefundRecordedMinor,'0');
  assert.equal(result.actualRecordedNetMinor,'11000');
  assert.equal(result.internalCreditAppliedMinor,'5000');
  assert.equal(result.internalCreditReleasedMinor,'5000');
  assert.deepEqual(result.collectionsByMethod,[{method:'MANUAL_MOBILE',totalMinor:'11000'}]);
});

test('G10 real recorded-only manual refund is distinct from internal allocation',()=>{
  const result=classifyG10FinancialEvents([
    {method:'CASH',amountMinor:'800'},
    {method:'EXCHANGE_CREDIT',amountMinor:'4000'}
  ],[
    {method:'EXCHANGE_CREDIT',amountMinor:'4000'},
    {method:'MANUAL_BANK',amountMinor:'1000'}
  ]);
  assert.equal(result.actualRecordedNetMinor,'-200');
  assert.equal(result.actualRefundRecordedMinor,'1000');
  assert.equal(result.internalCreditAppliedMinor,'4000');
  assert.equal(result.recordedOnly,true);
  assert.equal(result.includesProviderSettlementProof,false);
});

test('G10 classifier refuses unpaired internal credit, unknown method and overflow',()=>{
  assert.throws(()=>classifyG10FinancialEvents([
    {method:'EXCHANGE_CREDIT',amountMinor:'5000'}],[]),/RECONCILIATION_MISMATCH/);
  assert.throws(()=>classifyG10FinancialEvents([
    {method:'SYNTHETIC_CASH',amountMinor:'5000'}],[]),/UNKNOWN_PAYMENT_METHOD/);
  assert.throws(()=>classifyG10FinancialEvents([
    {method:'CASH',amountMinor:String(Number.MAX_SAFE_INTEGER)},
    {method:'CASH',amountMinor:'1'}],[]),/OVERFLOW/);
  assert.throws(()=>classifyG10FinancialEvents([
    {method:'CASH',amountMinor:'0.3'}],[]),/INVALID_AMOUNT/);
});

test('G10 exact zero-refund no-cash exchange remains nonphysical',()=>{
  const r=classifyG10FinancialEvents([
    {method:'EXCHANGE_CREDIT',amountMinor:'9099'}
  ],[{method:'EXCHANGE_CREDIT',amountMinor:'9099'}]);
  assert.equal(r.actualCollectedMinor,'0');
  assert.equal(r.actualRecordedNetMinor,'0');
  assert.equal(r.internalCreditAppliedMinor,'9099');
});
