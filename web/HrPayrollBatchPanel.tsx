import React,{useRef,useState} from 'react';
import {buildPayrollPreview,formatPayrollTaka,parsePayrollTaka,samePayrollDeductionBreakdown,type PayrollDeductionBreakdown} from '../shared/hr-payroll-preview.ts';
import {validCommissionReview,type StaffCommissionReview} from './HrStaffCommissionPanel.js';
type RecordRow={id:string;shopId:string;employeeId:string;period:string;revision:number;requestId:string;status:'DRAFT'|'APPROVED';baseSalaryMinor:number;additionalEarningsMinor:number;deductionsMinor:number;grossMinor:number;netMinor:number;reason:string;commissionReview?:StaffCommissionReview|null;deductionBreakdown?:PayrollDeductionBreakdown|null};
type MonthRow={employeeId:string;employeeName:string;employeeStatus:string;joinDate:string;currentBaseMinor:number|null;effectiveBaseMinor?:number|null;salaryEffectiveMonth?:string|null;record:RecordRow|null};
type Page={shopId:string;period:string;rows:MonthRow[];nextEmployeeId:string|null};
type Edit={selected:boolean;base:string;earnings:string;deductions:string};
const money=(v:number)=>formatPayrollTaka(v);
function validate(r:RecordRow,shopId:string,period:string,employeeId:string){
 if(!r||r.shopId!==shopId||r.period!==period||r.employeeId!==employeeId||!Number.isSafeInteger(r.revision)||r.revision<1||!['DRAFT','APPROVED'].includes(r.status)||!r.id||!r.requestId)throw Error('BAD_PAYROLL_ROW');
 const p=buildPayrollPreview({period,baseSalaryMinor:r.baseSalaryMinor,additionalEarningsMinor:r.additionalEarningsMinor,deductionsMinor:r.deductionsMinor});
 if(r.commissionReview&&(!validCommissionReview(r.commissionReview,shopId,employeeId,period)||Number(r.commissionReview.commissionMinor)>r.additionalEarningsMinor))throw Error('BAD_COMMISSION');
 if(p.grossMinor!==r.grossMinor||p.estimatedNetMinor!==r.netMinor)throw Error('BAD_PAYROLL_TOTAL');
 return r;
}
async function req<T>(url:string,body?:unknown):Promise<T>{
 const r=await fetch(url,{method:body===undefined?'GET':'PUT',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!r.ok)throw Error('HTTP_'+r.status);return r.json() as Promise<T>;
}
export function HrPayrollBatchPanel({shopId}:{shopId:string}){
 const [open,setOpen]=useState(false),[period,setPeriod]=useState(''),[page,setPage]=useState<Page|null>(null),[cursor,setCursor]=useState<string|null>(null),[edits,setEdits]=useState<Record<string,Edit>>({}),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[mode,setMode]=useState<'DRAFT'|'APPROVE'>('DRAFT'),[confirm,setConfirm]=useState(false);
 const running=useRef(false);
 const base='/api/shops/'+encodeURIComponent(shopId)+'/hr/payroll';
 function reset(){setPage(null);setEdits({});setConfirm(false);setMessage('');setError('');setReason('');}
 async function read(after:string|null){
  const data=await req<Page>(base+'/month?period='+encodeURIComponent(period)+(after?'&afterEmployeeId='+encodeURIComponent(after):''));
  if(!data||data.shopId!==shopId||data.period!==period||!Array.isArray(data.rows)||data.rows.length>50||new Set(data.rows.map(r=>r.employeeId)).size!==data.rows.length||data.nextEmployeeId!==null&&data.nextEmployeeId!==data.rows.at(-1)?.employeeId)throw Error('BAD_PAGE');
  for(const row of data.rows){if(row.record)validate(row.record,shopId,period,row.employeeId);if(row.effectiveBaseMinor!=null&&(!Number.isSafeInteger(row.effectiveBaseMinor)||row.effectiveBaseMinor<0||row.effectiveBaseMinor>1000000000000||!row.salaryEffectiveMonth||!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.salaryEffectiveMonth)||row.salaryEffectiveMonth>period))throw Error('BAD_EFFECTIVE_SALARY');}
  return data;
 }
 function accept(data:Page){
  setPage(data);setEdits(Object.fromEntries(data.rows.map(r=>[r.employeeId,{selected:false,base:r.record?money(r.record.baseSalaryMinor):'',earnings:r.record?money(r.record.additionalEarningsMinor):'0',deductions:r.record?money(r.record.deductionsMinor):'0'}])));
 }
 async function load(after:string|null){
  if(running.current||!period)return;
  running.current=true;setBusy(true);reset();setCursor(after);
  try{accept(await read(after));}catch{setError('মাসিক Payroll তালিকা লোড হয়নি।');}finally{running.current=false;setBusy(false);}
 }
 const selected=(page?.rows??[]).filter(r=>edits[r.employeeId]?.selected);
 function preview(r:MonthRow){try{const e=edits[r.employeeId];if(!e)return null;return mode==='APPROVE'&&r.record?buildPayrollPreview({period,baseSalaryMinor:r.record.baseSalaryMinor,additionalEarningsMinor:r.record.additionalEarningsMinor,deductionsMinor:r.record.deductionsMinor}):buildPayrollPreview({period,baseSalaryMinor:parsePayrollTaka(e.base),additionalEarningsMinor:parsePayrollTaka(e.earnings),deductionsMinor:parsePayrollTaka(e.deductions)});}catch{return null;}}
 const valid=selected.length>0&&selected.every(r=>r.record?.status!=='APPROVED'&&(mode==='DRAFT'||r.record?.status==='DRAFT')&&preview(r)!==null&&preview(r)!.additionalEarningsMinor>=Number(r.record?.commissionReview?.commissionMinor??0)&&(!r.record?.deductionBreakdown||preview(r)!.deductionsMinor===r.record.deductionsMinor))&&!!reason.trim();
 const total=selected.reduce((n,r)=>n+(preview(r)?.estimatedNetMinor??0),0);
 function update(id:string,patch:Partial<Edit>){setEdits(v=>({...v,[id]:{...v[id],...patch}}));setConfirm(false);}
 function changeMode(next:'DRAFT'|'APPROVE'){setMode(next);setConfirm(false);if(page)accept(page);}
 async function save(){
  if(running.current||!valid||!confirm||!globalThis.crypto?.randomUUID)return;
  const items=selected.map(r=>{const p=preview(r)!;return {employeeId:r.employeeId,period,requestId:crypto.randomUUID(),expectedRevision:r.record?.revision??0,reason:reason.trim(),...(mode==='DRAFT'?{baseSalaryMinor:p.baseSalaryMinor,additionalEarningsMinor:p.additionalEarningsMinor,deductionsMinor:p.deductionsMinor}:{})};});
  const expected=new Map(selected.map(r=>[r.employeeId,preview(r)!]));const expectedBreakdowns=new Map(selected.map(r=>[r.employeeId,r.record?.deductionBreakdown??null]));
  running.current=true;setBusy(true);setConfirm(false);setError('');setMessage('');
  try{
   const ack=await req<{shopId:string;period:string;mode:string;records:RecordRow[]}>(base+'/batch',{mode,period,items});
   if(ack.shopId!==shopId||ack.period!==period||ack.mode!==mode||!Array.isArray(ack.records)||ack.records.length!==items.length)throw Error('BAD_ACK');
   const matches=(r:RecordRow|undefined,i:typeof items[number])=>{if(!r)return false;validate(r,shopId,period,i.employeeId);const p=expected.get(i.employeeId)!;return samePayrollDeductionBreakdown(r.deductionBreakdown,expectedBreakdowns.get(i.employeeId))&& r.requestId===i.requestId&&r.revision===i.expectedRevision+1&&r.status===(mode==='DRAFT'?'DRAFT':'APPROVED')&&r.reason===i.reason&&r.baseSalaryMinor===p.baseSalaryMinor&&r.additionalEarningsMinor===p.additionalEarningsMinor&&r.deductionsMinor===p.deductionsMinor&&(r.commissionReview?.previewDigest??null)===(selected.find(x=>x.employeeId===i.employeeId)?.record?.commissionReview?.previewDigest??null);};
   const fresh=await read(cursor);
   for(const i of items){const a=ack.records.find(r=>r.employeeId===i.employeeId),b=fresh.rows.find(r=>r.employeeId===i.employeeId)?.record??undefined;if(!matches(a,i)||!matches(b,i)||a!.id!==b!.id)throw Error('UNCONFIRMED');}
   accept(fresh);setReason('');setMessage(items.length+' জন কর্মীর Payroll '+(mode==='DRAFT'?'Draft সংরক্ষিত হয়েছে।':'অনুমোদিত ও লক হয়েছে। Payment করা হয়নি।'));
  }catch{setPage(null);setEdits({});setError('Batch ফল নিশ্চিত নয় বা কোনো revision বদলেছে। Reload করে যাচাই করুন; স্বয়ংক্রিয় পুনরায় Save হয়নি।');}
  finally{running.current=false;setBusy(false);}
 }
 return <section aria-label="Bulk monthly payroll"><h3>Bulk Payroll / একসঙ্গে মাসিক বেতন</h3>
 <p>একবারে সর্বোচ্চ ৫০ জন। প্রতিটি অঙ্ক যাচাই করুন। Batch-এর যেকোনো revision ভুল হলে পুরো transaction বাতিল হবে। নির্বাচিত মাসের effective salary থাকলে তা ব্যবহার করুন। বর্তমান salary কেবল suggestion; historical salary নয়।</p>
 <button type="button" disabled={busy} aria-expanded={open} onClick={()=>{reset();setOpen(v=>!v);}}>Bulk payroll</button>
 {open&&<><label>Bulk payroll month <input type="month" disabled={busy} value={period} onChange={e=>{reset();setPeriod(e.target.value);setCursor(null);}}/></label>
 <button type="button" disabled={busy||!period} onClick={()=>void load(null)}>Load payroll month</button>
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {page&&<><fieldset disabled={busy||confirm}><legend>Batch action</legend>
 <label><input type="radio" name="bulk-payroll-mode" checked={mode==='DRAFT'} onChange={()=>changeMode('DRAFT')}/>Save reviewed drafts</label>
 <label><input type="radio" name="bulk-payroll-mode" checked={mode==='APPROVE'} onChange={()=>changeMode('APPROVE')}/>Approve saved drafts</label>
 {mode==='APPROVE'&&<button type="button" onClick={()=>setEdits(v=>Object.fromEntries(Object.entries(v).map(([id,e])=>[id,{...e,selected:page.rows.find(r=>r.employeeId===id)?.record?.status==='DRAFT'}])))}>Select all drafts on this page</button>}
 <div style={{overflowX:'auto'}}><table><thead><tr><th>Select</th><th>Employee</th><th>Status</th><th>Base (BDT)</th><th>Earnings</th><th>Deductions</th><th>Net</th></tr></thead><tbody>
 {page.rows.map(r=>{const e=edits[r.employeeId];const p=preview(r);const disabled=r.record?.status==='APPROVED'||(mode==='APPROVE'&&r.record?.status!=='DRAFT');return <tr key={r.employeeId}><td><input aria-label={'Select '+r.employeeName} type="checkbox" checked={e?.selected??false} disabled={disabled} onChange={x=>update(r.employeeId,{selected:x.target.checked})}/></td><td>{r.employeeName} ({r.employeeStatus})</td><td>{r.record?.status??'NOT CREATED'} · {r.record?.revision??0}{r.record?.commissionReview&&<p>Commission ৳{money(Number(r.record.commissionReview.commissionMinor))} included</p>}</td>
 {(['base','earnings','deductions'] as const).map(k=><td key={k}><input aria-label={r.employeeName+' '+k} style={{width:105}} inputMode="decimal" value={e?.[k]??''} disabled={disabled||mode==='APPROVE'} onChange={x=>update(r.employeeId,{[k]:x.target.value})}/>{k==='base'&&mode==='DRAFT'&&!disabled&&r.effectiveBaseMinor!=null&&<button type="button" onClick={()=>update(r.employeeId,{base:money(r.effectiveBaseMinor!)})}>Use effective ({r.salaryEffectiveMonth})</button>}{k==='base'&&mode==='DRAFT'&&!disabled&&r.currentBaseMinor!==null&&<button type="button" onClick={()=>update(r.employeeId,{base:money(r.currentBaseMinor!)})}>Use current</button>}</td>)}
 <td>{p?money(p.estimatedNetMinor):'Review required'}</td></tr>;})}
 </tbody></table></div>
 <label>Batch review reason <input value={reason} maxLength={300} onChange={e=>{setReason(e.target.value);setConfirm(false);}}/></label></fieldset>
 <p>Selected {selected.length} · Net ৳{money(total)} · Page records {page.rows.length}</p>
 <button type="button" disabled={busy||confirm||!valid} onClick={()=>setConfirm(true)}>Review batch</button>
 {confirm&&<div role="group" aria-label="Confirm payroll batch"><p>{selected.length} জনের {mode==='DRAFT'?'Draft':'চূড়ান্ত Approval'} এক transaction-এ সংরক্ষিত হবে।</p><button type="button" disabled={busy||!valid} onClick={()=>void save()}>Confirm batch</button><button type="button" onClick={()=>setConfirm(false)}>Cancel review</button></div>}
 <button type="button" disabled={busy||confirm||cursor===null} onClick={()=>void load(null)}>First page</button>
 <button type="button" disabled={busy||confirm||!page.nextEmployeeId} onClick={()=>void load(page.nextEmployeeId)}>Next page</button>
 </>}
 </>}
 </section>;
}
