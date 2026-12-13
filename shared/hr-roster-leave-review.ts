import {plannedShiftMinutes,rosterDay,type RosterShift} from './hr-roster-contract.js';

export const HR_LEAVE_TYPES=['CASUAL','SICK','UNPAID','OTHER'] as const;
export const HR_LEAVE_STATUSES=['PENDING','APPROVED','REJECTED','CANCELLED'] as const;
export type ReviewLeaveStatus=(typeof HR_LEAVE_STATUSES)[number];
export type ReviewLeaveType=(typeof HR_LEAVE_TYPES)[number];
export type LeaveReviewEmployee=Readonly<{id:string;name:string;joinDate:string;status:'active'|'inactive'}>;
export type LeaveReviewAssignment=Readonly<{employeeId:string;date:string;shift:RosterShift}>;
export type LeaveReviewRecord=Readonly<{
  id:string;employeeId:string;fromDate:string;toDate:string;
  leaveType:ReviewLeaveType;status:ReviewLeaveStatus;
}>;
export type LeaveReviewCode=
  'REVIEW_MULTIPLE_APPROVED'|'REVIEW_APPROVED_WITH_SHIFT'|
  'APPROVED_OFF'|'APPROVED_UNASSIGNED'|'PENDING_ONLY'|'NO_APPROVED_LEAVE';
export type LeaveReviewRow=Readonly<{
  employeeId:string;name:string;date:string;planned:RosterShift|null;
  approvedCount:number;pendingCount:number;approvedTypes:readonly ReviewLeaveType[];
  code:LeaveReviewCode;needsReview:boolean;
}>;
export type RosterLeaveReview=Readonly<{
  date:string;source:'HR_LEAVE_REQUESTS_SNAPSHOT';postingAllowed:false;
  leaveBalanceCertified:false;payrollCertified:false;rows:readonly LeaveReviewRow[];
  reviewCount:number;
}>;
function bad():never{throw new RangeError('INVALID_ROSTER_LEAVE_REVIEW');}

/**
 * Read-only planning comparison, not an entitlement/leave-balance calculation.
 * Only APPROVED leave is effective; pending/rejected/cancelled are not deducted.
 * End date is inclusive. An absent shift is not automatically an OFF day.
 */
export function buildRosterLeaveReview(date:string,employees:readonly LeaveReviewEmployee[],
  assignments:readonly LeaveReviewAssignment[],leaves:readonly LeaveReviewRecord[]):RosterLeaveReview{
  rosterDay(date);
  if(!Array.isArray(employees)||!Array.isArray(assignments)||!Array.isArray(leaves)||
      employees.length>=500||assignments.length>500||leaves.length>=500)bad();
  const people=new Map<string,LeaveReviewEmployee>();
  for(const p of employees){
    if(!p||typeof p.id!=='string'||!p.id||people.has(p.id)||typeof p.name!=='string'||!p.name.trim()||
       (p.status!=='active'&&p.status!=='inactive'))bad();
    rosterDay(p.joinDate);
    people.set(p.id,p);
  }
  const planned=new Map<string,RosterShift>();
  for(const a of assignments){
    if(!a||a.date!==date||!people.has(a.employeeId)||planned.has(a.employeeId)||
       people.get(a.employeeId)!.joinDate>date)bad();
    plannedShiftMinutes(a.shift);
    planned.set(a.employeeId,a.shift);
  }
  const ids=new Set<string>();
  const leavesByEmployee=new Map<string,LeaveReviewRecord[]>();
  for(const leave of leaves){
    if(!leave||typeof leave.id!=='string'||!leave.id||ids.has(leave.id)||
       !people.has(leave.employeeId)||
       !HR_LEAVE_TYPES.includes(leave.leaveType)||
       !HR_LEAVE_STATUSES.includes(leave.status))bad();
    ids.add(leave.id);
    rosterDay(leave.fromDate);rosterDay(leave.toDate);
    if(leave.toDate<leave.fromDate||leave.fromDate<people.get(leave.employeeId)!.joinDate)bad();
    if(leave.fromDate<=date&&date<=leave.toDate){
      const current=leavesByEmployee.get(leave.employeeId)??[];
      current.push(leave);leavesByEmployee.set(leave.employeeId,current);
    }
  }
  const rows:LeaveReviewRow[]=[];
  for(const person of employees){
    if(person.status!=='active'||person.joinDate>date)continue;
    const shift=planned.get(person.id)??null;
    const onDay=leavesByEmployee.get(person.id)??[];
    const approved=onDay.filter(l=>l.status==='APPROVED');
    const pendingCount=onDay.filter(l=>l.status==='PENDING').length;
    let code:LeaveReviewCode='NO_APPROVED_LEAVE';
    if(approved.length>1)code='REVIEW_MULTIPLE_APPROVED';
    else if(approved.length===1&&shift?.kind==='SHIFT')code='REVIEW_APPROVED_WITH_SHIFT';
    else if(approved.length===1&&shift?.kind==='OFF')code='APPROVED_OFF';
    else if(approved.length===1)code='APPROVED_UNASSIGNED';
    else if(pendingCount)code='PENDING_ONLY';
    rows.push({employeeId:person.id,name:person.name,date,planned:shift,
      approvedCount:approved.length,pendingCount,approvedTypes:approved.map(l=>l.leaveType),
      code,needsReview:code.startsWith('REVIEW_')});
  }
  return {date,source:'HR_LEAVE_REQUESTS_SNAPSHOT',postingAllowed:false,
    leaveBalanceCertified:false,payrollCertified:false,rows,
    reviewCount:rows.filter(r=>r.needsReview).length};
}
