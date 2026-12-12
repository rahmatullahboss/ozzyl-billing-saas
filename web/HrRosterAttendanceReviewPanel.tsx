import React,{useEffect,useRef,useState} from 'react';
import {buildRosterAttendanceReview,type ReviewCode,type RosterAttendanceReview} from '../shared/hr-roster-attendance-review.ts';
import {describeRosterShift} from '../shared/hr-roster-presets.ts';
import type {RosterShift} from '../shared/hr-roster-contract.ts';
type Employee={id:string;shopId:string;name:string;status:'active'|'inactive';joinDate:string};
type Assignment={employeeId:string;date:string;shift:RosterShift};
type Attendance={id:string;shopId:string;employeeId:string;attendanceDate:string;status:'PRESENT'|'ABSENT'|'LATE'|'LEAVE';note:string|null};
const messages:Record<ReviewCode,string>={
  PLANNED_AND_RECORDED:'শিফট ও উপস্থিতির Status আছে',
  REVIEW_PLANNED_ABSENT:'পরিকল্পিত শিফট, কিন্তু ABSENT — যাচাই প্রয়োজন',
  REVIEW_PLANNED_LEAVE:'পরিকল্পিত শিফট, কিন্তু LEAVE — যাচাই প্রয়োজন',
  REVIEW_OFF_WITH_WORK:'OFF দিনে PRESENT/LATE — যাচাই প্রয়োজন',
  REVIEW_UNASSIGNED_WITH_ATTENDANCE:'রোস্টার নেই, Attendance আছে — যাচাই প্রয়োজন',
  NO_ATTENDANCE_RECORD:'Attendance record পাওয়া যায়নি (অনুপস্থিত বলা হচ্ছে না)',
  OFF_NO_WORK_RECORDED:'OFF দিন; কাজের Status নথিভুক্ত নয়',
  UNASSIGNED_NO_RECORD:'রোস্টার ও Attendance উভয়ই অনির্ধারিত'
};
/** Explicit on-demand, read-only status comparison. No writes and no automatic payroll decision. */
export function HrRosterAttendanceReviewPanel({shopId,day,employees,assignments}:{
  shopId:string;day:string;employees:readonly Employee[];assignments:readonly Assignment[];
}){
  const [data,setData]=useState<RosterAttendanceReview|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const epoch=useRef(0);
  const inFlight=useRef(false);
  useEffect(()=>()=>{epoch.current++;},[]);
  async function compare(){
    if(inFlight.current)return;
    inFlight.current=true;
    const n=++epoch.current;
    setLoading(true);setError('');setData(null);
    try{
      const base='/api/shops/'+encodeURIComponent(shopId)+'/hr/attendance';
      const url=base+'?from='+encodeURIComponent(day)+'&to='+encodeURIComponent(day);
      const response=await fetch(url,{method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',
        headers:{Accept:'application/json','x-ozzyl-client':'1'}});
      if(!response.ok)throw new Error('HR_ATTENDANCE_UNAVAILABLE');
      const records:unknown=await response.json();
      if(!Array.isArray(records)||records.length>=1000||
         records.some((a:Attendance)=>a.shopId!==shopId||a.attendanceDate!==day||
           !employees.some(e=>e.id===a.employeeId)))
        throw new Error('INCOMPLETE_OR_CROSS_TENANT_ATTENDANCE');
      const reviewed=buildRosterAttendanceReview(day,employees,assignments,records as Attendance[]);
      if(epoch.current===n)setData(reviewed);
    }catch{
      if(epoch.current===n)setError('Attendance তথ্য নির্ভরযোগ্যভাবে যাচাই করা যায়নি। কোনো উপস্থিতি বা Payroll সিদ্ধান্ত দেওয়া হয়নি।');
    }finally{
      inFlight.current=false;
      if(epoch.current===n)setLoading(false);
    }
  }
  return <section aria-label="Roster attendance review">
    <h3>Duty Roster বনাম Attendance (Read-only)</h3>
    <p>শুধু নির্বাচিত দিনের status তুলনা। Night Shift-এর পরের দিনের Punch, কাজের ঘণ্টা, Leave balance বা বেতন গণনা করা হয় না।</p>
    <button type="button" className="btn-secondary" disabled={loading} onClick={()=>void compare()}>
      {loading?'যাচাই হচ্ছে…':'Compare attendance / উপস্থিতি মিলিয়ে দেখুন'}
    </button>
    {error&&<p role="alert">{error}</p>}
    {data&&<>
      <p role="status">{data.rows.length} কর্মী · {data.reviewCount}টি যাচাই প্রয়োজন · {data.unrecordedCount}টি নির্ধারিত শিফটে Attendance record নেই</p>
      <div style={{overflowX:'auto'}}>
        <table><caption>{day} — পরিকল্পিত শিফট ও নথিভুক্ত Status; Payroll নয়</caption>
          <thead><tr><th scope="col">Employee</th><th scope="col">Planned Shift</th><th scope="col">Recorded Attendance</th><th scope="col">Review</th></tr></thead>
          <tbody>{data.rows.map(row=><tr key={row.employeeId}>
            <th scope="row">{row.name}</th>
            <td>{row.planned?describeRosterShift(row.planned):'Unassigned'}</td>
            <td>{row.attendance??'No record'}</td>
            <td>{row.needsReview?<strong>{messages[row.code]}</strong>:messages[row.code]}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>এগুলো পর্যালোচনার ইঙ্গিত, অনিয়মের প্রমাণ নয়। কোনো Attendance, Shift, Payroll বা Finance record পরিবর্তন হয়নি।</p>
    </>}
  </section>;
}
