import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessFinanceReadOnlyCounts as check}
  from '../scripts/a00-live-finance-invariants-readonly.mjs';

const zero={
  migrationCount:61,cashShifts:0,cashOpenShifts:0,cashClosedShifts:0,
  cashDrawerEvents:0,cashRefundPayouts:0,cashSnapshotMismatches:0,
  cashPayoutEventMismatches:0,cashRefundEventMismatches:0,
  supplierReturns:0,supplierAllocations:0,supplierReceivables:0,
  supplierRefundReceipts:0,supplierUnallocatedReturns:0,
  supplierAllocationAmountMismatches:0,supplierReceivableMismatches:0,
  supplierOverReceivedClaims:0,supplierUnrecordedReceipts:0
};
test('zero real finance rows is no activity, never physical settlement PASS',()=>{
  const r=check(zero);
  assert.equal(r.status,'READONLY_FINANCE_AGGREGATES_PASS');
  assert.equal(r.financeActivityObserved,false);
  assert.equal(r.physicalWitnessStatus,'NO_LIVE_ACTIVITY_TO_WITNESS');
  assert.equal(r.actualCashCountCertified,false);
  assert.equal(r.bankOrProviderSettlementCertified,false);
  assert.equal(r.releaseAuthorized,false);
  assert.equal(r.productionDataModified,false);
});
test('valid nonzero balances remain software-only, need merchant witness',()=>{
  const r=check({...zero,cashShifts:2,cashClosedShifts:2,
    cashDrawerEvents:6,cashRefundPayouts:1,
    supplierReturns:2,supplierAllocations:2,supplierReceivables:1,
    supplierRefundReceipts:1});
  assert.equal(r.status,'READONLY_FINANCE_AGGREGATES_PASS');
  assert.equal(r.financeActivityObserved,true);
  assert.equal(r.physicalWitnessStatus,'NOT_ATTESTED');
  assert.equal(r.actualCashCountCertified,false);
});
test('all eight independent ledger anomaly types fail closed',()=>{
  for(const key of Object.keys(zero).filter(k=>k.endsWith('Mismatches')||
    ['supplierUnallocatedReturns','supplierOverReceivedClaims',
      'supplierUnrecordedReceipts'].includes(k))){
    const r=check({...zero,[key]:1});
    assert.equal(r.status,'READONLY_FINANCE_INTEGRITY_HOLD',key);
    assert.equal(r.anomalies[key],1);
  }
});
test('missing, non-integer or negative counts and schema drift are HOLD',()=>{
  for(const raw of [null,{}, {...zero,supplierReturns:null},
    {...zero,cashShifts:-1},{...zero,cashShifts:1.25},
    {...zero,supplierRefundReceipts:'0'}]){
    assert.equal(check(raw).status,'READONLY_FINANCE_DATA_UNAVAILABLE');
  }
  for(const count of [60,62])assert.equal(check({...zero,migrationCount:count}).status,
    'READONLY_FINANCE_SCHEMA_MISMATCH');
});
test('CLI confines PostgreSQL to an explicit READ ONLY transaction',()=>{
  const src=readFileSync(new URL(
    '../scripts/a00-live-finance-invariants-readonly.mjs',import.meta.url),'utf8');
  for(const phrase of [
    'REPEATABLE READ READ ONLY',
    "SET LOCAL statement_timeout='3000ms'",
    'ON_ERROR_STOP=1','com.docker.compose.project',
    'cashRefundEventMismatches','supplierOverReceivedClaims',
    'supplierAllocationAmountMismatches','supplierUnrecordedReceipts'
  ])assert.ok(src.includes(phrase),'missing readonly audit guard: '+phrase);
  assert.ok(!src.includes("docker', ['run'"),'audit must not start Docker containers');
});
