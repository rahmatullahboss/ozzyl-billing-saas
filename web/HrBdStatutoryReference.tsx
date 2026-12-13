import React,{useState} from 'react';
import {bdAssessmentYearForPayroll,bdSalaryTaxBand,bdReviewedSchemeContribution,BD_TAX_SOURCE} from '../shared/hr-bd-statutory-reference.js';
import {parsePayrollTaka,formatPayrollTaka} from '../shared/hr-payroll-preview.js';
export function HrBdStatutoryReference({period,onTax,onScheme}:{period:string;onTax:(tax:number)=>void;onScheme:(employee:number,employer:number)=>void}){
 const [open,setOpen]=useState(false),[income,setIncome]=useState(''),[category,setCategory]=useState<'GENERAL'|'450000'|'525000'|'550000'>('GENERAL'),[dependents,setDependents]=useState('0'),[newTaxpayer,setNewTaxpayer]=useState(false),[taxReviewed,setTaxReviewed]=useState(false);
 const [scheme,setScheme]=useState<'PF_STANDARD'|'PROGOTI'>('PF_STANDARD'),[basis,setBasis]=useState(''),[rate,setRate]=useState('8'),[eligible,setEligible]=useState(false);
 const ay=bdAssessmentYearForPayroll(period);
 let tax:ReturnType<typeof bdSalaryTaxBand>|null=null,contribution:ReturnType<typeof bdReviewedSchemeContribution>|null=null;
 try{if(!/^\d{1,3}$/.test(dependents))throw Error();tax=bdSalaryTaxBand({assessmentYear:ay,taxableIncomeMinor:parsePayrollTaka(income),reviewedTaxFreeCategory:category,eligibleDependentCount:Number(dependents),newTaxpayer});}catch{}
 try{contribution=bdReviewedSchemeContribution(scheme==='PF_STANDARD'?{scheme,basicMinor:parsePayrollTaka(basis),rateBps:parsePayrollTaka(rate),reviewedEligible:eligible}:{scheme,totalMinor:parsePayrollTaka(basis),reviewedEligible:eligible});}catch{}
 return <section aria-label="Bangladesh statutory reference">
 <button type="button" onClick={()=>setOpen(v=>!v)}>Bangladesh statutory reference</button>{open&&<>
 <p>Assessment year {ay}. {BD_TAX_SOURCE}. Taxable income must be separately reviewed after applicable exemptions. Reference amount excludes rebates, surcharge, special-rate income and tax officer certificates.</p>
 <label>Reviewed taxable annual income (৳)<input inputMode="decimal" value={income} onChange={e=>{setIncome(e.target.value);setTaxReviewed(false);}}/></label>
 <label>Reviewed tax-free threshold category<select value={category} onChange={e=>{setCategory(e.target.value as typeof category);setTaxReviewed(false);}}>{['GENERAL','450000','525000','550000'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label>Reviewed eligible dependent count<input inputMode="numeric" value={dependents} onChange={e=>{setDependents(e.target.value);setTaxReviewed(false);}}/></label>
 <label><input type="checkbox" checked={newTaxpayer} onChange={e=>{setNewTaxpayer(e.target.checked);setTaxReviewed(false);}}/>Verified new taxpayer</label>
 {tax?<><p>Slab tax ৳{formatPayrollTaka(tax.slabTaxMinor)} · Minimum ৳{formatPayrollTaka(tax.minimumTaxMinor)} · Before rebates/surcharge ৳{formatPayrollTaka(tax.beforeRebateAndSurchargeMinor)}</p>
 <label><input type="checkbox" checked={taxReviewed} onChange={e=>setTaxReviewed(e.target.checked)}/> Reviewed this reference; no additional adjustment applies for this estimate.</label>
 <button type="button" disabled={!taxReviewed} onClick={()=>{onTax(tax!.beforeRebateAndSurchargeMinor);setTaxReviewed(false);}}>Use as reviewed annual tax input</button></>:<p>Unsupported assessment year or incomplete reviewed figures; use manual reviewed tax.</p>}
 <hr/><p>Labour Act s264(9)–(10), amended in 2026. No scheme is automatically assigned to a worker.</p>
 <label>Reviewed statutory scheme<select value={scheme} onChange={e=>{setScheme(e.target.value as typeof scheme);setBasis('');setEligible(false);}}><option value="PF_STANDARD">Provident fund — standard matched rate</option><option value="PROGOTI">Progoti — verified total split equally</option></select></label>
 <label>{scheme==='PF_STANDARD'?'Verified covered basic wage (৳)':'Verified monthly scheme total (৳)'}<input inputMode="decimal" value={basis} onChange={e=>{setBasis(e.target.value);setEligible(false);}}/></label>
 {scheme==='PF_STANDARD'&&<label>Reviewed PF rate (7–8%)<input inputMode="decimal" value={rate} onChange={e=>{setRate(e.target.value);setEligible(false);}}/></label>}
 <label><input type="checkbox" checked={eligible} onChange={e=>setEligible(e.target.checked)}/>{scheme==='PF_STANDARD'?'Verified fund, permanent worker, completed one year, standard agreement applies.':'Verified institutional enrolment, written participation and actual scheme contribution total.'}</label>
 {contribution&&<><p>Employee ৳{formatPayrollTaka(contribution.employeeMinor)} · Employer ৳{formatPayrollTaka(contribution.employerMinor)}</p><button type="button" onClick={()=>{onScheme(contribution!.employeeMinor,contribution!.employerMinor);setEligible(false);}}>Use reviewed scheme amounts</button></>}
 <p>Other agreements and special cases require manual review. These calculations do not file, remit or establish legal compliance.</p>
 </>}</section>;
}
