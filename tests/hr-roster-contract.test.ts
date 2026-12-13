import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plannedShiftMinutes,rosterDay,rosterIntervalsOverlap,type RosterShift} from '../shared/hr-roster-contract.ts';
const shift=(startMinute:number,endMinute:number,endDayOffset:0|1=0):RosterShift=>({kind:'SHIFT',startMinute,endMinute,endDayOffset});
const off:RosterShift={kind:'OFF',startMinute:null,endMinute:null,endDayOffset:0};
test('same day morning, evening and overnight durations',()=>{
  assert.equal(plannedShiftMinutes(shift(480,840)),360);
  assert.equal(plannedShiftMinutes(shift(840,1200)),360);
  assert.equal(plannedShiftMinutes(shift(1200,480,1)),720);
});
test('full day requires explicit next-day end, off is zero',()=>{
  assert.equal(plannedShiftMinutes(shift(480,480,1)),1440);
  assert.equal(plannedShiftMinutes(off),0);
  assert.throws(()=>plannedShiftMinutes(shift(480,480)),RangeError);
});
test('invalid clock, negative or >24h rejected',()=>{
  for(const s of [shift(-1,100),shift(100,1440),shift(100,200,1),shift(500,100),shift(1.5,100)])
    assert.throws(()=>plannedShiftMinutes(s),RangeError);
});
test('calendar validation including leap dates and year rollover',()=>{
  assert.equal(rosterDay('2028-02-29')+1,rosterDay('2028-03-01'));
  assert.equal(rosterDay('2026-12-31')+1,rosterDay('2027-01-01'));
  for(const d of ['2026-02-29','2026-13-01','2026-1-01','1899-12-31'])assert.throws(()=>rosterDay(d),RangeError);
});
test('overnight overlaps following shift across year boundary',()=>{
  assert.equal(rosterIntervalsOverlap({date:'2026-12-31',shift:shift(1200,480,1)},{date:'2027-01-01',shift:shift(420,900)}),true);
});
test('exact end boundary and off-day do not overlap',()=>{
  const a={date:'2026-12-31',shift:shift(1200,480,1)};
  assert.equal(rosterIntervalsOverlap(a,{date:'2027-01-01',shift:shift(480,960)}),false);
  assert.equal(rosterIntervalsOverlap(a,{date:'2027-01-01',shift:off}),false);
});
test('separated dates do not overlap',()=>{
  assert.equal(rosterIntervalsOverlap({date:'2026-12-10',shift:shift(480,480,1)},{date:'2026-12-12',shift:shift(0,480)}),false);
});
