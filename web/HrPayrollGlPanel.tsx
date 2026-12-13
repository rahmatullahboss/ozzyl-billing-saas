import React,{useRef,useState} from 'react';
import {formatPayrollTaka} from '../shared/hr-payroll-preview.ts';
type Payment={id:string;amountMinor:number;paidOn:string;method:string;reference?:string|null};
type Line={accountId:string|null;accountRevision:string|null;accountCode:string|null;accountName:string|null;accountKind:string|null;side:'DEBIT'|'CREDIT';amountMinor:string};
type Review={shopId:string;payrollId:string;expenseId:string;paymentId:string|null;sourceKind:string;sourceId:string;effectiveDay:string;amountMinor:string;sourceDigest:string;status:'READY'|'POSTED'|'BLOCKED';blockers:string[];lines?:Line[];reviewDigest?:string;journalId?:string;receiptDigest?:string;requestId?:string;openingDate?:string|null;glCertified:false;moneyMovement:false};
const blockers:Record<string,string>={ACCOUNT_MAPPING_REQUIRED:'Accounting Settings-এ Salary Expense, Salary Payable ও payment clearing accounts নির্বাচন করুন।',ACCOUNT_MAPPING_STALE_OR_INVALID:'Account Mapping পুনরায় যাচাই করুন।',FISCAL_POLICY_REQUIRED:'Fiscal Calendar নির্ধারণ করুন।',ACCOUNTING_PERIOD_NOT_OPEN:'সংশ্লিষ্ট Accounting Period OPEN থাকতে হবে।',OPENING_CUTOFF_REQUIRED:'Opening Balance Draft-এ accounting শুরুর তারিখ নির্ধারণ করুন।',BEFORE_OPENING_CUTOFF:'এই উৎস Opening Cutoff-এর আগের; historical reconciliation প্রয়োজন।',ORIGINAL_SALARY_JOURNAL_REQUIRED:'প্রথমে Salary Expense journal post করুন।',ORIGINAL_SALARY_ACCOUNT_MISMATCH:'মূল Salary Payable journal যাচাই প্রয়োজন।',JOURNAL_EVIDENCE_CONFLICT:'Journal source বা receipt-এর অমিল; posting বন্ধ।',FUTURE_DATE:'ভবিষ্যৎ তারিখে posting করা যাবে না।'};
const money=(v:string|number)=>'৳'+formatPayrollTaka(Number(v));
const digest=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
async function req<T>(url:string,body?:unknown):Promise<T>{const r=await fetch(url,{method:body===undefined?'GET':'PUT',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!r.ok)throw Error('HTTP_'+r.status);return r.json() as Promise<T>;}
export function HrPayrollGlPanel({shopId,payrollId,expenseId,expenseDay,expenseAmountMinor,payments}:{shopId:string;payrollId:string;expenseId:string;expenseDay:string;expenseAmountMinor:number;payments:readonly Payment[]}){
 const [open,setOpen]=useState(false),[paymentId,setPaymentId]=useState(''),[review,setReview]=useState<Review|null>(null),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const running=useRef(false),base='/api/shops/'+encodeURIComponent(shopId)+'/hr/payroll/gl';
 function check(r:Review,id:string){
  const p=payments.find(x=>x.id===id),amount=id?p?.amountMinor:expenseAmountMinor,day=id?p?.paidOn:expenseDay;
  if(!r||r.shopId!==shopId||r.payrollId!==payrollId||r.expenseId!==expenseId||r.paymentId!==(id||null)||r.sourceId!==(id||expenseId)||r.sourceKind!==(id?'EXPENSE_PAYMENT_RECORDED':'EXPENSE_RECORDED')||r.effectiveDay!==day||r.amountMinor!==String(amount)||!digest(r.sourceDigest)||!['READY','POSTED','BLOCKED'].includes(r.status)||!Array.isArray(r.blockers)||r.glCertified!==false||r.moneyMovement!==false)throw Error('INVALID_GL_REVIEW');
  if(r.status!=='BLOCKED'){
   if(r.blockers.length||!Array.isArray(r.lines)||r.lines.length!==2||!r.lines.some(l=>l.side==='DEBIT'&&l.accountKind===(id?'LIABILITY':'EXPENSE'))||!r.lines.some(l=>l.side==='CREDIT'&&l.accountKind===(id?'ASSET':'LIABILITY'))||r.lines.some(l=>!l.accountId||!l.accountRevision||!l.accountCode||!l.accountName||l.amountMinor!==r.amountMinor)||r.lines[0].accountId===r.lines[1].accountId)throw Error('INVALID_GL_LINES');
   if(r.status==='READY'&&!digest(r.reviewDigest))throw Error('INVALID_REVIEW_DIGEST');
   if(r.status==='POSTED'&&(!r.journalId||!digest(r.receiptDigest)))throw Error('INVALID_RECEIPT');
  }return r;
 }
 async function read(id:string){return check(await req<Review>(base+'?payrollId='+encodeURIComponent(payrollId)+(id?'&paymentId='+encodeURIComponent(id):'')),id);}
 function reset(){setReview(null);setReason('');setConfirmed(false);setError('');setMessage('');}
 async function load(){if(running.current)return;running.current=true;setBusy(true);reset();try{setReview(await read(paymentId));}catch{setError('GL source review লোড হয়নি।');}finally{running.current=false;setBusy(false);}}
 async function post(){
  if(running.current||review?.status!=='READY'||!review.reviewDigest||!confirmed||reason.trim().length<8||!globalThis.crypto?.randomUUID)return;
  const before=review,requestId=crypto.randomUUID();
  running.current=true;setBusy(true);setReview(null);setConfirmed(false);setError('');setMessage('');
  try{
   const ack=check(await req<Review>(base,{payrollId,...(paymentId?{paymentId}:{}),requestId,reviewDigest:before.reviewDigest,reason:reason.trim(),confirmedSourceAndOpeningOverlap:true}),paymentId);
   const fresh=await read(paymentId);
   const sameLines=(after:Review)=>before.lines!.every(l=>after.lines?.some(x=>x.side===l.side&&x.accountId===l.accountId&&x.accountRevision===l.accountRevision&&x.amountMinor===l.amountMinor));
   if(ack.requestId!==requestId||ack.status!=='POSTED'||fresh.status!=='POSTED'||ack.journalId!==fresh.journalId||ack.receiptDigest!==fresh.receiptDigest||fresh.sourceDigest!==before.sourceDigest||!sameLines(ack)||!sameLines(fresh))throw Error('UNCONFIRMED');
   setReview(fresh);setReason('');setMessage('Journal posting যাচাই হয়েছে। কোনো টাকা স্থানান্তর করা হয়নি।');
  }catch{setError('Posting ফল নিশ্চিত নয় বা review বদলেছে। Load GL review করে যাচাই করুন; স্বয়ংক্রিয়ভাবে পুনরায় post হয়নি।');}
  finally{running.current=false;setBusy(false);}
 }
 return <section aria-label="Payroll general ledger"><h4>Salary General Ledger</h4><p>একটি Expense journal এবং প্রতিটি recorded payment-এর পৃথক settlement journal। এটি ব্যাংক যাচাই বা সম্পূর্ণ audited accounting নয়।</p>
 <button type="button" disabled={busy} aria-expanded={open} onClick={()=>{reset();setOpen(v=>!v);}}>Review salary journal</button>
 {open&&<><label>GL source <select disabled={busy} value={paymentId} onChange={e=>{reset();setPaymentId(e.target.value);}}><option value="">Salary Expense</option>{payments.map(p=><option key={p.id} value={p.id}>{p.paidOn} · {p.method} · {money(p.amountMinor)}</option>)}</select></label>
 <button type="button" disabled={busy} onClick={()=>void load()}>Load GL review</button>
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {review&&<><p>Journal: {review.status} · {review.effectiveDay} · {money(review.amountMinor)}</p>
 {review.blockers.map(b=><p key={b}>{blockers[b]??b}</p>)}
 {review.status!=='BLOCKED'&&<div style={{overflowX:'auto'}}><table><thead><tr><th>Side</th><th>Account</th><th>Amount</th></tr></thead><tbody>{review.lines?.map(l=><tr key={l.side}><td>{l.side}</td><td>{l.accountCode} — {l.accountName}</td><td>{money(l.amountMinor)}</td></tr>)}</tbody></table></div>}
 {review.status==='POSTED'&&<p>Verified journal receipt: <code>{review.journalId}</code></p>}
 {review.status==='READY'&&<fieldset disabled={busy}><legend>Confirm exact journal</legend>
 <p>Opening cutoff: {review.openingDate}. Opening balances স্বাধীনভাবে যাচাই করা হয়নি।</p>
 <label>GL review reason <input maxLength={300} value={reason} onChange={e=>{setConfirmed(false);setReason(e.target.value);}}/></label>
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> যাচাই করেছি এটি সঠিক উৎস এবং opening balance বা অন্য journal-এ আগে গণনা করা হয়নি।</label>
 <button type="button" disabled={!confirmed||reason.trim().length<8} onClick={()=>void post()}>Post reviewed salary journal</button></fieldset>}
 </>}
 </>}
 </section>;
}
