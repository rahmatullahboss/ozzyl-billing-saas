import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateApprovedLeaveUsage,type UsageLeave} from '../shared/hr-approved-leave-usage.ts';
const employeeId='emp-one';
const record=(id:string,fromDate:string,toDate:string,leaveType:UsageLeave['leaveType']='CASUAL',
 status:UsageLeave['status']='APPROVED',person=employeeId):UsageLeave=>({
  id,employeeId:person,fromDate,toDate,leaveType,status
});
const usage=(year:number,leaves:UsageLeave[],joinDate='2026-01-01')=>
 calculateApprovedLeaveUsage({year,employeeId,joinDate,leaves});
test('counts inclusive approved calendar dates by leave type',()=>{
  const u=usage(2026,[record('a','2026-12-01','2026-12-03'),
    record('b','2026-12-05','2026-12-06','SICK'),
    record('c','2026-12-08','2026-12-08','UNPAID')]);
  assert.deepEqual(u.approvedCalendarDays,{CASUAL:3,SICK:2,UNPAID:1,OTHER:0});
  assert.equal(u.approvedTotalDays,6);
  assert.equal(u.remainingBalanceKnown,false);
  assert.equal(u.payrollCertified,false);
  assert.equal(u.postingAllowed,false);
});
test('clips approved multi-year period to selected calendar year',()=>{
  const l=record('a','2026-12-30','2027-01-03');
  assert.equal(usage(2026,[l]).approvedTotalDays,2);
  assert.equal(usage(2027,[l]).approvedTotalDays,3);
});
test('handles leap year and non-leap year correctly',()=>{
  assert.equal(usage(2028,[record('a','2028-02-28','2028-03-01')]).approvedTotalDays,3);
  assert.throws(()=>usage(2026,[record('a','2026-02-29','2026-03-01')]),/INVALID_LEAVE_DATE/);
});
test('pending requests are informational, rejected and cancelled are not used',()=>{
  const u=usage(2026,[record('a','2026-12-10','2026-12-11','SICK','PENDING'),
    record('b','2026-12-12','2026-12-12','SICK','REJECTED'),
    record('c','2026-12-13','2026-12-14','SICK','CANCELLED')]);
  assert.equal(u.pendingRequestCount,1);
  assert.equal(u.approvedTotalDays,0);
});
test('overlapping approved requests fail closed, including different leave types',()=>{
  assert.throws(()=>usage(2026,[record('a','2026-12-01','2026-12-03'),
    record('b','2026-12-03','2026-12-05','SICK')]),/APPROVED_LEAVE_OVERLAP/);
});
test('back-to-back approved periods are distinct, never double counted',()=>{
  const u=usage(2026,[record('a','2026-12-01','2026-12-02'),
    record('b','2026-12-03','2026-12-03','SICK')]);
  assert.equal(u.approvedTotalDays,3);
});
test('other employees are not included but source record structure is validated',()=>{
  const u=usage(2026,[record('a','2026-12-01','2026-12-02','CASUAL','APPROVED','emp-other'),
    record('b','2026-12-03','2026-12-03')]);
  assert.equal(u.approvedTotalDays,1);
});
test('pre-join requested leave and reversed dates fail closed',()=>{
  assert.throws(()=>usage(2026,[record('a','2026-11-30','2026-12-01')],'2026-12-01'),/LEAVE_BEFORE_JOIN_DATE/);
  assert.throws(()=>usage(2026,[record('a','2026-12-12','2026-12-11')]),/INVALID_LEAVE_PERIOD/);
});
test('duplicate request id and unknown type or status fail closed',()=>{
  assert.throws(()=>usage(2026,[record('a','2026-12-01','2026-12-01'),record('a','2026-12-08','2026-12-08')]),/INVALID_LEAVE_RECORD/);
  assert.throws(()=>usage(2026,[record('a','2026-12-01','2026-12-01','WRONG' as never)]),/INVALID_LEAVE_RECORD/);
  assert.throws(()=>usage(2026,[record('a','2026-12-01','2026-12-01','CASUAL','WRONG' as never)]),/INVALID_LEAVE_RECORD/);
});
test('500 leave records are potentially truncated by existing API',()=>{
  const leaves=Array.from({length:500},(_,i)=>record(String(i),'2026-01-01','2026-01-01','CASUAL','REJECTED'));
  assert.throws(()=>usage(2026,leaves),/INVALID_LEAVE_USAGE_INPUT/);
});
test('invalid selected year or joining date rejected',()=>{
  for(const year of [1899,10000,2026.5])assert.throws(()=>usage(year,[]),/INVALID_LEAVE_USAGE_INPUT/);
  assert.throws(()=>usage(2026,[],'2026-02-30'),/INVALID_LEAVE_DATE/);
});
test('missing approved leave is zero usage, never a known positive balance',()=>{
  const u=usage(2026,[]);
  assert.equal(u.approvedTotalDays,0);
  assert.equal(u.remainingBalanceKnown,false);
});
