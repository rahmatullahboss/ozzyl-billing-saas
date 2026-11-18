import assert from 'node:assert/strict';
import test from 'node:test';
import {reportPeriodWindow,reportPeriodWindowAtInstant} from '../src/retail/report-period-presets.js';

test('day preset keeps one Dhaka calendar day',()=>{
  assert.deepEqual(reportPeriodWindow('TODAY','2026-11-18'),{
    preset:'TODAY',from:'2026-11-18',to:'2026-11-18',
    timeZone:'Asia/Dhaka',basis:'CALENDAR_DAY_TO_DATE'
  });
});
test('week starts Monday and includes the Wednesday anchor',()=>{
  const r=reportPeriodWindow('THIS_WEEK','2026-11-18');
  assert.equal(r.from,'2026-11-16');assert.equal(r.to,'2026-11-18');
});
test('Sunday stays in the previous Monday-through-Sunday week',()=>{
  const r=reportPeriodWindow('THIS_WEEK','2026-11-22');
  assert.equal(r.from,'2026-11-16');
});
test('week crossing Gregorian year boundary uses previous December',()=>{
  const r=reportPeriodWindow('THIS_WEEK','2027-01-01');
  assert.equal(r.from,'2026-12-28');assert.equal(r.to,'2027-01-01');
});
test('month-to-date uses the first inclusive calendar day',()=>{
  const r=reportPeriodWindow('THIS_MONTH','2024-02-29');
  assert.equal(r.from,'2024-02-01');assert.equal(r.to,'2024-02-29');
});
test('year-to-date includes January 1 even on leap day',()=>{
  const r=reportPeriodWindow('THIS_YEAR','2024-02-29');
  assert.equal(r.from,'2024-01-01');assert.equal(r.to,'2024-02-29');
});
test('nonexistent dates and untrusted formats fail closed',()=>{
  for(const bad of ['2025-02-29','2026-02-30','2026-11-31',
    '2026/11/18','2026-1-08','2026-00-01','0000-01-01','2026-11-18T00:00']){
    assert.throws(()=>reportPeriodWindow('TODAY',bad),/INVALID_DHAKA_CALENDAR_DATE/,bad);
  }
});
test('unknown preset fails closed instead of silently falling back',()=>{
  assert.throws(()=>reportPeriodWindow('LAST_365' as never,'2026-11-18'),/UNKNOWN_REPORT_PERIOD_PRESET/);
});
test('UTC instant near midnight maps to the next Dhaka business date',()=>{
  const r=reportPeriodWindowAtInstant('THIS_WEEK',new Date('2026-11-17T18:30:00.000Z'));
  assert.equal(r.to,'2026-11-18');assert.equal(r.from,'2026-11-16');
});
test('the instant one minute before Dhaka midnight maps to previous date',()=>{
  const r=reportPeriodWindowAtInstant('TODAY',new Date('2026-11-17T17:59:00.000Z'));
  assert.equal(r.from,'2026-11-17');assert.equal(r.to,'2026-11-17');
});
test('invalid Date objects cannot be used for financial report selection',()=>{
  assert.throws(()=>reportPeriodWindowAtInstant('TODAY',new Date(Number.NaN)),/INVALID_REPORT_INSTANT/);
});
test('result is deterministic for the same date regardless of client timezone',()=>{
  const anchor=new Date('2026-12-31T20:00:00.000Z');
  const a=reportPeriodWindowAtInstant('THIS_YEAR',anchor);
  const b=reportPeriodWindow('THIS_YEAR','2027-01-01');
  assert.deepEqual(a,b);assert.equal(a.from,'2027-01-01');
});
