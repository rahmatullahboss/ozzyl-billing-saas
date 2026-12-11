import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apAgingBucket, computeApAging} from '../src/retail/ap-aging-contract.ts';

test('ap aging buckets by age days', () => {
  assert.equal(apAgingBucket(0), 'CURRENT_0_30');
  assert.equal(apAgingBucket(30), 'CURRENT_0_30');
  assert.equal(apAgingBucket(31), 'DAYS_31_60');
  assert.equal(apAgingBucket(61), 'DAYS_61_90');
  assert.equal(apAgingBucket(91), 'DAYS_90_PLUS');
});

test('computeApAging summarizes outstanding by receipt age only', () => {
  const out = computeApAging([
    {payableId: 'p1', supplierId: 's1', receiptDate: '2026-12-01', originalMinor: 10000, paidMinor: 2000, creditMinor: 1000},
    {payableId: 'p2', supplierId: 's1', receiptDate: '2026-10-01', originalMinor: 5000, paidMinor: 0, creditMinor: 0}
  ], '2026-12-11');
  assert.equal(out.dueDateMode, 'UNKNOWN_RECEIPT_AGE_ONLY');
  assert.equal(out.totalOutstandingMinor, 12000);
  assert.equal(out.buckets.CURRENT_0_30, 7000);
  assert.equal(out.buckets.DAYS_61_90, 5000);
  assert.equal(out.rows[0].outstandingMinor, 7000);
});

test('computeApAging fails closed on invalid/oversettled data', () => {
  assert.throws(() => computeApAging([{payableId:'p1',supplierId:'s1',receiptDate:'2026-12-12',originalMinor:1,paidMinor:0,creditMinor:0}], '2026-12-11'), /RECEIPT_AFTER_AS_OF/);
  assert.throws(() => computeApAging([{payableId:'p1',supplierId:'s1',receiptDate:'2026-12-01',originalMinor:100,paidMinor:80,creditMinor:30}], '2026-12-11'), /OVERSETTLED/);
  assert.throws(() => computeApAging([{payableId:'p1',supplierId:'s1',receiptDate:'bad',originalMinor:100,paidMinor:0,creditMinor:0}], '2026-12-11'), /INVALID_DATE/);
});
