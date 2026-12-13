import {HrReviewedDeductionEstimate} from './HrReviewedDeductionEstimate.js';
import {HrClassifiedFinancePanel} from './HrClassifiedFinancePanel.js';
import React,{useRef,useState} from 'react';
import {buildPayrollPreview,buildClassifiedPayrollPreview,formatPayrollTaka,parsePayrollTaka,payrollDeductionKeys,samePayrollDeductionBreakdown,hasPayrollLiabilityDeduction,type PayrollDeductionBreakdown} from '../shared/hr-payroll-preview.ts';
import {HrPayrollExpensePanel} from './HrPayrollExpensePanel.js';
import {HrPayrollBatchPanel} from './HrPayrollBatchPanel.js';
import {HrPayrollHistory} from './HrPayrollHistory.js';
import {HrSalaryPlanPanel} from './HrSalaryPlanPanel.js';
import {HrStaffCommissionPanel,validCommissionReview,type StaffCommissionReview} from './HrStaffCommissionPanel.js';
type Employee={id:string;shopId:string;name:string;status:'active'|'inactive';baseSalaryMinor?:number;joinDate:string};
type PayrollRecord={id:string;shopId:string;employeeId:string;period:string;revision:number;requestId:string;status:'DRAFT'|'APPROVED';employeeName:string;baseSalaryMinor:number;additionalEarningsMinor:number;deductionsMinor:number;grossMinor:number;netMinor:number;reason:string;actorId:string;createdAt:string;postingAllowed:false;paid:false;correctsId?:string|null;commissionReview?:StaffCommissionReview|null;deductionBreakdown?:PayrollDeductionBreakdown|null};
type Snapshot={shopId:string;employeeId:string;period:string;record:PayrollRecord|null;canReopen?:boolean};
type Amounts={base:string;earnings:string;deductions:string};
const empty=():Amounts=>({base:'',earnings:'0',deductions:'0'});
function amounts(r:PayrollRecord):Amounts{return {base:formatPayrollTaka(r.baseSalaryMinor),earnings:formatPayrollTaka(r.additionalEarningsMinor),deductions:formatPayrollTaka(r.deductionsMinor)};}
function verify(r:PayrollRecord,shopId:string,employeeId:string,period:string){
 if(!r||r.shopId!==shopId||r.employeeId!==employeeId||r.period!==period||!['DRAFT','APPROVED'].includes(r.status)||!Number.isSafeInteger(r.revision)||r.revision<1||r.postingAllowed!==false||r.paid!==false||!r.id||!r.requestId||!r.employeeName)throw Error('INVALID_PAYROLL_RECORD');
 const p=buildPayrollPreview({period,baseSalaryMinor:r.baseSalaryMinor,additionalEarningsMinor:r.additionalEarningsMinor,deductionsMinor:r.deductionsMinor});
 if(r.commissionReview&&(!validCommissionReview(r.commissionReview,shopId,employeeId,period)||Number(r.commissionReview.commissionMinor)>r.additionalEarningsMinor))throw Error('INVALID_COMMISSION');
 if(r.deductionBreakdown&&buildClassifiedPayrollPreview({period,baseSalaryMinor:r.baseSalaryMinor,additionalEarningsMinor:r.additionalEarningsMinor,...r.deductionBreakdown}).deductionsMinor!==r.deductionsMinor)throw Error('INVALID_DEDUCTIONS');
 if(p.grossMinor!==r.grossMinor||p.estimatedNetMinor!==r.netMinor)throw Error('INVALID_PAYROLL_TOTAL');
 return r;
}
async function req<T>(url:string,body?:unknown):Promise<T>{
 const r=await fetch(url,{method:body===undefined?'GET':'PUT',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!r.ok)throw Error('HTTP_'+r.status);return r.json() as Promise<T>;
}
function printStatement(r:PayrollRecord,shopName:string){
 if(r.status!=='APPROVED')return;
 // Use only text nodes. No other employee data, scripts or network resources enter the statement.
 const win=window.open('','_blank');
 if(!win)return false;
 win.opener=null;
 const doc=win.document;doc.title='Approved payroll statement';
 const style=doc.createElement('style');style.textContent='body{font:16px system-ui,sans-serif;margin:36px;max-width:650px;color:#111}h1{font-size:22px}p{margin:8px 0}table{border-collapse:collapse;width:100%;margin:20px 0}td{padding:9px;border-bottom:1px solid #ddd}td:last-child{text-align:right}@media print{button{display:none}}';doc.head.append(style);
 const add=(tag:string,text:string)=>{const node=doc.createElement(tag);node.textContent=text;doc.body.append(node);return node;};
 add('h1','Approved Payroll Statement');add('p',shopName);add('p',r.employeeName+' — '+r.period);add('p','Statement ID: '+r.id);add('p','Approved revision '+r.revision+' · '+r.createdAt);
 const table=doc.createElement('table');
 for(const [name,amount] of [['Base salary',r.baseSalaryMinor],['Additional earnings',r.additionalEarningsMinor],['Gross',r.grossMinor],['Deductions',r.deductionsMinor],['Approved net',r.netMinor]] as const){const row=table.insertRow();row.insertCell().textContent=name;row.insertCell().textContent='BDT '+formatPayrollTaka(amount);}
 doc.body.append(table);if(r.deductionBreakdown){for(const k of payrollDeductionKeys)add('p',k+': BDT '+formatPayrollTaka(r.deductionBreakdown[k]));if(r.deductionBreakdown.employerContributionMinor)add('p','Employer contribution (not deducted): BDT '+formatPayrollTaka(r.deductionBreakdown.employerContributionMinor));add('p','Manually reviewed classification; not a remittance or verified advance balance.');}if(r.commissionReview)add('p','Additional earnings include reviewed staff commission: BDT '+formatPayrollTaka(Number(r.commissionReview.commissionMinor)));add('p','Approved calculation only. This statement does not certify payment; see linked expense records. This is not a payment receipt or statutory tax certificate.');add('p','Approval note: '+r.reason);
 const b=doc.createElement('button');b.textContent='Print / Save as PDF';b.onclick=()=>win.print();doc.body.append(b);return true;
}
export function HrPayrollRegister({shopId,shopName,employees}:{shopId:string;shopName:string;employees:readonly Employee[]}){
 const [open,setOpen]=useState(false),[employeeId,setEmployeeId]=useState(''),[period,setPeriod]=useState('');
 const [loaded,setLoaded]=useState(false),[record,setRecord]=useState<PayrollRecord|null>(null),[values,setValues]=useState(empty),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [canReopen,setCanReopen]=useState(false),[correction,setCorrection]=useState(false),[correctionReason,setCorrectionReason]=useState('');
 const pending=useRef(false);
 const [classified,setClassified]=useState(false),[parts,setParts]=useState<Record<typeof payrollDeductionKeys[number],string>>({otherDeductionsMinor:'0',taxWithholdingMinor:'0',statutoryDeductionMinor:'0',advanceRecoveryMinor:'0'});
 const [employerContribution,setEmployerContribution]=useState('0');
 const employee=employees.find(e=>e.id===employeeId&&e.shopId===shopId);
 const base='/api/shops/'+encodeURIComponent(shopId)+'/hr/payroll';
 function reset(){setEmployerContribution('0');setClassified(false);setParts({otherDeductionsMinor:'0',taxWithholdingMinor:'0',statutoryDeductionMinor:'0',advanceRecoveryMinor:'0'});setCanReopen(false);setCorrection(false);setCorrectionReason('');setLoaded(false);setRecord(null);setValues(empty());setReason('');setConfirm(false);setError('');setMessage('');}
 async function read(id:string,month:string){const s=await req<Snapshot>(base+'?employeeId='+encodeURIComponent(id)+'&period='+encodeURIComponent(month));if(s.shopId!==shopId||s.employeeId!==id||s.period!==month||s.record===undefined)throw Error('INVALID_SNAPSHOT');setCanReopen(s.canReopen===true);return s.record===null?null:verify(s.record,shopId,id,month);}
 function accept(r:PayrollRecord|null){setEmployerContribution(formatPayrollTaka(r?.deductionBreakdown?.employerContributionMinor??0));setClassified(!!r?.deductionBreakdown);setParts({otherDeductionsMinor:formatPayrollTaka(r?.deductionBreakdown?.otherDeductionsMinor??0),taxWithholdingMinor:formatPayrollTaka(r?.deductionBreakdown?.taxWithholdingMinor??0),statutoryDeductionMinor:formatPayrollTaka(r?.deductionBreakdown?.statutoryDeductionMinor??0),advanceRecoveryMinor:formatPayrollTaka(r?.deductionBreakdown?.advanceRecoveryMinor??0)});setRecord(r);setValues(r?amounts(r):empty());setLoaded(true);setReason('');setConfirm(false);}
 async function load(){if(pending.current||!employee||!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))return;pending.current=true;setBusy(true);reset();try{accept(await read(employee.id,period));}catch{setError('Payroll লোড করা যায়নি।');}finally{pending.current=false;setBusy(false);}}
 let preview:ReturnType<typeof buildPayrollPreview>|null=null;
 let breakdown:PayrollDeductionBreakdown|undefined;
 try{if(loaded){const amounts={period,baseSalaryMinor:parsePayrollTaka(values.base),additionalEarningsMinor:parsePayrollTaka(values.earnings)};if(classified){breakdown={otherDeductionsMinor:parsePayrollTaka(parts.otherDeductionsMinor),taxWithholdingMinor:parsePayrollTaka(parts.taxWithholdingMinor),statutoryDeductionMinor:parsePayrollTaka(parts.statutoryDeductionMinor),advanceRecoveryMinor:parsePayrollTaka(parts.advanceRecoveryMinor)};const employer=parsePayrollTaka(employerContribution);if(employer>0)breakdown={...breakdown,employerContributionMinor:employer};preview=buildClassifiedPayrollPreview({...amounts,...breakdown});}else preview=buildPayrollPreview({...amounts,deductionsMinor:parsePayrollTaka(values.deductions)});}}catch{}
 const commissionMinor=Number(record?.commissionReview?.commissionMinor??0);
 const unchanged=!!record&&!!preview&&record.baseSalaryMinor===preview.baseSalaryMinor&&record.additionalEarningsMinor===preview.additionalEarningsMinor&&record.deductionsMinor===preview.deductionsMinor&&samePayrollDeductionBreakdown(record.deductionBreakdown,breakdown);
 async function save(approve:boolean){
 if(pending.current||!loaded||!employee||!reason.trim()||record?.status==='APPROVED'||!preview||preview.additionalEarningsMinor<commissionMinor||(approve&&(!confirm||record?.status!=='DRAFT'||!unchanged)))return;
 if(!globalThis.crypto?.randomUUID){setError('নিরাপদ request ID তৈরি করা যায়নি।');return;}
 const submitted={employeeId:employee.id,period,requestId:crypto.randomUUID(),expectedRevision:record?.revision??0,reason:reason.trim()};
 const expected={baseSalaryMinor:preview.baseSalaryMinor,additionalEarningsMinor:preview.additionalEarningsMinor,deductionsMinor:preview.deductionsMinor,...(breakdown?{deductionBreakdown:breakdown}:{})};
 pending.current=true;setBusy(true);setLoaded(false);setConfirm(false);setError('');setMessage('');
 try{
 const r=verify(await req<PayrollRecord>(base+(approve?'/approve':''),approve?submitted:{...submitted,...expected}),shopId,employee.id,period);
 const latest=await read(employee.id,period);
 const matches=(x:PayrollRecord|null)=>!!x&&x.requestId===submitted.requestId&&x.revision===submitted.expectedRevision+1&&x.status===(approve?'APPROVED':'DRAFT')&&x.reason===submitted.reason&&x.baseSalaryMinor===expected.baseSalaryMinor&&x.additionalEarningsMinor===expected.additionalEarningsMinor&&x.deductionsMinor===expected.deductionsMinor&&samePayrollDeductionBreakdown(x.deductionBreakdown,breakdown)&&(x.commissionReview?.previewDigest??null)===(record?.commissionReview?.previewDigest??null);
 if(!matches(r)||!matches(latest)||r.id!==latest?.id)throw Error('UNCONFIRMED');
 accept(latest);setMessage(approve?'Payroll অনুমোদিত ও লক হয়েছে। Payment রেকর্ড করা হয়নি।':'Payroll draft সংরক্ষিত হয়েছে।');
 }catch{setError('ফল নিশ্চিত নয় অথবা revision বদলেছে। Load payroll করে যাচাই করুন; স্বয়ংক্রিয়ভাবে আবার Save করা হয়নি।');}
 finally{pending.current=false;setBusy(false);}
 }
 async function reopen(){
 if(pending.current||!record||record.status!=='APPROVED'||!canReopen||!correction||correctionReason.trim().length<8||!employee||!globalThis.crypto?.randomUUID)return;
 const old=record,submitted={employeeId:employee.id,period,approvedId:old.id,expectedRevision:old.revision,requestId:crypto.randomUUID(),reason:correctionReason.trim(),confirmedUnlinked:true};
 pending.current=true;setBusy(true);setLoaded(false);setCorrection(false);setError('');setMessage('');
 try{const ack=verify(await req<PayrollRecord>(base+'/correction',submitted),shopId,employee.id,period),latest=await read(employee.id,period);
 const valid=(r:PayrollRecord|null)=>!!r&&r.status==='DRAFT'&&r.correctsId===old.id&&r.revision===old.revision+1&&r.requestId===submitted.requestId&&r.reason===submitted.reason&&r.baseSalaryMinor===old.baseSalaryMinor&&r.additionalEarningsMinor===old.additionalEarningsMinor&&r.deductionsMinor===old.deductionsMinor&&samePayrollDeductionBreakdown(r.deductionBreakdown,old.deductionBreakdown)&&(r.commissionReview?.previewDigest??null)===(old.commissionReview?.previewDigest??null);
 if(!valid(ack)||!valid(latest)||ack.id!==latest?.id)throw Error('UNCONFIRMED');
 accept(latest);setCorrectionReason('');setMessage('Correction draft তৈরি হয়েছে। আগের অনুমোদন ইতিহাসে অক্ষত আছে।');
 }catch{setError('Correction নিশ্চিত হয়নি বা Payroll ইতিমধ্যে Expense-এর সঙ্গে যুক্ত। Reload করে যাচাই করুন।');}finally{pending.current=false;setBusy(false);}
 }
 return <section aria-label="Monthly payroll register">
 <h3>Monthly Payroll / মাসিক বেতন</h3><p>নির্বাচিত মাসের জন্য হাতে যাচাই করা মূল বেতন, অতিরিক্ত আয় ও কর্তন। Approval করলে ওই কর্মীর মাসটি অপরিবর্তনীয় হবে। স্বয়ংক্রিয় কর, হাজিরা কর্তন ও টাকা পাঠানো নেই। GL-এর জন্য আলাদা Owner review প্রয়োজন। অনুমোদিত বেতনের Expense ও payment record সংযুক্ত করা যাবে।</p>
 <button type="button" className="btn-secondary" disabled={busy} aria-expanded={open} onClick={()=>{reset();setOpen(v=>!v);}}>Monthly payroll register</button>
 {open&&<div><label>Payroll employee <select disabled={busy} value={employeeId} onChange={e=>{reset();setEmployeeId(e.target.value);}}><option value="">Select</option>{employees.filter(e=>e.shopId===shopId).map(e=><option key={e.id} value={e.id}>{e.name} ({e.status})</option>)}</select></label>
 <label>Payroll register month <input type="month" disabled={busy} value={period} onChange={e=>{reset();setPeriod(e.target.value);}}/></label>
 <button type="button" disabled={busy||!employee||!period} onClick={()=>void load()}>Load payroll</button>
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {loaded&&<><HrSalaryPlanPanel key={employeeId+':'+period} shopId={shopId} employeeId={employeeId} period={period} allowUse={record?.status!=='APPROVED'&&!busy&&!confirm} onUse={amount=>{setConfirm(false);setValues(v=>({...v,base:formatPayrollTaka(amount)}));}}/><HrPayrollHistory key={employeeId+':'+period+':'+(record?.revision??0)} shopId={shopId} employeeId={employeeId} period={period}/><p>Status: {record?.status??'NOT CREATED'} · Revision {record?.revision??0}</p>
 <fieldset disabled={busy||record?.status==='APPROVED'||confirm}>
 <legend>Reviewed monthly amounts (BDT)</legend>
 {record?.status!=='APPROVED'&&employee?.baseSalaryMinor!==undefined&&<button type="button" onClick={()=>setValues(v=>({...v,base:formatPayrollTaka(employee.baseSalaryMinor!)}))}>Use current base as suggestion</button>}
 {(['base','earnings','deductions'] as const).filter(k=>!classified||k!=='deductions').map(k=><label key={k}>{({base:'Reviewed base salary (৳)',earnings:'Monthly earnings (৳)',deductions:'Monthly deductions (৳)'})[k]} <input inputMode="decimal" value={values[k]} onChange={e=>{setConfirm(false);setValues(v=>({...v,[k]:e.target.value}));}}/></label>)}
 <label><input type="checkbox" checked={classified} disabled={!!record?.deductionBreakdown} onChange={e=>{setClassified(e.target.checked);setEmployerContribution('0');setParts({otherDeductionsMinor:values.deductions,taxWithholdingMinor:'0',statutoryDeductionMinor:'0',advanceRecoveryMinor:'0'});setConfirm(false);}}/> Classify reviewed deductions</label>
 {classified&&<>{payrollDeductionKeys.map(k=><label key={k}>{({otherDeductionsMinor:'Other deductions (৳)',taxWithholdingMinor:'Tax withholding (৳)',statutoryDeductionMinor:'Statutory contribution (৳)',advanceRecoveryMinor:'Advance recovery (৳)'})[k]} <input inputMode="decimal" value={parts[k]} onChange={e=>{setConfirm(false);setParts(v=>({...v,[k]:e.target.value}));}}/></label>)}<label>Employer contribution (৳; not deducted) <input inputMode="decimal" value={employerContribution} onChange={e=>{setConfirm(false);setEmployerContribution(e.target.value);}}/></label><HrReviewedDeductionEstimate period={period} onScheme={(employee,employer)=>{setConfirm(false);setEmployerContribution(formatPayrollTaka(employer));setParts(v=>({...v,statutoryDeductionMinor:formatPayrollTaka(employee)}));}} key={employeeId+':'+period+':'+(record?.revision??0)} onApply={(tax,statutory,employer)=>{setConfirm(false);setEmployerContribution(formatPayrollTaka(employer));setParts(v=>({...v,taxWithholdingMinor:formatPayrollTaka(tax),statutoryDeductionMinor:formatPayrollTaka(statutory)}));}}/><p>Manual reviewed amounts only. Tax remittance, statutory liabilities and advance balance are not verified. Classified liabilities cannot use net-only Expense posting.</p></>}
 </fieldset>
 {record?.commissionReview&&<p>Reviewed commission included in monthly earnings: ৳{formatPayrollTaka(commissionMinor)} · Eligible sales ৳{formatPayrollTaka(Number(record.commissionReview.eligibleMinor))}</p>}
 {record?.status==='DRAFT'&&unchanged&&!busy&&!confirm&&<HrStaffCommissionPanel key={record.id} shopId={shopId} draft={record} onApplied={()=>void load()}/>}
 {preview&&<p>Gross ৳{formatPayrollTaka(preview.grossMinor)} · Net ৳{formatPayrollTaka(preview.estimatedNetMinor)}</p>}
 {record?.status==='APPROVED'?<><p>Approved statement · See linked expense for payment status</p><button type="button" onClick={()=>{if(!printStatement(record,shopName))setError('Print window খুলতে অনুমতি দিন।');}}>Print approved statement</button>{canReopen?<><button type="button" onClick={()=>{setCorrection(v=>!v);setCorrectionReason('');}}>Correct unlinked payroll</button>{correction&&<fieldset disabled={busy}><legend>Reopen as correction draft</legend><p>আগের approval মুছে যাবে না। কোনো financial link থাকলে তার verified reversal সম্পন্ন থাকতে হবে। নতুন draft আবার অনুমোদন করতে হবে। পুরোনো approval থেকে Expense করা যাবে না।</p><label>Correction reason <input value={correctionReason} maxLength={300} onChange={e=>setCorrectionReason(e.target.value)}/></label><button type="button" disabled={correctionReason.trim().length<8} onClick={()=>void reopen()}>Confirm payroll correction</button><button type="button" onClick={()=>setCorrection(false)}>Back</button></fieldset>}</>:<p>Expense-linked Payroll সরাসরি সংশোধন করা যায় না; আর্থিক reversal প্রয়োজন।</p>}{hasPayrollLiabilityDeduction(record.deductionBreakdown)?<p role="status">Classified liabilities use the reviewed HR financial journal below, not net-only Expense.</p>:<HrPayrollExpensePanel key={record.id} shopId={shopId} record={record} onLinked={()=>{setCanReopen(false);setCorrection(false);}} onReversed={()=>setCanReopen(true)}/>}</>:<>
 <label>Payroll review reason <input disabled={busy||confirm} maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 <button type="button" disabled={busy||confirm||!preview||preview.additionalEarningsMinor<commissionMinor||!reason.trim()} onClick={()=>void save(false)}>Save payroll draft</button>
 <button type="button" disabled={busy||confirm||!unchanged||record?.status!=='DRAFT'||!reason.trim()} onClick={()=>setConfirm(true)}>Approve and lock</button>
 {confirm&&<div role="group" aria-label="Confirm payroll approval"><p>এই কর্মীর {period} মাসের সংরক্ষিত বেতন লক হবে; পুনরায় পরিবর্তন করা যাবে না।</p><button type="button" disabled={busy} onClick={()=>void save(true)}>Confirm approval</button><button type="button" onClick={()=>setConfirm(false)}>Back</button></div>}
 </>}
 <HrClassifiedFinancePanel key={employeeId+':'+(record?.id??'new')} shopId={shopId} employeeId={employeeId} payroll={record?.status==='APPROVED'&&hasPayrollLiabilityDeduction(record.deductionBreakdown)?{id:record.id,netMinor:record.netMinor,breakdown:record.deductionBreakdown!}:undefined} onAccrualStatus={active=>{if(record?.status==='APPROVED'&&hasPayrollLiabilityDeduction(record.deductionBreakdown))setCanReopen(!active);}}/>
 </>}
 </div>}
 <HrPayrollBatchPanel key={shopId} shopId={shopId}/>
 </section>;
}
