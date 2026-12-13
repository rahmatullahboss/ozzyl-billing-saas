import React,{useState} from 'react';
import {buildClassifiedPayrollPreview,parsePayrollTaka,formatPayrollTaka} from '../shared/hr-payroll-preview.ts';

type Employee = Readonly<{baseSalaryMinor?:number;joinDate:string;status:'active'|'inactive'}>;
export function HrPayrollPreview({employee}:{employee:Employee}){
  const [open,setOpen]=useState(false);
  const [period,setPeriod]=useState('');
  const [earnings,setEarnings]=useState('0');
  const [deductions,setDeductions]=useState('0');
  const [tax,setTax]=useState('0'),[statutory,setStatutory]=useState('0'),[advance,setAdvance]=useState('0');
  if(employee.status!=='active') return null;
  let preview:ReturnType<typeof buildClassifiedPayrollPreview>|null=null;
  let error='';
  if(open&&period&&employee.baseSalaryMinor!==undefined){
    try{
      if(period<employee.joinDate.slice(0,7)) throw new RangeError('PERIOD_BEFORE_JOIN');
      preview=buildClassifiedPayrollPreview({period,baseSalaryMinor:employee.baseSalaryMinor,
        additionalEarningsMinor:parsePayrollTaka(earnings),otherDeductionsMinor:parsePayrollTaka(deductions),
        taxWithholdingMinor:parsePayrollTaka(tax),statutoryDeductionMinor:parsePayrollTaka(statutory),advanceRecoveryMinor:parsePayrollTaka(advance)});
    }catch(e){error=e instanceof Error&&e.message==='DEDUCTIONS_EXCEED_GROSS'
      ?'কর্তন মোট আয়ের বেশি হতে পারে না।':'মাস ও অঙ্ক সঠিকভাবে লিখুন।';}
  }
  return <div style={{flexBasis:'100%'}}>
    <button type="button" className="btn-secondary" aria-expanded={open} onClick={()=>{
      setOpen(v=>!v);setPeriod('');setEarnings('0');setDeductions('0');setTax('0');setStatutory('0');setAdvance('0');
    }}>Payroll preview / বেতন প্রাক্কলন</button>
    {open&&<div>
      <p>বর্তমান মূল বেতন ও হাতে দেওয়া সমন্বয় থেকে নমুনা হিসাব। কোনো বেতন অনুমোদন, কর গণনা, payment বা GL posting নয়।</p>
      {employee.baseSalaryMinor===undefined?<p role="status">মূল বেতন নির্ধারণ করা হয়নি। শূন্য ধরে হিসাব করা হবে না।</p>:<>
        <p>বর্তমান মূল বেতন: ৳{formatPayrollTaka(employee.baseSalaryMinor)}</p>
        <label>Payroll month <input type="month" value={period} min={employee.joinDate.slice(0,7)} max="9999-12" onChange={e=>setPeriod(e.target.value)}/></label>
        <label>Additional earnings (৳) <input inputMode="decimal" value={earnings} onChange={e=>setEarnings(e.target.value)}/></label>
        <label>Deductions (৳) <input inputMode="decimal" value={deductions} onChange={e=>setDeductions(e.target.value)}/></label>
        <p>উপরের Deduction ঘরে শুধু অন্যান্য কর্তন লিখুন; নিচের অঙ্ক আবার সেখানে যোগ করবেন না।</p>
        <label>Tax withholding (৳) <input inputMode="decimal" value={tax} onChange={e=>setTax(e.target.value)}/></label>
        <label>Statutory contribution (৳) <input inputMode="decimal" value={statutory} onChange={e=>setStatutory(e.target.value)}/></label>
        <label>Advance recovery (৳) <input inputMode="decimal" value={advance} onChange={e=>setAdvance(e.target.value)}/></label>
        <p>এগুলো হাতে দেওয়া নমুনা অঙ্ক; আইনগত কর বা চাঁদার হার, ঋণের বকেয়া, হাজিরা, ছুটি, effective salary history বা proration যাচাই করা হয়নি। কোনো কর্তন সংরক্ষণ, পরিশোধ বা posting হবে না।</p>
        {error&&<p role="alert">{error}</p>}
        {preview&&<p role="status">Gross ৳{formatPayrollTaka(preview.grossMinor)} · Deductions ৳{formatPayrollTaka(preview.deductionsMinor)} · Estimated net ৳{formatPayrollTaka(preview.estimatedNetMinor)} (not payable)</p>}
      </>}
    </div>}
  </div>;
}
