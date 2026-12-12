import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRosterLeaveReview,type LeaveReviewEmployee,type LeaveReviewRecord,type LeaveReviewAssignment} from '../shared/hr-roster-leave-review.ts';

const day='2026-12-12';
const people:LeaveReviewEmployee[]=[
 {id:'a',name:'A',joinDate:'2026-01-01',status:'active'},
 {id:'b',name:'B',joinDate:'2026-01-01',status:'active'},
 {id:'c',name:'C',joinDate:'2026-12-13',status:'active'},
 {id:'d',name:'D',joinDate:'2026-01-01',status:'inactive'}
];
const morning={kind:'SHIFT',startMinute:480,endMinute:840,endDayOffset:0} as const;
const night={kind:'SHIFT',startMinute:1200,endMinute:480,endDayOffset:1} as const;
const off={kind:'OFF',startMinute:null,endMinute:null,endDayOffset:0} as const;
const shift=(employeeId:string,kind:LeaveReviewAssignment['shift']=morning):LeaveReviewAssignment=>({employeeId,date:day,shift:kind});
const leave=(id:string,employeeId:string,status:LeaveReviewRecord['status']='APPROVED',
  fromDate='2026-12-12',toDate='2026-12-12',leaveType:LeaveReviewRecord['leaveType']='CASUAL'
):LeaveReviewRecord=>({id,employeeId,status,fromDate,toDate,leaveType});

test('approved leave with planned shift flags manual review, not payroll or balance calculation',()=>{
 const p=buildRosterLeaveReview(day,people,[shift('a',night)],[leave('l1','a')]);
 assert.equal(p.rows[0].code,'REVIEW_APPROVED_WITH_SHIFT');
 assert.equal(p.rows[0].needsReview,true);
 assert.equal(p.rows[0].approvedCount,1);
 assert.equal(p.reviewCount,1);
 assert.equal(p.postingAllowed,false);
 assert.equal(p.leaveBalanceCertified,false);
 assert.equal(p.payrollCertified,false);
 assert.equal(p.source,'HR_LEAVE_REQUESTS_SNAPSHOT');
});
test('approved leave on off day or without roster is distinguishable, not auto-conflict',()=>{
 const offReview=buildRosterLeaveReview(day,people,[shift('a',off)],[leave('l1','a')]);
 assert.equal(offReview.rows[0].code,'APPROVED_OFF');
 assert.equal(offReview.rows[0].needsReview,false);
 const missing=buildRosterLeaveReview(day,people,[],[leave('l1','a')]);
 assert.equal(missing.rows[0].code,'APPROVED_UNASSIGNED');
 assert.equal(missing.rows[0].planned,null);
});
test('approved leave spans multiple days inclusive',()=>{
 for(const selected of ['2026-12-12','2026-12-13']){
   const roster=selected==='2026-12-12'?[shift('a')]:[{employeeId:'a',date:selected,shift:morning}];
   const p=buildRosterLeaveReview(selected,people,roster,[leave('l1','a','APPROVED','2026-12-11','2026-12-13')]);
   assert.equal(p.rows[0].approvedCount,1);
 }
});
test('pending, rejected and cancelled leave do not count as approved',()=>{
 for(const status of ['PENDING','REJECTED','CANCELLED'] as const){
   const p=buildRosterLeaveReview(day,people,[shift('a')],[leave('l1','a',status)]);
   assert.equal(p.rows[0].approvedCount,0);
   assert.equal(p.rows[0].needsReview,false);
   assert.equal(p.rows[0].code,status==='PENDING'?'PENDING_ONLY':'NO_APPROVED_LEAVE');
 }
});
test('multiple approved leaves for the same day flag possible duplicate entitlements',()=>{
 const p=buildRosterLeaveReview(day,people,[shift('a',off)],[
   leave('l1','a','APPROVED','2026-12-10','2026-12-13'),
   leave('l2','a','APPROVED','2026-12-12','2026-12-14','SICK')
 ]);
 assert.equal(p.rows[0].code,'REVIEW_MULTIPLE_APPROVED');
 assert.deepEqual(p.rows[0].approvedTypes,['CASUAL','SICK']);
});
test('pending and approved leave same day count separately, pending does not override approval',()=>{
 const p=buildRosterLeaveReview(day,people,[shift('a')],[leave('a1','a'),leave('a2','a','PENDING')]);
 assert.equal(p.rows[0].code,'REVIEW_APPROVED_WITH_SHIFT');
 assert.equal(p.rows[0].approvedCount,1);
 assert.equal(p.rows[0].pendingCount,1);
});
test('out-of-range leave is not effective for selected date',()=>{
 const p=buildRosterLeaveReview(day,people,[shift('a')],[leave('l1','a','APPROVED','2026-12-13','2026-12-16')]);
 assert.equal(p.rows[0].approvedCount,0);
});
test('inactive and not-yet-joined employees excluded from active review rows',()=>{
 const p=buildRosterLeaveReview(day,people,[],[leave('l1','d')]);
 assert.deepEqual(p.rows.map(r=>r.employeeId),['a','b']);
});
test('cross-employee, duplicate leave IDs, invalid type and status are rejected',()=>{
 const invalid=[
   [leave('l1','unknown')],
   [leave('l1','a'),leave('l1','b')],
   [leave('l1','a','APPROVED',day,day,'INVALID' as never)],
   [leave('l1','a','WRONG' as never)]
 ];
 for(const rows of invalid)assert.throws(()=>buildRosterLeaveReview(day,people,[],rows),RangeError);
});
test('invalid calendar range and pre-join leave are rejected',()=>{
 for(const l of [
   leave('l1','a','APPROVED','2026-12-13','2026-12-12'),
   leave('l1','a','APPROVED','2026-02-30',day),
   leave('l1','c','APPROVED','2026-12-12','2026-12-13')
 ])assert.throws(()=>buildRosterLeaveReview(day,people,[],[l]),RangeError);
});
test('invalid or duplicate shifts fail closed',()=>{
 assert.throws(()=>buildRosterLeaveReview(day,people,[shift('a'),shift('a')],[]),RangeError);
 assert.throws(()=>buildRosterLeaveReview(day,people,[{employeeId:'a',date:'2026-12-13',shift:morning}],[]),RangeError);
 assert.throws(()=>buildRosterLeaveReview(day,people,[shift('c')],[]),RangeError);
});
test('500-row leave or employee response is potentially truncated; reject rather than certify',()=>{
 const fiveHundred=Array.from({length:500},(_,i)=>leave('L'+i,'a','REJECTED'));
 assert.throws(()=>buildRosterLeaveReview(day,people,[],fiveHundred),RangeError);
 const staff=Array.from({length:500},(_,i)=>({id:'p'+i,name:'P'+i,status:'active' as const,joinDate:'2026-01-01'}));
 assert.throws(()=>buildRosterLeaveReview(day,staff,[],[]),RangeError);
});
