import {HrFinancePeriodReport} from '../HrFinancePeriodReport.js';
import React,{useEffect,useState} from 'react';
import './gl-fiscal-calendar.css';

type Account={accountId:string;accountCode:string;accountName:string;accountKind:string;
 trialDebitMinor:string;trialCreditMinor:string;balanceMinor:string};
type Entry={journalId:string;effectiveDay:string;sourceKind:string;sourceId:string;
 debitMinor:string;creditMinor:string;receiptDigest:string;lines:unknown};
type Cursor={beforeDay:string;beforeId:string};
type Report={mode:'JOURNAL_POSTED_ONLY';from:string;to:string;accountCount:number;
 trialBalance:{accounts:Account[];debitMinor:string;creditMinor:string;balanced:true};
 profitLoss:{revenueMinor:string;expenseMinor:string;netMinor:string};
 balanceSheet:{assetsMinor:string;liabilitiesMinor:string;equityMinor:string;
  unclosedLifetimeProfitMinor:string;differenceMinor:string;balances:true};
 entries:Entry[];nextCursor:Cursor|null;journalOnly:true;sourceCoverageVerified:false;
 openingEvidenceVerified:false;statementsCertified:false;canPostJournal:false};
const value=(minor:string)=>{
 if(!/^-?(0|[1-9][0-9]*)$/.test(minor))return '—';
 const n=BigInt(minor),negative=n<0n;
 const absolute=negative?-n:n;const unit=(absolute/100n).toString();
 return (negative?'-':'')+'৳'+unit.replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+(absolute%100n).toString().padStart(2,'0');
};
const valid=(r:Report)=>r.mode==='JOURNAL_POSTED_ONLY'&&r.journalOnly===true&&
 r.sourceCoverageVerified===false&&r.openingEvidenceVerified===false&&
 r.statementsCertified===false&&r.canPostJournal===false&&
 r.trialBalance?.balanced===true&&r.balanceSheet?.balances===true&&
 Array.isArray(r.trialBalance.accounts)&&Array.isArray(r.entries);
export function GLJournalReports({shopId,todayDhaka}:{shopId:string;todayDhaka:string}){
 const [opened,setOpened]=useState(false),[from,setFrom]=useState(todayDhaka.slice(0,7)+'-01');
 const [to,setTo]=useState(todayDhaka),[report,setReport]=useState<Report|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[entries,setEntries]=useState<Entry[]>([]);
 const [next,setNext]=useState<Cursor|null>(null);
 useEffect(()=>{setFrom(todayDhaka.slice(0,7)+'-01');setTo(todayDhaka);
  setReport(null);setError('');setEntries([]);setNext(null);},[shopId,todayDhaka]);
 async function load(cursor:Cursor|null=null){
  if(busy||!from||!to||from>to)return;
  setBusy(true);setError('');
  const qs=new URLSearchParams({from,to});
  if(cursor){qs.set('beforeDay',cursor.beforeDay);qs.set('beforeId',cursor.beforeId);}
  try{
   const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+
     '/accounting/journal-reports?'+qs.toString(),{credentials:'same-origin'});
   if(!response.ok)throw Error(response.status===422?'সর্বোচ্চ ৩৬৬ দিনের সঠিক তারিখ দিন।':
     response.status===403?'Owner permission নেই।':
     'Journal report লোড করা যায়নি (HTTP '+response.status+')');
   const r=await response.json() as Report;
   if(!valid(r)||r.from!==from||r.to!==to)throw Error('Journal report-এর প্রমাণ অসম্পূর্ণ।');
   setReport(r);setEntries(prev=>cursor?[...prev,...r.entries]:r.entries);setNext(r.nextCursor);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="g17-fiscal-preview" aria-label="Posted journal reports">
 <HrFinancePeriodReport key={shopId+from+to} shopId={shopId} from={from} to={to}/>
  <details onToggle={e=>setOpened(e.currentTarget.open)}>
   <summary>General Ledger, Trial Balance ও Statement Preview</summary>
   <p className="g17-fiscal-note">শুধুমাত্র ইতোমধ্যে পোস্ট হওয়া immutable Journal থেকে তৈরি।
    Opening Balance ও সব POS financial source এখনো সম্পূর্ণ Journal-এ অন্তর্ভুক্ত নয়।
    তাই এটি পূর্ণ/অডিটেড Profit & Loss বা Balance Sheet নয়।</p>
   {opened&&<div className="g17-fiscal-controls">
    <label>From <input aria-label="Journal report from" type="date" min="2000-01-01" max={todayDhaka}
      value={from} disabled={busy} onChange={e=>{setFrom(e.target.value);setReport(null);setNext(null);setEntries([]);}}/></label>
    <label>To <input aria-label="Journal report to" type="date" min="2000-01-01" max={todayDhaka}
      value={to} disabled={busy} onChange={e=>{setTo(e.target.value);setReport(null);setNext(null);setEntries([]);}}/></label>
    <button type="button" disabled={busy||!from||!to||from>to} onClick={()=>void load()}>
     {busy?'লোড হচ্ছে…':'Load Posted Journal'}
    </button>
    {error&&<p role="alert">{error}</p>}
    {report&&<>
     <p role="status">Journal-only preview · Account {report.accountCount} ·
      Unverified source coverage / opening balances</p>
     <table aria-label="Journal-only trial balance"><thead><tr><th>Account</th><th>Debit</th><th>Credit</th></tr></thead>
      <tbody>{report.trialBalance.accounts.map(a=><tr key={a.accountId}>
       <td>{a.accountCode} — {a.accountName} ({a.accountKind})</td>
       <td>{value(a.trialDebitMinor)}</td><td>{value(a.trialCreditMinor)}</td>
      </tr>)}</tbody><tfoot><tr><th>Trial Balance</th>
       <th>{value(report.trialBalance.debitMinor)}</th><th>{value(report.trialBalance.creditMinor)}</th></tr></tfoot>
     </table>
     <div aria-label="Journal-only profit and loss">
      <strong>Journal-only P&L</strong>
      <p>আয় {value(report.profitLoss.revenueMinor)} · ব্যয় {value(report.profitLoss.expenseMinor)} ·
       নেট {value(report.profitLoss.netMinor)}</p>
     </div>
     <div aria-label="Journal-only balance sheet">
      <strong>Journal-only Balance Sheet</strong>
      <p>সম্পদ {value(report.balanceSheet.assetsMinor)} · দায় {value(report.balanceSheet.liabilitiesMinor)} ·
       মূলধন {value(report.balanceSheet.equityMinor)} ·
       Unclosed lifetime result {value(report.balanceSheet.unclosedLifetimeProfitMinor)}</p>
     </div>
     <table aria-label="Immutable journal entries"><thead><tr><th>তারিখ</th><th>Source</th><th>Debit</th><th>Credit</th></tr></thead>
      <tbody>{entries.map(j=><tr key={j.journalId}><td>{j.effectiveDay}</td>
       <td>{j.sourceKind} ({j.sourceId})</td><td>{value(j.debitMinor)}</td><td>{value(j.creditMinor)}</td>
      </tr>)}</tbody>
     </table>
     {next&&<button type="button" className="secondary" disabled={busy}
      onClick={()=>void load(next)}>More journal entries</button>}
    </>}
   </div>}
  </details>
 </section>;
}
