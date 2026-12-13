import {HrLegacyPayrollReversal} from './HrLegacyPayrollReversal.js';
import React,{useRef,useState} from 'react';
import {formatPayrollTaka,parsePayrollTaka} from '../shared/hr-payroll-preview.ts';
import {HrPayrollGlPanel} from './HrPayrollGlPanel.js';
import type {ExpenseDetailResponse,ExpenseCategoryDto,ExpensePaymentMethod} from '../shared/expense-contract.js';
type Approved={id:string;employeeId:string;period:string;grossMinor:number;netMinor:number;deductionsMinor:number};
type Link=ExpenseDetailResponse&{reversed?:boolean;deductionTreatment:'NONE'|'NON_PAYABLE_REDUCTION';reviewReason:string};
type Candidate={id:string;title:string;spentOn:string;paidMinor:number;categoryId:string};
type Snapshot={shopId:string;payrollId:string;employeeId:string;period:string;netMinor:number;grossMinor:number;deductionsMinor:number;link:Link|null;canLink:boolean;categories:ExpenseCategoryDto[];candidates:Candidate[];candidatesTruncated:boolean;glCertified:false;glBlocker:string};
const money=(n:number)=>'৳'+formatPayrollTaka(n);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
async function req<T>(url:string,body?:unknown):Promise<T>{
 const r=await fetch(url,{method:body===undefined?'GET':'PUT',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!r.ok){const j=await r.json().catch(()=>null);throw Error(typeof j?.code==='string'?j.code:'HTTP_'+r.status);}
 return r.json() as Promise<T>;
}
export function HrPayrollExpensePanel({shopId,record,onLinked,onReversed}:{shopId:string;record:Approved;onLinked?:()=>void;onReversed?:()=>void}){
 const base='/api/shops/'+encodeURIComponent(shopId)+'/hr/payroll/expense';
 const [open,setOpen]=useState(false),[snapshot,setSnapshot]=useState<Snapshot|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [category,setCategory]=useState(''),[spentOn,setSpentOn]=useState(record.period+'-01'),[existing,setExisting]=useState(''),[reason,setReason]=useState(''),[classified,setClassified]=useState(false),[confirmed,setConfirmed]=useState(false);
 const [payAmount,setPayAmount]=useState(''),[paidOn,setPaidOn]=useState(today),[method,setMethod]=useState<ExpensePaymentMethod>('CASH'),[reference,setReference]=useState(''),[paidConfirmed,setPaidConfirmed]=useState(false);
 const running=useRef(false);
 function check(s:Snapshot){
  if(!s||s.shopId!==shopId||s.payrollId!==record.id||s.employeeId!==record.employeeId||s.period!==record.period||s.netMinor!==record.netMinor||s.grossMinor!==record.grossMinor||s.deductionsMinor!==record.deductionsMinor||s.glCertified!==false||!Array.isArray(s.categories)||!Array.isArray(s.candidates)||s.link===undefined)throw Error('INVALID_PAYROLL_EXPENSE');
  if(s.link){const e=s.link.expense;if(!e||e.amountMinor!==record.netMinor||e.status!=='ACTIVE'||!Number.isSafeInteger(e.paidMinor)||e.paidMinor<0||e.paidMinor>e.amountMinor||e.dueMinor!==e.amountMinor-e.paidMinor||!Array.isArray(s.link.payments)||s.link.payments.some(p=>p.expenseId!==e.id||!Number.isSafeInteger(p.amountMinor)||p.amountMinor<=0)||s.link.payments.reduce((n,p)=>n+p.amountMinor,0)!==e.paidMinor)throw Error('INVALID_PAYMENT_EVIDENCE');}
  return s;
 }
 async function read(){return check(await req<Snapshot>(base+'?payrollId='+encodeURIComponent(record.id)));}
 function accept(s:Snapshot){if(s.link?.reversed)onReversed?.();else if(s.link)onLinked?.();setSnapshot(s);setConfirmed(false);setPaidConfirmed(false);setPayAmount(s.link?formatPayrollTaka(s.link.expense.dueMinor):'');}
 async function refresh(){if(running.current)return;running.current=true;setBusy(true);setSnapshot(null);setError('');setMessage('');try{accept(await read());}catch{setError('Payroll expense তথ্য লোড করা যায়নি।');}finally{running.current=false;setBusy(false);}}
 async function mutate(mode:'CREATE'|'LINK_EXISTING'|'PAY'){
  if(running.current||!snapshot)return;
  if(!globalThis.crypto?.randomUUID){setError('Request ID unavailable');return;}
  const before=snapshot,requestId=crypto.randomUUID();let body:unknown;
  if(mode==='PAY'){
   if(!before.link||before.link.reversed||!paidConfirmed)return;
   let amountMinor:number;try{amountMinor=parsePayrollTaka(payAmount);}catch{setError('সঠিক টাকার অঙ্ক লিখুন।');return;}
   if(amountMinor<=0||amountMinor>before.link.expense.dueMinor){setError('বকেয়ার বেশি বা শূন্য payment নয়।');return;}
   body={payrollId:record.id,requestId,expectedPaidMinor:before.link.expense.paidMinor,confirmedExternalPayment:true,payment:{amountMinor,method,paidOn,reference:reference.trim()||null}};
  }else{
   if(before.link||!before.canLink||!confirmed||reason.trim().length<8||(record.deductionsMinor>0&&!classified))return;
   const common={payrollId:record.id,requestId,reviewReason:reason.trim(),deductionTreatment:record.deductionsMinor===0?'NONE':'NON_PAYABLE_REDUCTION'};
   body=mode==='CREATE'?{...common,mode,categoryId:category,spentOn,confirmedNoExistingExpense:true}:{...common,mode,expenseId:existing,confirmedExistingExpense:true};
  }
  running.current=true;setBusy(true);setSnapshot(null);setError('');setMessage('');
  try{
   const ack=await req<{payrollId:string;expenseId:string;paymentId?:string;snapshot:Snapshot}>(base+(mode==='PAY'?'/payment':''),body);
   const after=check(ack.snapshot),fresh=await read();
   if(ack.payrollId!==record.id||!after.link||after.link.expense.id!==ack.expenseId||!fresh.link||fresh.link.expense.id!==ack.expenseId)throw Error('UNCONFIRMED');
   if(mode==='LINK_EXISTING'&&ack.expenseId!==existing)throw Error('UNCONFIRMED');
   if(mode!=='PAY'&&(after.link.reviewReason!==reason.trim()||after.link.deductionTreatment!==(record.deductionsMinor===0?'NONE':'NON_PAYABLE_REDUCTION')||(mode==='CREATE'&&(after.link.expense.categoryId!==category||after.link.expense.spentOn!==spentOn))))throw Error('UNCONFIRMED');
   if(mode==='PAY'){
    const expected=parsePayrollTaka(payAmount);
    const matches=(l:Link)=>l.payments.some(p=>p.id===ack.paymentId&&p.amountMinor===expected&&p.method===method&&p.paidOn===paidOn&&p.reference===(reference.trim()||null));
    if(!ack.paymentId||ack.expenseId!==before.link?.expense.id||after.link.expense.paidMinor!==(before.link?.expense.paidMinor??0)+expected||fresh.link.expense.paidMinor<after.link.expense.paidMinor||!matches(after.link)||!matches(fresh.link))throw Error('UNCONFIRMED');
   }
   accept(fresh);setReason('');setReference('');setMessage(mode==='PAY'?'Payment record সংরক্ষিত হয়েছে। টাকা পাঠানো হয়নি।':'Canonical expense সংযুক্ত হয়েছে।');
  }catch(e){setError('ফল নিশ্চিত নয় অথবা অনুরোধ প্রত্যাখ্যাত। Refresh করে বর্তমান রেকর্ড যাচাই করুন; স্বয়ংক্রিয়ভাবে আবার Save হয়নি। '+(e instanceof Error?e.message:''));}
  finally{running.current=false;setBusy(false);}
 }
 const link=snapshot?.link;
 return <section aria-label="Payroll expense and payment"><h4>Salary Expense &amp; Payment</h4>
 <p>অনুমোদিত বেতনকে বিদ্যমান Expense Management-এর সঙ্গে যুক্ত করুন। Payment শুধু ইতিমধ্যে দেওয়া টাকার রেকর্ড; এখানে টাকা পাঠানো হয় না। GL journal-এর জন্য পৃথক Owner review প্রয়োজন।</p>
 <button type="button" disabled={busy} aria-expanded={open} onClick={()=>{setOpen(v=>!v);if(!open)void refresh();}}>Salary expense &amp; payment</button>
 {open&&<div><button type="button" disabled={busy} onClick={()=>void refresh()}>Refresh payment status</button>
 {busy&&<p role="status">লোড হচ্ছে…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {snapshot&&<><p>Approved net: {money(snapshot.netMinor)} · GL: Separate journal review</p>
 {link?<><p>Expense: {link.expense.title} · {link.expense.spentOn}</p><p>Payment history: {link.reversed?'REVERSED':link.expense.paymentStatus} · {link.reversed?'Historically paid':'Paid'} {money(link.expense.paidMinor)} · {link.reversed?'Current due (closed)':'Due'} {money(link.reversed?0:link.expense.dueMinor)}</p>
 <div style={{overflowX:'auto'}}><table><thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Reference</th></tr></thead><tbody>{link.payments.map(p=><tr key={p.id}><td>{p.paidOn}</td><td>{p.method}</td><td>{money(p.amountMinor)}</td><td>{p.reference??'—'}</td></tr>)}</tbody></table></div>
 {!link.reversed&&link.expense.dueMinor>0&&<fieldset disabled={busy}><legend>Record completed external payment</legend>
 <label>Payment amount (৳) <input inputMode="decimal" value={payAmount} onChange={e=>{setPaidConfirmed(false);setPayAmount(e.target.value);}}/></label>
 <label>Paid date <input type="date" min={link.expense.spentOn} max={today()} value={paidOn} onChange={e=>{setPaidConfirmed(false);setPaidOn(e.target.value);}}/></label>
 <label>Payment method <select value={method} onChange={e=>{setPaidConfirmed(false);setMethod(e.target.value as ExpensePaymentMethod);}}><option value="CASH">Cash</option><option value="MANUAL_BANK">Bank (manual)</option><option value="MANUAL_MOBILE">Mobile (manual)</option></select></label>
 <label>Payment reference <input maxLength={160} value={reference} onChange={e=>{setPaidConfirmed(false);setReference(e.target.value);}}/></label>
 <label><input type="checkbox" checked={paidConfirmed} onChange={e=>setPaidConfirmed(e.target.checked)}/> নিশ্চিত করছি টাকা ইতিমধ্যে দেওয়া হয়েছে।</label>
 <button type="button" disabled={!paidConfirmed||(method!=='CASH'&&!reference.trim())} onClick={()=>void mutate('PAY')}>Record salary payment</button>
 </fieldset>}{!link.reversed&&<HrPayrollGlPanel key={link.expense.id} shopId={shopId} payrollId={record.id} expenseId={link.expense.id} expenseDay={link.expense.spentOn} expenseAmountMinor={link.expense.amountMinor} payments={link.payments}/>}<HrLegacyPayrollReversal shopId={shopId} payrollId={record.id} expenseId={link.expense.id} expenseMinor={link.expense.amountMinor} payments={link.payments} reversed={!!link.reversed} onReversed={()=>{onReversed?.();void refresh();}}/></>:snapshot.canLink?<fieldset disabled={busy}><legend>Link one canonical expense</legend>
 {record.deductionsMinor>0&&<label><input type="checkbox" checked={classified} onChange={e=>{setConfirmed(false);setClassified(e.target.checked);}}/> সব কর্তন বেতন ব্যয় কমায়; কোনো tax withholding, advance recovery বা অন্য payable নেই। অন্যথায় এখানে link করবেন না।</label>}
 {snapshot.candidates.length>0?<><p>মিলে যাওয়া Expense পাওয়া গেছে; নতুন Expense তৈরি করবেন না।</p><label>Existing expense <select value={existing} onChange={e=>{setConfirmed(false);setExisting(e.target.value);}}><option value="">Select</option>{snapshot.candidates.map(c=><option key={c.id} value={c.id}>{c.title} · {c.spentOn} · Paid {money(c.paidMinor)}</option>)}</select></label>{snapshot.candidatesTruncated&&<p>প্রথম ৫০টি ফল দেখানো হচ্ছে।</p>}</>:<>
 <label>Expense category <select value={category} onChange={e=>{setConfirmed(false);setCategory(e.target.value);}}><option value="">Select</option>{snapshot.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
 {snapshot.categories.length===0&&<p>Expense Management থেকে একটি salary category তৈরি করুন।</p>}
 <label>Expense date <input type="date" value={spentOn} max={today()} onChange={e=>{setConfirmed(false);setSpentOn(e.target.value);}}/></label></>}
 <label>Accounting review reason <input maxLength={300} value={reason} onChange={e=>{setConfirmed(false);setReason(e.target.value);}}/></label>
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{snapshot.candidates.length?'নির্বাচিত Expense এই Payroll-এরই।':'আগে এই বেতন অন্য Expense-এ রেকর্ড করা হয়নি।'}</label>
 <button type="button" disabled={!confirmed||reason.trim().length<8||(record.deductionsMinor>0&&!classified)||(snapshot.candidates.length?!existing:!category||spentOn.slice(0,7)!==record.period||spentOn>today())} onClick={()=>void mutate(snapshot.candidates.length?'LINK_EXISTING':'CREATE')}>{snapshot.candidates.length?'Link existing expense':'Create salary expense'}</button>
 </fieldset>:<p>শূন্য বা Expense সীমার বাইরের net amount-এর জন্য নতুন Expense করা যাবে না।</p>}
 </>}
 </div>}
 </section>;
}
