import React,{useState,useRef,useEffect} from 'react';
type Report={shopId:string;from:string;to:string;legacyExpenseMinor:string;legacyPaidMinor:string;legacyPayrollReversalMinor:string;legacyPayrollReturnedMinor:string;classified:{salaryAccrualMinor:string;salaryPaidMinor:string;advanceDisbursedMinor:string;taxRemittedMinor:string;statutoryRemittedMinor:string};combinedExpenseMinor:string;combinedRecordedOutflowMinor:string;recordedOutflowByMethod:Record<string,string>;classifiedEventCount:number;glCertified:false;bankSettlementVerified:false};
const integer=(v:unknown):v is string=>typeof v==='string'&&/^(0|-?[1-9]\d*)$/.test(v);
const money=(v:string)=>{const n=BigInt(v),abs=n<0n?-n:n;return (n<0n?'-':'')+'৳'+(abs/100n).toLocaleString('en-BD')+'.'+String(abs%100n).padStart(2,'0');};
function verify(r:Report,shopId:string,from:string,to:string){
 if(!r||r.shopId!==shopId||r.from!==from||r.to!==to||r.glCertified!==false||r.bankSettlementVerified!==false||!r.classified||!r.recordedOutflowByMethod||!Number.isSafeInteger(r.classifiedEventCount)||r.classifiedEventCount<0)throw Error('INVALID_REPORT');
 const c=r.classified, vals=[r.legacyExpenseMinor,r.legacyPaidMinor,r.legacyPayrollReversalMinor,r.legacyPayrollReturnedMinor,r.combinedExpenseMinor,r.combinedRecordedOutflowMinor,c.salaryAccrualMinor,c.salaryPaidMinor,c.advanceDisbursedMinor,c.taxRemittedMinor,c.statutoryRemittedMinor,...Object.values(r.recordedOutflowByMethod)];
 if(!vals.every(integer)||Object.keys(r.recordedOutflowByMethod).some(k=>!['CASH','MANUAL_BANK','MANUAL_MOBILE'].includes(k)))throw Error('INVALID_AMOUNT');
 const sum=(v:string[])=>v.reduce((n,x)=>n+BigInt(x),0n);
 if(sum([r.legacyExpenseMinor,c.salaryAccrualMinor])-BigInt(r.legacyPayrollReversalMinor)!==BigInt(r.combinedExpenseMinor)||sum([r.legacyPaidMinor,c.salaryPaidMinor,c.advanceDisbursedMinor,c.taxRemittedMinor,c.statutoryRemittedMinor])-BigInt(r.legacyPayrollReturnedMinor)!==BigInt(r.combinedRecordedOutflowMinor)||sum(Object.values(r.recordedOutflowByMethod))!==BigInt(r.combinedRecordedOutflowMinor))throw Error('REPORT_MISMATCH');
 return r;
}
export function HrFinancePeriodReport({shopId,from,to,budgetMinor}:{shopId:string;from:string;to:string;budgetMinor?:number}){
 const [r,setR]=useState<Report|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const sequence=useRef(0);
 const visible=r?.shopId===shopId&&r.from===from&&r.to===to?r:null;
 async function load(){const seq=++sequence.current;setBusy(true);setR(null);setError('');
 try{const res=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/hr/payroll/finance-report?from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to),{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}});
 if(!res.ok)throw Error('HTTP_'+res.status);const value=verify(await res.json(),shopId,from,to);if(seq===sequence.current)setR(value);
 }catch{if(seq===sequence.current)setError('সমন্বিত HR হিসাব যাচাই করা যায়নি। পুরোনো Expense মোটকে সমন্বিত মোট ধরে নেবেন না।');}finally{if(seq===sequence.current)setBusy(false);}}
 useEffect(()=>{if(from&&to&&from<=to)void load();return ()=>{sequence.current++;};},[shopId,from,to]);
 return <section aria-label="Combined payroll expense and cashflow" className="expense-card"><h3>সমন্বিত ব্যয় ও Payroll cashflow</h3>
 <p>{from} — {to} · পুরোনো Expense ও নতুন Payroll ledger একবার করে গণনা করা হয়। Advance ও কর জমা নগদ বহিঃপ্রবাহ, নতুন বেতন ব্যয় নয়।</p>
 <button type="button" disabled={busy||!from||!to||from>to} onClick={()=>void load()}>Load combined HR finance</button>{error&&<p role="alert">{error}</p>}
 {visible&&<><dl><dt>সমন্বিত ব্যয় (incurred)</dt><dd>{money(visible.combinedExpenseMinor)}</dd><dt>সমন্বিত রেকর্ডকৃত বহিঃপ্রবাহ</dt><dd>{money(visible.combinedRecordedOutflowMinor)}</dd>
 <dt>পুরোনো Expense / Payment</dt><dd>{money(visible.legacyExpenseMinor)} / {money(visible.legacyPaidMinor)}</dd>
 <dt>নতুন Salary accrual</dt><dd>{money(visible.classified.salaryAccrualMinor)}</dd><dt>Salary payment</dt><dd>{money(visible.classified.salaryPaidMinor)}</dd><dt>Advance disbursement</dt><dd>{money(visible.classified.advanceDisbursedMinor)}</dd><dt>Tax remittance</dt><dd>{money(visible.classified.taxRemittedMinor)}</dd><dt>Statutory remittance</dt><dd>{money(visible.classified.statutoryRemittedMinor)}</dd><dt>পুরোনো Payroll reversal</dt><dd>{money(visible.legacyPayrollReversalMinor)}</dd><dt>পুরোনো Payroll থেকে ফেরত পাওয়া টাকা</dt><dd>{money(visible.legacyPayrollReturnedMinor)}</dd>
 {Object.entries(visible.recordedOutflowByMethod).map(([method,value])=><React.Fragment key={method}><dt>{method}</dt><dd>{money(value)}</dd></React.Fragment>)}
 {budgetMinor!==undefined&&Number.isSafeInteger(budgetMinor)&&<><dt>Budget variance (budget − combined expense)</dt><dd>{money((BigInt(budgetMinor)-BigInt(visible.combinedExpenseMinor)).toString())}</dd></>}</dl>
 <p>Reversal তার নিজস্ব তারিখে ঋণাত্মক adjustment। এটি ব্যাংক settlement বা audited GL certification নয়।</p></>}</section>;
}
