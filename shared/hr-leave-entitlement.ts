import {HR_USAGE_LEAVE_TYPES,type UsageLeaveType} from './hr-approved-leave-usage.js';
export type LeaveQuotas=Readonly<Record<UsageLeaveType,number|null>>;
export type LeaveCounts=Readonly<Record<UsageLeaveType,number>>;
export function calendarDaysInYear(year:number):number{
 if(!Number.isInteger(year)||year<1900||year>9999)throw RangeError('INVALID_ENTITLEMENT_YEAR');
 return year%4===0&&(year%100!==0||year%400===0)?366:365;
}
export function validateLeaveQuotas(year:number,quotas:LeaveQuotas):void{
 const limit=calendarDaysInYear(year);
 if(!quotas||typeof quotas!=='object'||Object.keys(quotas).length!==4)throw RangeError('INVALID_ENTITLEMENT');
 for(const type of HR_USAGE_LEAVE_TYPES){const n=quotas[type];if(n!==null&&(!Number.isInteger(n)||n<0||n>limit))throw RangeError('INVALID_ENTITLEMENT');}
}
export function leaveBalance(year:number,quotas:LeaveQuotas|null,used:LeaveCounts){
 const limit=calendarDaysInYear(year);
 if(quotas!==null)validateLeaveQuotas(year,quotas);
 return HR_USAGE_LEAVE_TYPES.map(type=>{
  const days=used[type];if(!Number.isInteger(days)||days<0||days>limit)throw RangeError('INVALID_USED_DAYS');
  const entitlement=quotas?.[type]??null;
  return {type,entitlement,used:days,remaining:entitlement===null?null:entitlement-days};
 });
}
