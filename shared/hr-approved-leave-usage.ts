/** Source-backed calendar-day usage only. No annual entitlement, holidays, half-days or payroll. */
export const HR_USAGE_LEAVE_TYPES=['CASUAL','SICK','UNPAID','OTHER'] as const;
export const HR_USAGE_LEAVE_STATUSES=['PENDING','APPROVED','REJECTED','CANCELLED'] as const;
export type UsageLeaveType=(typeof HR_USAGE_LEAVE_TYPES)[number];
export type UsageLeaveStatus=(typeof HR_USAGE_LEAVE_STATUSES)[number];
export type UsageLeave=Readonly<{
  id:string;employeeId:string;fromDate:string;toDate:string;
  leaveType:UsageLeaveType;status:UsageLeaveStatus;
}>;
export type ApprovedLeaveUsage=Readonly<{
  employeeId:string;year:number;approvedCalendarDays:Readonly<Record<UsageLeaveType,number>>;
  approvedTotalDays:number;pendingRequestCount:number;postingAllowed:false;
  remainingBalanceKnown:false;payrollCertified:false;source:'APPROVED_LEAVE_DATES';
}>;
function invalid(code:string):never{throw new RangeError(code);}
function calendarDay(date:string):number{
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))invalid('INVALID_LEAVE_DATE');
  const [year,month,day]=date.split('-').map(Number);
  if(year<1900||year>9999||month<1||month>12||day<1||day>31)
    invalid('INVALID_LEAVE_DATE');
  const utc=Date.UTC(year,month-1,day);
  if(new Date(utc).toISOString().slice(0,10)!==date)invalid('INVALID_LEAVE_DATE');
  return utc/86400000;
}
/**
 * Counts each approved *calendar date* within the selected year.
 * Approved overlap fails closed, not counted twice. No paid entitlement inference.
 * The caller must supply a complete, tenant-validated source snapshot.
 */
export function calculateApprovedLeaveUsage(input:{
  year:number;employeeId:string;joinDate:string;leaves:readonly UsageLeave[];
}):ApprovedLeaveUsage{
  const {year,employeeId,joinDate,leaves}=input;
  if(!Number.isInteger(year)||year<1900||year>9999||
     typeof employeeId!=='string'||!employeeId||!Array.isArray(leaves)||leaves.length>=500)
    invalid('INVALID_LEAVE_USAGE_INPUT');
  const joinDay=calendarDay(joinDate);
  const yearStart=calendarDay(String(year).padStart(4,'0')+'-01-01');
  const yearEnd=calendarDay(String(year).padStart(4,'0')+'-12-31');
  const seenRequests=new Set<string>(),usedDates=new Set<number>();
  const counts:Record<UsageLeaveType,number>={CASUAL:0,SICK:0,UNPAID:0,OTHER:0};
  let pending=0;
  // Array.isArray narrows readonly arrays to any[]; retain the validated contract.
  for(const leave of leaves as readonly UsageLeave[]){
    if(!leave||typeof leave.id!=='string'||!leave.id||seenRequests.has(leave.id)||
       typeof leave.employeeId!=='string'||!leave.employeeId||
       !HR_USAGE_LEAVE_TYPES.includes(leave.leaveType)||
       !HR_USAGE_LEAVE_STATUSES.includes(leave.status))
      invalid('INVALID_LEAVE_RECORD');
    seenRequests.add(leave.id);
    const start=calendarDay(leave.fromDate),end=calendarDay(leave.toDate);
    if(end<start)invalid('INVALID_LEAVE_PERIOD');
    if(leave.employeeId!==employeeId)continue;
    if(start<joinDay)invalid('LEAVE_BEFORE_JOIN_DATE');
    if(leave.status==='PENDING'){
      if(start<=yearEnd&&end>=yearStart)pending++;
      continue;
    }
    if(leave.status!=='APPROVED')continue;
    const startInYear=Math.max(start,yearStart),endInYear=Math.min(end,yearEnd);
    for(let day=startInYear;day<=endInYear;day++){
      if(usedDates.has(day))invalid('APPROVED_LEAVE_OVERLAP');
      usedDates.add(day);
      counts[leave.leaveType]++;
    }
  }
  return {employeeId,year,approvedCalendarDays:counts,approvedTotalDays:usedDates.size,
    pendingRequestCount:pending,postingAllowed:false,remainingBalanceKnown:false,
    payrollCertified:false,source:'APPROVED_LEAVE_DATES'};
}
