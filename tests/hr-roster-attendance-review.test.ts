import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRosterAttendanceReview,type ReviewEmployee,type ReviewAssignment,type ReviewAttendance} from '../shared/hr-roster-attendance-review.ts';
const date='2026-12-12';
const staff:ReviewEmployee[]=[
  {id:'a',name:'A',joinDate:'2026-01-01',status:'active'},
  {id:'b',name:'B',joinDate:'2026-12-12',status:'active'},
  {id:'c',name:'C',joinDate:'2026-12-13',status:'active'},
  {id:'d',name:'D',joinDate:'2026-01-01',status:'inactive'}
];
const day={kind:'SHIFT',startMinute:480,endMinute:840,endDayOffset:0} as const;
const night={kind:'SHIFT',startMinute:1200,endMinute:480,endDayOffset:1} as const;
const off={kind:'OFF',startMinute:null,endMinute:null,endDayOffset:0} as const;
const shift=(employeeId:string,kind:ReviewAssignment['shift']=day):ReviewAssignment=>({employeeId,date,shift:kind});
const attend=(employeeId:string,status:ReviewAttendance['status']):ReviewAttendance=>({employeeId,attendanceDate:date,status});
test('present or late for a scheduled shift is recorded status only, never payroll certification',()=>{
  for(const status of ['PRESENT','LATE'] as const){
    const p=buildRosterAttendanceReview(date,staff,[shift('a',night)],[attend('a',status)]);
    assert.equal(p.rows[0].code,'PLANNED_AND_RECORDED');
    assert.equal(p.rows[0].attendance,status);
    assert.equal(p.source,'HR_ATTENDANCE_STATUS_ONLY');
    assert.equal(p.postingAllowed,false);
    assert.equal(p.payrollCertified,false);
  }
});
test('scheduled absence or leave flagged for human review, not automatically deducted',()=>{
  for(const status of ['ABSENT','LEAVE'] as const){
    const p=buildRosterAttendanceReview(date,staff,[shift('a')],[attend('a',status)]);
    assert.equal(p.rows[0].needsReview,true);
    assert.equal(p.rows[0].code,status==='ABSENT'?'REVIEW_PLANNED_ABSENT':'REVIEW_PLANNED_LEAVE');
    assert.equal(p.reviewCount,1);
  }
});
test('off day recorded as present or late flagged, absence or leave are not work evidence',()=>{
  for(const status of ['PRESENT','LATE','ABSENT','LEAVE'] as const){
    const p=buildRosterAttendanceReview(date,staff,[shift('a',off)],[attend('a',status)]);
    assert.equal(p.rows[0].needsReview,status==='PRESENT'||status==='LATE');
  }
});
test('unassigned with attendance is flagged but not treated as unexcused absence',()=>{
  const p=buildRosterAttendanceReview(date,staff,[],[attend('a','PRESENT')]);
  assert.equal(p.rows[0].code,'REVIEW_UNASSIGNED_WITH_ATTENDANCE');
  assert.equal(p.rows[1].code,'UNASSIGNED_NO_RECORD');
  assert.equal(p.rows[1].needsReview,false);
});
test('no attendance is unknown, not auto-absence or a payroll deduction',()=>{
  const p=buildRosterAttendanceReview(date,staff,[shift('a')],[]);
  assert.equal(p.rows[0].code,'NO_ATTENDANCE_RECORD');
  assert.equal(p.unrecordedCount,1);
  assert.equal(p.rows[0].attendance,null);
  assert.equal(p.rows[0].needsReview,false);
});
test('inactive and pre-join employees excluded from active rows',()=>{
  const p=buildRosterAttendanceReview(date,staff,[shift('a')],[attend('a','PRESENT')]);
  assert.deepEqual(p.rows.map(r=>r.employeeId),['a','b']);
});
test('cross-date and unknown employee data fail closed',()=>{
  for(const record of [
    {employeeId:'a',attendanceDate:'2026-12-13',status:'PRESENT'},
    {employeeId:'not-ours',attendanceDate:date,status:'PRESENT'},
    {employeeId:'c',attendanceDate:date,status:'PRESENT'},
    {employeeId:'a',attendanceDate:date,status:'CLOCKED_IN'}
  ]){
    assert.throws(()=>buildRosterAttendanceReview(date,staff,[],[record as ReviewAttendance]),RangeError);
  }
});
test('duplicate employee, shift, or attendance records fail closed',()=>{
  assert.throws(()=>buildRosterAttendanceReview(date,[staff[0],staff[0]],[],[]),RangeError);
  assert.throws(()=>buildRosterAttendanceReview(date,staff,[shift('a'),shift('a')],[]),RangeError);
  assert.throws(()=>buildRosterAttendanceReview(date,staff,[],[attend('a','PRESENT'),attend('a','LATE')]),RangeError);
});
test('invalid scheduled time and pre-join assignment fail closed',()=>{
  assert.throws(()=>buildRosterAttendanceReview(date,staff,[shift('c')],[]),RangeError);
  assert.throws(()=>buildRosterAttendanceReview(date,staff,[shift('a',{kind:'SHIFT',startMinute:500,endMinute:400,endDayOffset:0})],[]),RangeError);
});
test('exactly 500 employees and up to 1000 status rows are bounded',()=>{
  const many=Array.from({length:500},(_,i)=>({id:String(i+1),name:'E'+i,joinDate:'2026-01-01',status:'active' as const}));
  const p=buildRosterAttendanceReview(date,many,[],[]);
  assert.equal(p.rows.length,500);
  assert.throws(()=>buildRosterAttendanceReview(date,[...many,many[0]],[],[]),RangeError);
});
