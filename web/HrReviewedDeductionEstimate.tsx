import {HrBdStatutoryReference} from './HrBdStatutoryReference.js';
import React,{useState} from 'react';
import {estimateReviewedDeductions,type ReviewedDeductionEstimateInput} from '../shared/hr-reviewed-deduction-estimate.js';
import {parsePayrollTaka,formatPayrollTaka} from '../shared/hr-payroll-preview.js';
const fields=[
 ['annualProjectedIncomeMinor','Reviewed projected annual employment income (৳)'],
 ['annualReviewedTaxMinor','Reviewed annual tax liability (৳)'],
 ['priorIncomeMinor','Prior employment income in this income year (৳)'],
 ['currentIncomeMinor','Current employment income on the same basis (৳)'],
 ['priorWithholdingMinor','Tax already withheld in this income year (৳)'],
 ['coveredBasicMinor','Scheme-covered monthly basic salary (৳)'],
 ['employeeContributionBps','Reviewed employee contribution rate (%)'],
 ['employerContributionBps','Reviewed employer contribution rate (%)'],
] as const;
type Key=typeof fields[number][0];
const empty=()=>Object.fromEntries(fields.map(([k])=>[k,''])) as Record<Key,string>;
export function HrReviewedDeductionEstimate({period,onApply,onScheme}:{period:string;onApply:(tax:number,statutory:number,employer:number)=>void;onScheme:(employee:number,employer:number)=>void}){
 const [open,setOpen]=useState(false),[values,setValues]=useState(empty),[reviewed,setReviewed]=useState(false);
 let result:ReturnType<typeof estimateReviewedDeductions>|null=null;
 try{
  const parsed=Object.fromEntries(fields.map(([k])=>[k,parsePayrollTaka(values[k])])) as unknown as ReviewedDeductionEstimateInput;
  result=estimateReviewedDeductions(parsed);
 }catch{}
 return <div>
 <button type="button" onClick={()=>{setOpen(v=>!v);setReviewed(false);}}>Reviewed deduction estimate</button>
 {open&&<div role="group" aria-label="Reviewed deduction estimate"><HrBdStatutoryReference period={period} onTax={n=>{setReviewed(false);setValues(v=>({...v,annualReviewedTaxMinor:formatPayrollTaka(n)}));}} onScheme={(employee,employer)=>{setReviewed(false);onScheme(employee,employer);}}/>
 <p>Use independently reviewed annual employment income, annual tax and applicable scheme rates. Enter zero explicitly where not applicable. Estimates do not establish legal liability or remittance. Employer contribution is separate employer cost; never deducted from staff pay. It is saved only when you save and approve the draft.</p>
 {fields.map(([k,label])=><label key={k}>{label}<input inputMode="decimal" value={values[k]} onChange={e=>{setReviewed(false);setValues(v=>({...v,[k]:e.target.value}));}}/></label>)}
 {result?<><p>Estimated employee tax: ৳{formatPayrollTaka(result.taxWithholdingMinor)} · Employee contribution: ৳{formatPayrollTaka(result.statutoryDeductionMinor)} · Employer contribution (not posted): ৳{formatPayrollTaka(result.employerContributionMinor)} · Excess withholding (not refunded): ৳{formatPayrollTaka(result.excessWithholdingMinor)}</p>
 <label><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> I reviewed income-year figures, previous withholding and scheme applicability.</label>
 <button type="button" disabled={!reviewed} onClick={()=>{onApply(result!.taxWithholdingMinor,result!.statutoryDeductionMinor,result!.employerContributionMinor);setReviewed(false);setOpen(false);}}>Use reviewed estimate in draft</button></>:<p>Complete valid reviewed inputs to calculate.</p>}
 </div>}
 </div>;
}
