import test from 'node:test';
import assert from 'node:assert/strict';
import {
  splitRecordedExchangeMethods,recordedFlowFromSnapshot
} from '../src/report-cashflow.js';
import {classifyG10FinancialEvents} from '../src/commerce/exchange-financial-classification.js';

test('G10 cashflow: original mobile + extra mobile collection, paired internal allocation is never physical',()=>{
  const received=splitRecordedExchangeMethods([
    {method:'MANUAL_MOBILE',totalMinor:11000},
    {method:'EXCHANGE_CREDIT',totalMinor:5000}
  ]);
  const refunded=splitRecordedExchangeMethods([
    {method:'EXCHANGE_CREDIT',totalMinor:5000}
  ]);
  assert.deepEqual(received.actual,[{method:'MANUAL_MOBILE',totalMinor:11000}]);
  assert.deepEqual(refunded.actual,[]);
  const flow=recordedFlowFromSnapshot(
    11000,0,received.actual,refunded.actual,
    received.internalMinor,refunded.internalMinor
  );
  assert.equal(flow.netMinor,11000);
  assert.equal(flow.internalCreditAppliedMinor,5000);
  assert.equal(flow.internalCreditReleasedMinor,5000);
  const checked=classifyG10FinancialEvents([
    {method:'MANUAL_MOBILE',amountMinor:'11000'},
    {method:'EXCHANGE_CREDIT',amountMinor:'5000'}
  ],[{method:'EXCHANGE_CREDIT',amountMinor:'5000'}]);
  assert.equal(checked.actualRecordedNetMinor,String(flow.netMinor));
  assert.equal(checked.internalCreditAppliedMinor,String(flow.internalCreditAppliedMinor));
});

test('G10 cashflow: legacy no-internal report has unchanged response shape',()=>{
  const flow=recordedFlowFromSnapshot(3000,5000,
    [{method:'CASH',totalMinor:3000}],
    [{method:'MANUAL_BANK',totalMinor:5000}]);
  assert.equal(flow.netMinor,-2000);
  assert.equal(Object.hasOwn(flow,'internalCreditAppliedMinor'),false);
  assert.equal(Object.hasOwn(flow,'internalCreditReleasedMinor'),false);
});

test('G10 cashflow: cannot pass EXCHANGE_CREDIT into physical net by mistake',()=>{
  assert.throws(()=>recordedFlowFromSnapshot(5000,0,
    [{method:'EXCHANGE_CREDIT',totalMinor:5000}],[]),
    /REPORT_NONCASH_LEAK_IN_CASHFLOW/);
  assert.throws(()=>splitRecordedExchangeMethods([
    {method:'SECRET_MONEY',totalMinor:1000}
  ]),/REPORT_UNKNOWN_FINANCIAL_METHOD/);
  assert.throws(()=>splitRecordedExchangeMethods([
    {method:'MANUAL_MOBILE',totalMinor:Number.MAX_SAFE_INTEGER},
    {method:'MANUAL_MOBILE',totalMinor:1}
  ]),/REPORT_AMOUNT_OVERFLOW|REPORT_AMOUNT_INVALID/);
  assert.throws(()=>recordedFlowFromSnapshot(0,0,[],[],-1,0),
    /REPORT_NONCASH_AMOUNT_INVALID/);
});
