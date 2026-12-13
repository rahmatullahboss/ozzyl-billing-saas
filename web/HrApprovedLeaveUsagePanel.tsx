import React,{useState} from 'react';
import {calculateApprovedLeaveUsage,HR_USAGE_LEAVE_TYPES,type UsageLeave} from '../shared/hr-approved-leave-usage.ts';

type Employee={id:string;shopId:string;name:string;joinDate:string;status:'active'|'inactive'};
type Leave=UsageLeave&{shopId:string};
/** Read-only calendar days from existing owner leave list, not an entitlement balance. */
export function HrApprovedLeaveUsagePanel({shopId,employees,leaves}:{
  shopId:string;employees:readonly Employee[];leaves:readonly Leave[];
}){
  const [employeeId,setEmployeeId]=useState('');
  const [year,setYear]=useState(String(new Date().getFullYear()));
  const [open,setOpen]=useState(false);
  const employee=employees.find(e=>e.id===employeeId);
  let summary:ReturnType<typeof calculateApprovedLeaveUsage>|null=null;
  let error='';
  if(open&&employeeId&&employee){
    try{
      if(!Number.isInteger(Number(year))||!/^\d{4}$/.test(year)||
         employees.length>=500||leaves.length>=500||
         employees.some(e=>e.shopId!==shopId)||leaves.some(l=>l.shopId!==shopId||!employees.some(e=>e.id===l.employeeId)))
        throw new RangeError('INCOMPLETE_SOURCE');
      summary=calculateApprovedLeaveUsage({year:Number(year),employeeId,joinDate:employee.joinDate,leaves});
    }catch(e){
      error=e instanceof Error&&e.message==='APPROVED_LEAVE_OVERLAP'
        ?'একই দিনে একাধিক অনুমোদিত ছুটি পাওয়া গেছে। হিসাব দেখানোর আগে আবেদনগুলো যাচাই করুন।'
        :'সম্পূর্ণ ও নির্ভরযোগ্য তথ্য না থাকায় ছুটির দিনের হিসাব দেখানো যাচ্ছে না।';
    }
  }
  return <section aria-label="Approved leave usage preview">
    <h3>Approved Leave — Calendar-day Usage</h3>
    <p>কেবল অনুমোদিত আবেদন থেকে ক্যালেন্ডার দিনের সংখ্যা। এটি কর্মদিবস, ছুটির entitlement, অবশিষ্ট Leave Balance বা Salary Deduction নয়।</p>
    <button type="button" className="btn-secondary" aria-expanded={open}
      onClick={()=>{setOpen(v=>!v);setEmployeeId('');}}>Show approved leave usage</button>
    {open&&<div>
      <label>Employee <select value={employeeId} onChange={e=>setEmployeeId(e.target.value)}>
        <option value="">নির্বাচন করুন</option>
        {employees.map(e=><option key={e.id} value={e.id}>{e.name} ({e.status})</option>)}
      </select></label>
      <label>Calendar year <input type="number" min={1900} max={9999} step={1} value={year}
        onChange={e=>setYear(e.target.value)} /></label>
      {error&&<p role="alert">{error}</p>}
      {summary&&<div role="status">
        <p><strong>{employee?.name}</strong> — {summary.year}</p>
        <table>
          <thead><tr><th scope="col">Leave type</th><th scope="col">Approved calendar days</th></tr></thead>
          <tbody>{HR_USAGE_LEAVE_TYPES.map(type=><tr key={type}>
            <th scope="row">{type}</th><td>{summary!.approvedCalendarDays[type]}</td>
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">Total</th><td>{summary.approvedTotalDays}</td></tr></tfoot>
        </table>
        <p>এই বছরে চলমান Pending আবেদন: {summary.pendingRequestCount}টি।</p>
        <p><strong>Remaining Balance: Not configured.</strong> সাপ্তাহিক OFF, সরকারি ছুটি, half-day বা leave policy সমন্বয় হয়নি।</p>
      </div>}
    </div>}
  </section>;
}
