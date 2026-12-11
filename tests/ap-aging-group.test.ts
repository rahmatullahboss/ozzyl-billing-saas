import {test} from 'node:test';
import assert from 'node:assert/strict';
import {computeApAging} from '../src/retail/ap-aging-contract.ts';
import {groupApAgingBySupplier} from '../src/retail/ap-aging-group.ts';

test('groupApAgingBySupplier aggregates by supplier and bucket', () => {
  const summary = computeApAging([
    {payableId:'p1',supplierId:'s1',receiptDate:'2026-12-01',originalMinor:10000,paidMinor:3000,creditMinor:0},
    {payableId:'p2',supplierId:'s1',receiptDate:'2026-10-01',originalMinor:5000,paidMinor:0,creditMinor:0},
    {payableId:'p3',supplierId:'s2',receiptDate:'2026-12-10',originalMinor:2000,paidMinor:0,creditMinor:0},
  ], '2026-12-11');
  const groups = groupApAgingBySupplier(summary);
  assert.equal(groups.length,2);
  assert.equal(groups[0].supplierId,'s1');
  assert.equal(groups[0].totalOutstandingMinor,12000);
  assert.equal(groups[0].payableCount,2);
  assert.equal(groups[0].buckets.CURRENT_0_30,7000);
  assert.equal(groups[0].buckets.DAYS_61_90,5000);
  assert.equal(groups[1].supplierId,'s2');
});
