import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HR_ROSTER_PRESETS,parseRosterClock,formatRosterClock,selectRosterShift,describeRosterShift,presetForRosterShift} from '../shared/hr-roster-presets.ts';
import {plannedShiftMinutes} from '../shared/hr-roster-contract.ts';

test('all named shifts are exact and meet bounded duration contract',()=>{
  assert.deepEqual(HR_ROSTER_PRESETS.map(p=>p.id),['MORNING','EVENING','NIGHT','FULL_DAY','OFF']);
  assert.deepEqual(HR_ROSTER_PRESETS.map(p=>plannedShiftMinutes(p.shift)),[360,360,720,1440,0]);
});
test('night and full day show explicit next-day rollover',()=>{
  assert.equal(describeRosterShift(selectRosterShift('NIGHT')),'20:00–08:00 (+1 day)');
  assert.equal(describeRosterShift(selectRosterShift('FULL_DAY')),'00:00–00:00 (+1 day)');
  assert.equal(describeRosterShift(selectRosterShift('OFF')),'Off');
});
test('custom time requires explicit next-day choice',()=>{
  const custom={start:'22:30',end:'06:15',nextDay:true};
  assert.equal(plannedShiftMinutes(selectRosterShift('CUSTOM',custom)),465);
  assert.throws(()=>selectRosterShift('CUSTOM',{...custom,nextDay:false}),RangeError);
});
test('custom same-day half-hour duration',()=>{
  assert.equal(plannedShiftMinutes(selectRosterShift('CUSTOM',{start:'09:15',end:'09:45',nextDay:false})),30);
});
test('clock parsing roundtrips 00:00–23:59',()=>{
  for(const time of ['00:00','08:05','12:30','23:59'])
    assert.equal(formatRosterClock(parseRosterClock(time)),time);
});
test('rejects malformed times and invalid presets fail closed',()=>{
  for(const time of ['','8:30','24:00','12:60','-01:00','8:30:00'])
    assert.throws(()=>parseRosterClock(time),RangeError);
  assert.throws(()=>selectRosterShift('CUSTOM'),RangeError);
  assert.throws(()=>selectRosterShift('UNKNOWN' as never),RangeError);
});

test('existing assignment maps to matching named preset or custom for editing',()=>{
  for(const preset of HR_ROSTER_PRESETS){
    assert.equal(presetForRosterShift(preset.shift),preset.id);
  }
  assert.equal(presetForRosterShift(selectRosterShift('CUSTOM',{
    start:'10:05',end:'16:45',nextDay:false
  })),'CUSTOM');
});
