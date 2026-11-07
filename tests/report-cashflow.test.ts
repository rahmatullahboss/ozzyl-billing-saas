import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordedFlowFromSnapshot} from '../src/report-cashflow.js';

test('F4: original collection and recorded-day refund stay separate, negative net exact',()=>{
  const result=recordedFlowFromSnapshot(50000,100000,
    [{method:'CASH',totalMinor:20000},{method:'MANUAL_MOBILE',totalMinor:30000}],
    [{method:'MANUAL_BANK',totalMinor:100000}]);
  assert.deepEqual(result,{
    recordedOnly:true,collectedMinor:50000,refundedMinor:100000,netMinor:-50000,
    collectionsByMethod:[{method:'CASH',totalMinor:20000},{method:'MANUAL_MOBILE',totalMinor:30000}],
    refundsByMethod:[{method:'MANUAL_BANK',totalMinor:100000}]
  });
});
test('F4: zero, refunded-only and collection-only periods',()=>{
  assert.equal(recordedFlowFromSnapshot(0,0,[],[]).netMinor,0);
  assert.equal(recordedFlowFromSnapshot(0,50000,[],[{method:'CASH',totalMinor:50000}]).netMinor,-50000);
  assert.equal(recordedFlowFromSnapshot(20000,0,[{method:'CASH',totalMinor:20000}],[]).netMinor,20000);
});
test('F4: mismatch or out-of-safe-range aggregate fails closed',()=>{
  assert.throws(()=>recordedFlowFromSnapshot(100,0,[{method:'CASH',totalMinor:99}],[]),/REPORT_CASHFLOW_MISMATCH/);
  assert.throws(()=>recordedFlowFromSnapshot(0,100,[],[{method:'CASH',totalMinor:99}]),/REPORT_CASHFLOW_MISMATCH/);
  assert.throws(()=>recordedFlowFromSnapshot(-1,0,[],[]),/REPORT_AMOUNT_INVALID/);
  assert.throws(()=>recordedFlowFromSnapshot(1.5,0,[],[]),/REPORT_AMOUNT_INVALID/);
  assert.throws(()=>recordedFlowFromSnapshot(Number.MAX_SAFE_INTEGER+1,0,[],[]),/REPORT_AMOUNT_INVALID/);
  assert.throws(()=>recordedFlowFromSnapshot(Number.MAX_SAFE_INTEGER,0,[
    {method:'CASH',totalMinor:Number.MAX_SAFE_INTEGER},
    {method:'MANUAL_BANK',totalMinor:1}
  ],[]),/REPORT_AMOUNT_OVERFLOW/);
  assert.throws(()=>recordedFlowFromSnapshot(0,0,[{method:'CASH',totalMinor:Number.MAX_SAFE_INTEGER}],[]),
    /REPORT_CASHFLOW_MISMATCH/);
});
