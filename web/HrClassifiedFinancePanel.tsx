import React,{useRef,useState} from 'react';
import {formatPayrollTaka,parsePayrollTaka,type PayrollDeductionBreakdown} from '../shared/hr-payroll-preview.ts';
type Kind='ACCRUAL'|'ADVANCE_ISSUE'|'SALARY_PAYMENT'|'TAX_REMIT'|'STAT_REMIT'|'REVERSE';
type Method='CASH'|'MANUAL_BANK'|'MANUAL_MOBILE';
type Command={employeeId:string;kind:Kind;payrollId?:string;originalEventId?:string;effectiveDay:string;amountMinor?:number;method?:Method;reference?:string};
type Event={id:string;kind:Kind;payrollId:string|null;reversesId:string|null;effectiveDay:string;amountMinor:string;method:Method|null;reference:string|null;journalId:string;reason:string;reversed:boolean};
type Balances={advanceMinor:string;salaryPaidMinor:string;taxRemittedMinor:string;statRemittedMinor:string;accrualId:string|null};
type Snapshot={shopId:string;employeeId:string;payrollId:string|null;balances:Balances;events:Event[];moneyMovement:false;statutoryCertified:false};
type Line={lineId:string;accountId:string;accountRevision:string;side:'DEBIT'|'CREDIT';amountMinor:string};
type Review={shopId:string;command:Record<string,unknown>;sourceKind:string;amountMinor:string;lines:Line[];reviewDigest:string;sourceDigest:string;moneyMovement:false;statutoryCertified:false};
type Receipt={shopId:string;eventId:string;journalId:string;receiptDigest:string;reviewDigest:string;exactReplay:boolean;moneyMovement:false};
const labels:Record<Kind,string>={ACCRUAL:'Record salary accrual',ADVANCE_ISSUE:'Record advance disbursement',SALARY_PAYMENT:'Record net salary payment',TAX_REMIT:'Record tax remittance',STAT_REMIT:'Record statutory remittance',REVERSE:'Reverse financial event'};
const money=(n:string|number)=>'৳'+formatPayrollTaka(Number(n));
const validAmount=(n:unknown)=>typeof n==='string'&&/^\d{1,16}$/.test(n)&&Number.isSafeInteger(Number(n));
const digest=(n:unknown)=>typeof n==='string'&&/^[a-f0-9]{64}$/.test(n);
async function req<T>(url:string,method='GET',body?:unknown):Promise<T>{const r=await fetch(url,{method,credentials:'same-origin',redirect:'error',cache:'no-store',headers:{Accept:'application/json','x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!r.ok)throw Error('HTTP_'+r.status);return r.json() as Promise<T>;}
export function HrClassifiedFinancePanel({shopId,employeeId,payroll,onAccrualStatus}:{shopId:string;employeeId:string;payroll?:{id:string;netMinor:number;breakdown:PayrollDeductionBreakdown};onAccrualStatus:(active:boolean)=>void}){
 const [open,setOpen]=useState(false),[data,setData]=useState<Snapshot|null>(null),[kind,setKind]=useState<Kind>('ADVANCE_ISSUE'),[original,setOriginal]=useState<Event|null>(null);
 const [day,setDay]=useState(''),[amount,setAmount]=useState(''),[method,setMethod]=useState<Method>('CASH'),[reference,setReference]=useState(''),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [review,setReview]=useState<Review|null>(null),[reviewed,setReviewed]=useState<Command|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const running=useRef(false),base='/api/shops/'+encodeURIComponent(shopId)+'/hr/payroll/classified-finance';
 function resetReview(){setReview(null);setReviewed(null);setReason('');setConfirmed(false);setMessage('');setError('');}
 function clearForm(){resetReview();setAmount('');setReference('');setOriginal(null);}
 async function read(){const r=await req<Snapshot>(base+'?employeeId='+encodeURIComponent(employeeId)+(payroll?'&payrollId='+encodeURIComponent(payroll.id):''));
 if(r.shopId!==shopId||r.employeeId!==employeeId||r.payrollId!==(payroll?.id??null)||r.moneyMovement!==false||r.statutoryCertified!==false||!r.balances||!['advanceMinor','salaryPaidMinor','taxRemittedMinor','statRemittedMinor'].every(k=>validAmount(r.balances[k as keyof Balances]))||!Array.isArray(r.events)||r.events.length>100||r.events.some(e=>!e.id||!e.journalId||!validAmount(e.amountMinor)||typeof e.reversed!=='boolean'||(e.payrollId!==null&&e.payrollId!==payroll?.id)))throw Error('BAD_FINANCE_SNAPSHOT');
 return r;}
 function accept(r:Snapshot){setData(r);if(payroll)onAccrualStatus(!!r.balances.accrualId);}
 async function load(){if(running.current)return;running.current=true;setBusy(true);resetReview();try{accept(await read());}catch{setData(null);setError('HR financial ledger লোড হয়নি।');}finally{running.current=false;setBusy(false);}}
 function choose(next:Kind){clearForm();setKind(next);}
 function chooseReversal(e:Event){clearForm();setKind('REVERSE');setOriginal(e);if(e.method)setMethod(e.method);}
 const cashEvent=kind==='REVERSE'?!!original?.method:kind!=='ACCRUAL';
 function command():Command|null{try{
 if(!data||!day||kind==='REVERSE'&&!original||kind!=='ADVANCE_ISSUE'&&kind!=='REVERSE'&&!payroll)return null;
 const p=kind==='REVERSE'?original?.payrollId:kind==='ADVANCE_ISSUE'?undefined:payroll?.id;
 const a=kind==='ACCRUAL'||kind==='REVERSE'?undefined:parsePayrollTaka(amount);
 if(a===0||cashEvent&&!reference.trim())return null;
 return {employeeId,kind,effectiveDay:day,...(p?{payrollId:p}:{}),...(original&&kind==='REVERSE'?{originalEventId:original.id}:{}),...(a===undefined?{}:{amountMinor:a}),...(cashEvent?{method,reference:reference.trim()}:{})};
 }catch{return null;}}
 function checkReview(r:Review,c:Command){
 const expected:Record<string,unknown>={employeeId:c.employeeId,kind:c.kind,payrollId:c.payrollId??null,originalEventId:c.originalEventId??null,effectiveDay:c.effectiveDay,amountMinor:c.amountMinor??null,method:c.method??null,reference:c.reference??null};
 if(!r||r.shopId!==shopId||!r.command||Object.keys(expected).some(k=>r.command[k]!==expected[k])||!digest(r.reviewDigest)||!digest(r.sourceDigest)||!validAmount(r.amountMinor)||r.moneyMovement!==false||r.statutoryCertified!==false||!Array.isArray(r.lines)||r.lines.length<2||r.lines.length>5||r.lines.some(l=>!l.accountId||!l.accountRevision||!validAmount(l.amountMinor)||Number(l.amountMinor)<=0||!['DEBIT','CREDIT'].includes(l.side)))throw Error('BAD_FINANCE_REVIEW');
 for(const side of ['DEBIT','CREDIT'])if(r.lines.filter(l=>l.side===side).reduce((s,l)=>s+BigInt(l.amountMinor),0n)!==BigInt(r.amountMinor))throw Error('UNBALANCED_REVIEW');
 return r;}
 async function prepare(){const c=command();if(running.current||!c)return;running.current=true;setBusy(true);resetReview();try{const r=checkReview(await req<Review>(base+'/review','POST',c),c);setReviewed(c);setReview(r);}catch{setError('Review প্রত্যাখ্যাত: source, advance balance, account mapping, open period ও reference যাচাই করুন।');}finally{running.current=false;setBusy(false);}}
 async function post(){if(running.current||!review||!reviewed||!confirmed||reason.trim().length<8||!globalThis.crypto?.randomUUID)return;
 const r=review,c=reviewed,requestId=crypto.randomUUID();running.current=true;setBusy(true);setReview(null);setReviewed(null);setConfirmed(false);setError('');setMessage('');
 try{const ack=await req<Receipt>(base,'PUT',{...c,requestId,reviewDigest:r.reviewDigest,reason:reason.trim(),confirmedSourceAndOpeningOverlap:true});
 const fresh=await read();const event=fresh.events.find(e=>e.id===requestId);
 if(ack.shopId!==shopId||ack.eventId!==requestId||ack.reviewDigest!==r.reviewDigest||!digest(ack.receiptDigest)||ack.moneyMovement!==false||!event||event.journalId!==ack.journalId||event.kind!==c.kind||event.amountMinor!==r.amountMinor||event.effectiveDay!==c.effectiveDay||event.reversesId!==(c.originalEventId??null)||event.payrollId!==(c.payrollId??null)||event.method!==(c.method??null)||event.reference!==(c.reference??null))throw Error('UNCONFIRMED_FINANCE');
 accept(fresh);clearForm();setKind('ADVANCE_ISSUE');setMessage('Reviewed financial journal সংরক্ষিত ও পুনরায় যাচাই হয়েছে। কোনো টাকা পাঠানো হয়নি।');
 }catch{setError('ফল নিশ্চিত নয়। Reload ledger করে যাচাই করুন; স্বয়ংক্রিয় retry করা হয়নি।');}finally{running.current=false;setBusy(false);}}
 return <section aria-label="Classified payroll finance"><h4>Advance, tax ও classified payroll finance</h4><p>Owner-reviewed manual source records, canonical GL journal এবং append-only reversal। আইনগত হার বা bank settlement স্বয়ংক্রিয়ভাবে যাচাই হয় না। এই ledger-এর অর্থ legacy Expense-এ আবার রেকর্ড করবেন না।</p>
 <button type="button" aria-expanded={open} disabled={busy} onClick={()=>{setOpen(v=>!v);if(!open)void load();}}>HR financial ledger</button>
 {open&&<><button type="button" disabled={busy} onClick={()=>void load()}>Reload HR ledger</button>{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {data&&<><p>Advance outstanding: {money(data.balances.advanceMinor)}</p>
 {payroll&&<p>Salary paid {money(data.balances.salaryPaidMinor)} / {money(payroll.netMinor)} · Tax remitted {money(data.balances.taxRemittedMinor)} / {money(payroll.breakdown.taxWithholdingMinor)} · Statutory remitted {money(data.balances.statRemittedMinor)} / {money(payroll.breakdown.statutoryDeductionMinor+(payroll.breakdown.employerContributionMinor??0))} · Employer cost {money(payroll.breakdown.employerContributionMinor??0)} · Accrual {data.balances.accrualId?'Posted':'Not posted'}</p>}
 <fieldset disabled={busy||!!review}><legend>Financial source</legend>
 <label>HR financial action <select value={kind} onChange={e=>choose(e.target.value as Kind)}><option value="ADVANCE_ISSUE">{labels.ADVANCE_ISSUE}</option>{payroll&&<><option value="ACCRUAL">{labels.ACCRUAL}</option><option value="SALARY_PAYMENT">{labels.SALARY_PAYMENT}</option><option value="TAX_REMIT">{labels.TAX_REMIT}</option><option value="STAT_REMIT">{labels.STAT_REMIT}</option></>}{kind==='REVERSE'&&<option value="REVERSE">{labels.REVERSE}</option>}</select></label>
 {original&&kind==='REVERSE'&&<p>Original {labels[original.kind]} · {money(original.amountMinor)} · {original.effectiveDay}. Full reversal only; external funds must actually have returned for a cash movement.</p>}
 <label>HR financial date <input type="date" value={day} onChange={e=>{resetReview();setDay(e.target.value);}}/></label>
 {kind!=='ACCRUAL'&&kind!=='REVERSE'&&<label>HR financial amount (৳) <input inputMode="decimal" value={amount} onChange={e=>{resetReview();setAmount(e.target.value);}}/></label>}
 {cashEvent&&<><label>HR financial method <select value={method} disabled={kind==='REVERSE'} onChange={e=>{resetReview();setMethod(e.target.value as Method);}}><option value="CASH">Cash</option><option value="MANUAL_BANK">Bank</option><option value="MANUAL_MOBILE">Mobile</option></select></label><label>External receipt reference <input value={reference} maxLength={160} onChange={e=>{resetReview();setReference(e.target.value);}}/></label></>}
 <button type="button" disabled={!command()} onClick={()=>void prepare()}>Review HR financial journal</button></fieldset>
 {review&&<fieldset disabled={busy}><legend>Review balanced journal</legend><p>{money(review.amountMinor)} · {review.sourceKind}</p><table><thead><tr><th>Account</th><th>Side</th><th>Amount</th></tr></thead><tbody>{review.lines.map(l=><tr key={l.lineId}><td>{l.lineId}</td><td>{l.side}</td><td>{money(l.amountMinor)}</td></tr>)}</tbody></table>
 <label>HR financial review reason <input value={reason} maxLength={300} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> উৎস ও opening overlap যাচাই করেছি; অর্থ চলাচলের ক্ষেত্রে প্রকৃত external payment বা return-এর প্রমাণ আছে।</label>
 <button type="button" disabled={!confirmed||reason.trim().length<8} onClick={()=>void post()}>Post reviewed HR financial journal</button><button type="button" onClick={resetReview}>Cancel review</button></fieldset>}
 <h5>Financial history</h5>{data.events.length===0?<p>No financial events</p>:<div style={{overflowX:'auto'}}><table><thead><tr><th>Event</th><th>Amount</th><th>Date</th><th>Action</th></tr></thead><tbody>{data.events.map(e=><tr key={e.id}><td>{labels[e.kind]}{e.reversed?' (Reversed)':''}<br/>{e.reference??''}</td><td>{money(e.amountMinor)}</td><td>{e.effectiveDay}</td><td>{!e.reversed&&e.kind!=='REVERSE'&&<button type="button" disabled={busy||!!review} onClick={()=>chooseReversal(e)}>Reverse event</button>}</td></tr>)}</tbody></table></div>}
 </>}</>}</section>;
}
