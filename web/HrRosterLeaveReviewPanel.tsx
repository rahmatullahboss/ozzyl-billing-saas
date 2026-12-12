import React,{useEffect,useRef,useState} from 'react';
import {buildRosterLeaveReview,type LeaveReviewCode,type RosterLeaveReview} from '../shared/hr-roster-leave-review.ts';
import {describeRosterShift} from '../shared/hr-roster-presets.ts';
import type {RosterShift} from '../shared/hr-roster-contract.ts';

type Employee={id:string;shopId:string;name:string;status:'active'|'inactive';joinDate:string};
type Assignment={employeeId:string;date:string;shift:RosterShift};
type Leave={id:string;shopId:string;employeeId:string;fromDate:string;toDate:string;
  leaveType:'CASUAL'|'SICK'|'UNPAID'|'OTHER';
  status:'PENDING'|'APPROVED'|'REJECTED'|'CANCELLED'};
const labels:Record<LeaveReviewCode,string>={
  REVIEW_MULTIPLE_APPROVED:'একই দিনে একাধিক অনুমোদিত ছুটি — যাচাই প্রয়োজন',
  REVIEW_APPROVED_WITH_SHIFT:'অনুমোদিত ছুটির দিনেও Shift দেওয়া আছে — যাচাই প্রয়োজন',
  APPROVED_OFF:'অনুমোদিত ছুটি এবং OFF দিন',
  APPROVED_UNASSIGNED:'অনুমোদিত ছুটি; Shift নির্ধারিত নয়',
  PENDING_ONLY:'ছুটির আবেদন Pending; অনুমোদিত নয়',
  NO_APPROVED_LEAVE:'এই দিনে অনুমোদিত ছুটি নেই'
};
/** Never mutates leaves/roster/attendance or computes remaining entitlement. */
export function HrRosterLeaveReviewPanel({shopId,day,employees,assignments}:{
 shopId:string;day:string;employees:readonly Employee[];assignments:readonly Assignment[];
}){
  const [data,setData]=useState<RosterLeaveReview|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const generation=useRef(0);
  const inFlight=useRef(false);
  useEffect(()=>()=>{generation.current++;},[]);
  async function compare(){
    if(inFlight.current)return;
    inFlight.current=true;const n=++generation.current;
    setLoading(true);setError('');setData(null);
    try{
      const url='/api/shops/'+encodeURIComponent(shopId)+'/hr/leaves';
      const response=await fetch(url,{method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',
        headers:{Accept:'application/json','x-ozzyl-client':'1'}});
      if(!response.ok)throw new Error('LEAVE_RESPONSE_UNAVAILABLE');
      const leaves:unknown=await response.json();
      // Existing endpoint returns at most 500 rows without a total/cursor.
      // A full page might conceal an earlier, still-active, approved leave.
      if(!Array.isArray(leaves)||leaves.length>=500||
         leaves.some((l:Leave)=>l.shopId!==shopId||!employees.some(e=>e.id===l.employeeId)))
        throw new Error('LEAVE_DATA_INCOMPLETE_OR_CROSS_TENANT');
      const reviewed=buildRosterLeaveReview(day,employees,assignments,leaves as Leave[]);
      if(generation.current===n)setData(reviewed);
    }catch{
      if(generation.current===n)setError('সম্পূর্ণ ও নির্ভরযোগ্য Leave তথ্য পাওয়া যায়নি। Roster বা Leave Balance নিয়ে কোনো সিদ্ধান্ত দেওয়া হয়নি।');
    }finally{
      inFlight.current=false;if(generation.current===n)setLoading(false);
    }
  }
  return <section aria-label="Roster leave review">
    <h3>Duty Roster বনাম Approved Leave (Read-only)</h3>
    <p>নির্বাচিত দিনের অনুমোদিত ছুটি ও পরিকল্পিত Shift তুলনা। Pending ছুটি কার্যকর ধরা হয় না। Leave quota, balance, overtime বা বেতন গণনা হয় না।</p>
    <button type="button" className="btn-secondary" disabled={loading} onClick={()=>void compare()}>
      {loading?'যাচাই হচ্ছে…':'Compare approved leave / ছুটি মিলিয়ে দেখুন'}
    </button>
    {error&&<p role="alert">{error}</p>}
    {data&&<>
      <p role="status">{data.rows.length} কর্মী · {data.reviewCount}টি Roster–Leave অমিলের পর্যালোচনা প্রয়োজন</p>
      <div style={{overflowX:'auto'}}>
        <table>
          <caption>{day} — Approved Leave বনাম Planned Shift, চূড়ান্ত Payroll নয়</caption>
          <thead><tr><th scope="col">Employee</th><th scope="col">Shift</th><th scope="col">Approved</th><th scope="col">Pending</th><th scope="col">Review</th></tr></thead>
          <tbody>{data.rows.map(r=><tr key={r.employeeId}>
            <th scope="row">{r.name}</th>
            <td>{r.planned?describeRosterShift(r.planned):'Unassigned'}</td>
            <td>{r.approvedCount}{r.approvedTypes.length?' ('+r.approvedTypes.join(', ')+')':''}</td>
            <td>{r.pendingCount}</td>
            <td>{r.needsReview?<strong>{labels[r.code]}</strong>:labels[r.code]}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>একই দিনে অমিল পাওয়া মানে ভুল প্রমাণিত নয়; দায়িত্বপ্রাপ্ত ব্যক্তি আবেদন ও ডিউটি যাচাই করবেন। কোনো রেকর্ড পরিবর্তন করা হয়নি।</p>
    </>}
  </section>;
}
