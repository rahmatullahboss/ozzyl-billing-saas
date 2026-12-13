import React,{useState} from 'react';
import {buildPayrollPreview,parsePayrollTaka,formatPayrollTaka} from '../shared/hr-payroll-preview.ts';

type Employee = Readonly<{baseSalaryMinor?:number;joinDate:string;status:'active'|'inactive'}>;
export function HrPayrollPreview({employee}:{employee:Employee}){
  const [open,setOpen]=useState(false);
  const [period,setPeriod]=useState('');
  const [earnings,setEarnings]=useState('0');
  const [deductions,setDeductions]=useState('0');
  if(employee.status!=='active') return null;
  let preview:ReturnType<typeof buildPayrollPreview>|null=null;
  let error='';
  if(open&&period&&employee.baseSalaryMinor!==undefined){
    try{
      if(period<employee.joinDate.slice(0,7)) throw new RangeError('PERIOD_BEFORE_JOIN');
      preview=buildPayrollPreview({period,baseSalaryMinor:employee.baseSalaryMinor,
        additionalEarningsMinor:parsePayrollTaka(earnings),deductionsMinor:parsePayrollTaka(deductions)});
    }catch(e){error=e instanceof Error&&e.message==='DEDUCTIONS_EXCEED_GROSS'
      ?'কর্তন মোট আয়ের বেশি হতে পারে না।':'মাস ও অঙ্ক সঠিকভাবে লিখুন।';}
  }
  return <div style={{flexBasis:'100%'}}>
    <button type="button" className="btn-secondary" aria-expanded={open} onClick={()=>{
      setOpen(v=>!v);setPeriod('');setEarnings('0');setDeductions('0');
    }}>Payroll preview / বেতন প্রাক্কলন</button>
    {open&&<div>
      <p>বর্তমান মূল বেতন ও হাতে দেওয়া সমন্বয় থেকে নমুনা হিসাব। কোনো বেতন অনুমোদন, কর গণনা, payment বা GL posting নয়।</p>
      {employee.baseSalaryMinor===undefined?<p role="status">মূল বেতন নির্ধারণ করা হয়নি। শূন্য ধরে হিসাব করা হবে না।</p>:<>
        <p>বর্তমান মূল বেতন: ৳{formatPayrollTaka(employee.baseSalaryMinor)}</p>
        <label>Payroll month <input type="month" value={period} min={employee.joinDate.slice(0,7)} max="9999-12" onChange={e=>setPeriod(e.target.value)}/></label>
        <label>Additional earnings (৳) <input inputMode="decimal" value={earnings} onChange={e=>setEarnings(e.target.value)}/></label>
        <label>Deductions (৳) <input inputMode="decimal" value={deductions} onChange={e=>setDeductions(e.target.value)}/></label>
        <p>Attendance, leave, tax, effective salary history ও proration স্বয়ংক্রিয়ভাবে গণনা করা হয়নি।</p>
        {error&&<p role="alert">{error}</p>}
        {preview&&<p role="status">Gross ৳{formatPayrollTaka(preview.grossMinor)} · Deductions ৳{formatPayrollTaka(preview.deductionsMinor)} · Estimated net ৳{formatPayrollTaka(preview.estimatedNetMinor)} (not payable)</p>}
      </>}
    </div>}
  </div>;
}
