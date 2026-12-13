import React,{useRef,useState} from 'react';
import {formatPayrollTaka} from '../shared/hr-payroll-preview.ts';
type Payment={id:string;amountMinor:number;method:string;paidOn:string;reference?:string|null};
type Source={journalId:string;receiptDigest:string;amountMinor:string};
type Review={shopId:string;payrollId:string;expenseId:string;effectiveDay:string;amountMinor:string;returnedMinor:string;returns:{paymentId:string;amountMinor:string;method:string;reference:string}[];sources:Source[];reviewDigest:string;moneyMovement:false};
type Receipt={shopId:string;payrollId:string;requestId:string;journals:{journalId:string;originalJournalId:string;receiptDigest:string}[];moneyMovement:false};
const digest=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const money=(x:string|number)=>'৳'+formatPayrollTaka(Number(x));
async function request<T>(url:string,method='GET',body?:unknown):Promise<T>{const r=await fetch(url,{method,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!r.ok)throw Error('HTTP_'+r.status);return r.json() as Promise<T>;}
export function HrLegacyPayrollReversal({shopId,payrollId,expenseId,expenseMinor,payments,reversed,onReversed}:{shopId:string;payrollId:string;expenseId:string;expenseMinor:number;payments:Payment[];reversed:boolean;onReversed:()=>void}){
 const [open,setOpen]=useState(false),[day,setDay]=useState(''),[refs,setRefs]=useState<Record<string,string>>({}),[review,setReview]=useState<Review|null>(null),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');const run=useRef(false);
 const base='/api/shops/'+encodeURIComponent(shopId)+'/hr/payroll/legacy-reversal';
 const amount=payments.reduce((n,p)=>n+BigInt(p.amountMinor),0n);
 function reset(){setReview(null);setReason('');setConfirmed(false);setError('');}
 const valid=!!day&&payments.length<=100&&payments.every(p=>refs[p.id]?.trim()&&refs[p.id].trim()!==p.reference);
 function command(){return {payrollId,effectiveDay:day,returns:payments.map(p=>({paymentId:p.id,method:p.method,amountMinor:String(p.amountMinor),reference:refs[p.id].trim()}))};}
 async function prepare(){if(run.current||!valid)return;run.current=true;setBusy(true);reset();try{const c=command(),r=await request<Review>(base+'/review','POST',c);
 if(r.shopId!==shopId||r.payrollId!==payrollId||r.expenseId!==expenseId||r.effectiveDay!==day||r.amountMinor!==String(expenseMinor)||r.returnedMinor!==amount.toString()||r.moneyMovement!==false||!digest(r.reviewDigest)||!Array.isArray(r.sources)||r.sources.length!==payments.length+1||r.sources.some(s=>!s.journalId||!digest(s.receiptDigest)||!/^[1-9]\d*$/.test(s.amountMinor))||new Set(r.sources.map(s=>s.journalId)).size!==r.sources.length||r.sources.reduce((n,s)=>n+BigInt(s.amountMinor),0n)!==BigInt(expenseMinor)+amount||!Array.isArray(r.returns)||r.returns.length!==c.returns.length||c.returns.some(p=>!r.returns.some(x=>x.paymentId===p.paymentId&&x.method===p.method&&x.amountMinor===p.amountMinor&&x.reference===p.reference)))throw Error('INVALID_REVIEW');setReview(r);
 }catch{setError('Review পাওয়া যায়নি। মূল Salary ও সব Payment journal post করা থাকতে হবে, এবং actual return evidence মিলতে হবে।');}finally{run.current=false;setBusy(false);}}
 async function post(){if(run.current||!review||!confirmed||reason.trim().length<8||!globalThis.crypto?.randomUUID)return;const r=review,id=crypto.randomUUID();run.current=true;setBusy(true);setReview(null);setError('');
 try{const ack=await request<Receipt>(base,'PUT',{...command(),requestId:id,reviewDigest:r.reviewDigest,reason:reason.trim(),confirmedActualReturn:true});
 const fresh=await request<Receipt&{reversed:boolean}>(base+'?payrollId='+encodeURIComponent(payrollId));
 const check=(x:Receipt)=>x.shopId===shopId&&x.payrollId===payrollId&&x.requestId===id&&x.moneyMovement===false&&Array.isArray(x.journals)&&x.journals.length===r.sources.length&&r.sources.every(s=>x.journals.some(j=>j.originalJournalId===s.journalId&&j.journalId&&digest(j.receiptDigest)));
 if(!check(ack)||!check(fresh)||fresh.reversed!==true||ack.journals.some(j=>!fresh.journals.some(k=>k.journalId===j.journalId&&k.receiptDigest===j.receiptDigest)))throw Error('UNCONFIRMED');onReversed();
 }catch{setError('ফল নিশ্চিত নয়। Payroll refresh করে দেখুন; পুনরায় স্বয়ংক্রিয়ভাবে post করা হয়নি।');}finally{run.current=false;setBusy(false);}}
 if(reversed)return <p role="status">Financial reversal recorded. মূল Expense ও Payment history অপরিবর্তিত। এখন নতুন correction draft করা যাবে।</p>;
 return <section aria-label="Linked payroll financial reversal"><button type="button" disabled={busy} onClick={()=>{setOpen(v=>!v);reset();}}>Review linked payroll reversal</button>{open&&<><p>সম্পূর্ণ বেতন ব্যয় {money(expenseMinor)} বাতিল হবে; বাস্তবে ফেরত পাওয়া টাকা {money(amount.toString())}। কোনো অর্থ এখানে স্থানান্তর করা হয় না।</p>
 {error&&<p role="alert">{error}</p>}<fieldset disabled={busy||!!review}><label>Reversal date <input type="date" value={day} onChange={e=>{setDay(e.target.value);reset();}}/></label>
 {payments.map(p=><label key={p.id}>{p.paidOn} · {p.method} · {money(p.amountMinor)} — Return receipt reference <input aria-label={'Return receipt '+p.id} maxLength={160} value={refs[p.id]??''} onChange={e=>{setRefs(v=>({...v,[p.id]:e.target.value}));reset();}}/></label>)}
 <button type="button" disabled={!valid} onClick={()=>void prepare()}>Review original journals</button></fieldset>
 {review&&<fieldset disabled={busy}><p>{review.sources.length} original journals verified. Expense reversal {money(review.amountMinor)}, returned cash {money(review.returnedMinor)}.</p><label>Reversal reason <input maxLength={300} value={reason} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> সব মূল payment বাস্তবে ফেরত পাওয়া গেছে (অপরিশোধিত হলে কোনো ফেরত প্রয়োজন নেই) এবং উৎস যাচাই করেছি।</label><button type="button" disabled={!confirmed||reason.trim().length<8} onClick={()=>void post()}>Confirm linked payroll reversal</button><button type="button" onClick={reset}>Cancel review</button></fieldset>}</>}</section>;
}
