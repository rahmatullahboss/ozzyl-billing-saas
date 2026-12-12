import {plannedShiftMinutes,rosterDay,type RosterShift} from './hr-roster-contract.js';

export const HR_ATTENDANCE_RECORDED_STATUSES=['PRESENT','ABSENT','LATE','LEAVE'] as const;
export type RecordedAttendanceStatus=(typeof HR_ATTENDANCE_RECORDED_STATUSES)[number];
export type ReviewEmployee=Readonly<{id:string;name:string;joinDate:string;status:'active'|'inactive'}>;
export type ReviewAssignment=Readonly<{employeeId:string;date:string;shift:RosterShift}>;
export type ReviewAttendance=Readonly<{employeeId:string;attendanceDate:string;status:RecordedAttendanceStatus}>;
export type ReviewCode=
  'PLANNED_AND_RECORDED'|'REVIEW_PLANNED_ABSENT'|'REVIEW_PLANNED_LEAVE'|
  'REVIEW_OFF_WITH_WORK'|'REVIEW_UNASSIGNED_WITH_ATTENDANCE'|
  'NO_ATTENDANCE_RECORD'|'OFF_NO_WORK_RECORDED'|'UNASSIGNED_NO_RECORD';
export type ReviewRow=Readonly<{
  employeeId:string;name:string;date:string;planned:RosterShift|null;
  attendance:RecordedAttendanceStatus|null;code:ReviewCode;needsReview:boolean;
}>;
export type RosterAttendanceReview=Readonly<{
  date:string;source:'HR_ATTENDANCE_STATUS_ONLY';complete:boolean;
  postingAllowed:false;payrollCertified:false;
  rows:readonly ReviewRow[];reviewCount:number;unrecordedCount:number;
}>;
function bad():never{throw new RangeError('INVALID_ROSTER_ATTENDANCE_REVIEW');}

/** A same-start-date status comparison, NOT punch matching, wages, or overnight attendance verification. */
export function buildRosterAttendanceReview(date:string,employees:readonly ReviewEmployee[],
 assignments:readonly ReviewAssignment[],attendance:readonly ReviewAttendance[]):RosterAttendanceReview{
  rosterDay(date);
  if(!Array.isArray(employees)||!Array.isArray(assignments)||!Array.isArray(attendance)||
     employees.length>500||assignments.length>500||attendance.length>1000)bad();
  const people=new Map<string,ReviewEmployee>();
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
  const recorded=new Map<string,RecordedAttendanceStatus>();
  for(const a of attendance){
    if(!a||a.attendanceDate!==date||!people.has(a.employeeId)||recorded.has(a.employeeId)||
       people.get(a.employeeId)!.joinDate>date||
       !HR_ATTENDANCE_RECORDED_STATUSES.includes(a.status))bad();
    recorded.set(a.employeeId,a.status);
  }
  const rows:ReviewRow[]=[];
  for(const person of employees){
    if(person.status!=='active'||person.joinDate>date)continue;
    const shift=planned.get(person.id)??null;
    const status=recorded.get(person.id)??null;
    let code:ReviewCode;
    if(!shift)code=status?'REVIEW_UNASSIGNED_WITH_ATTENDANCE':'UNASSIGNED_NO_RECORD';
    else if(shift.kind==='OFF')code=status==='PRESENT'||status==='LATE'
      ?'REVIEW_OFF_WITH_WORK':'OFF_NO_WORK_RECORDED';
    else if(status==='ABSENT')code='REVIEW_PLANNED_ABSENT';
    else if(status==='LEAVE')code='REVIEW_PLANNED_LEAVE';
    else if(status===null)code='NO_ATTENDANCE_RECORD';
    else code='PLANNED_AND_RECORDED';
    const needsReview=code.startsWith('REVIEW_');
    rows.push({employeeId:person.id,name:person.name,date,planned:shift,attendance:status,code,needsReview});
  }
  return {
    date,source:'HR_ATTENDANCE_STATUS_ONLY',complete:true,
    postingAllowed:false,payrollCertified:false,rows,
    reviewCount:rows.filter(r=>r.needsReview).length,
    unrecordedCount:rows.filter(r=>r.code==='NO_ATTENDANCE_RECORD').length
  };
}
