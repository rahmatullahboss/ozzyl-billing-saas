import test from 'node:test';
import assert from 'node:assert/strict';
import {fiscalPeriodPreview} from '../shared/gl-fiscal-calendar-preview.js';
test('Dhaka December with January year start has natural month and year end',()=>{
  const r=fiscalPeriodPreview('2026-12-04',1);
  assert.deepEqual([r.currentMonthStart,r.currentMonthEnd,r.fiscalYearStart,r.fiscalYearEnd],
    ['2026-12-01','2026-12-31','2026-01-01','2026-12-31']);
  assert.equal(r.periodOpen,false);assert.equal(r.periodClosed,false);
  assert.equal(r.journalPostingEnabled,false);assert.equal(r.reportDateFilterChanged,false);
});
test('non-January start respects prior FY boundary, leap February and new year',()=>{
  const feb=fiscalPeriodPreview('2028-02-29',7);
  assert.deepEqual([feb.currentMonthStart,feb.currentMonthEnd,
    feb.fiscalYearStart,feb.fiscalYearEnd],
    ['2028-02-01','2028-02-29','2027-07-01','2028-06-30']);
  const jul=fiscalPeriodPreview('2028-07-01',7);
  assert.deepEqual([jul.fiscalYearStart,jul.fiscalYearEnd],
    ['2028-07-01','2029-06-30']);
  const mar=fiscalPeriodPreview('2026-03-01',4);
  assert.deepEqual([mar.fiscalYearStart,mar.fiscalYearEnd],
    ['2025-04-01','2026-03-31']);
});
test('year end, leap day and malformed dates fail closed',()=>{
  assert.equal(fiscalPeriodPreview('2026-12-31',12).fiscalYearEnd,'2027-11-30');
  assert.equal(fiscalPeriodPreview('2026-02-28',1).currentMonthEnd,'2026-02-28');
  for(const wrong of ['2026-02-29','2026-13-04','2026-04-31','2026-2-01','foo','','2026-00-01']){
    assert.throws(()=>fiscalPeriodPreview(wrong,1),/INVALID_FISCAL_REFERENCE_DATE/);
  }
  for(const wrong of [0,13,1.5,NaN,Infinity])
    assert.throws(()=>fiscalPeriodPreview('2026-12-04',wrong),/INVALID_FISCAL_START_MONTH/);
});
