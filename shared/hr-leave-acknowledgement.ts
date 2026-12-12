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
