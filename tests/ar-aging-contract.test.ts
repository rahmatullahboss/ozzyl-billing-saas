import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arAgingBucket, computeArAging} from '../src/retail/ar-aging-contract.ts';

test('ar aging buckets by age days', () => {
  assert.equal(arAgingBucket(0),'CURRENT_0_30');
  assert.equal(arAgingBucket(30),'CURRENT_0_30');
  assert.equal(arAgingBucket(31),'DAYS_31_60');
  assert.equal(arAgingBucket(91),'DAYS_90_PLUS');
});

test('computeArAging summarizes outstanding by issue-date age only', () => {
  const out = computeArAging([
    {invoiceId:'i1',customerId:'c1',issueDate:'2026-12-01',outstandingMinor:7000},
    {invoiceId:'i2',customerId:null,issueDate:'2026-10-01',outstandingMinor:5000}
  ], '2026-12-11');
  assert.equal(out.dueDateMode,'UNKNOWN_TERMS_ISSUE_DATE_AGE_ONLY');
  assert.equal(out.totalOutstandingMinor,12000);
  assert.equal(out.buckets.CURRENT_0_30,7000);
  assert.equal(out.buckets.DAYS_61_90,5000);
});

test('computeArAging fails closed on invalid data', () => {
  assert.throws(()=>computeArAging([{invoiceId:'i1',customerId:'c1',issueDate:'2026-12-12',outstandingMinor:1}], '2026-12-11'), /ISSUE_AFTER_AS_OF/);
  assert.throws(()=>computeArAging([{invoiceId:'i1',customerId:'c1',issueDate:'bad',outstandingMinor:1}], '2026-12-11'), /INVALID_DATE/);
});
