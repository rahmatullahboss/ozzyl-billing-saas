import type {LeaveDecision} from './hr-leave-decision.js';

/** A successful HTTP status alone is not proof of the expected decision. */
export function hasExpectedLeaveDecision(
  response:unknown,expected:{shopId:string;id:string;status:LeaveDecision}
):boolean{
  if(!response||typeof response!=='object'||Array.isArray(response))return false;
  const row=response as Record<string,unknown>;
  return row.shopId===expected.shopId&&row.id===expected.id&&
    row.status===expected.status;
}

/** Creation must acknowledge the exact submitted request, with a new server ID. */
export function hasExpectedLeaveCreation(response:unknown,expected:{
  shopId:string;employeeId:string;fromDate:string;toDate:string;leaveType:string;reason:string|null;
}):boolean{
  if(!response||typeof response!=='object'||Array.isArray(response))return false;
  const row=response as Record<string,unknown>;
  return typeof row.id==='string'&&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id)&&
    row.shopId===expected.shopId&&row.employeeId===expected.employeeId&&
    row.fromDate===expected.fromDate&&row.toDate===expected.toDate&&
    row.leaveType===expected.leaveType&&row.reason===expected.reason&&row.status==='PENDING';
}
