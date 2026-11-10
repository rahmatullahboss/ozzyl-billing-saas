import React,{useEffect,useState} from 'react';
import {loadCustomerIntelligence} from './CustomerIntelligenceApi.js';
import type {CustomerIntelligenceResponse,CustomerIntelligenceSegment,CustomerIntelligenceWindow} from '../shared/customer-intelligence-contract.js';
import './CustomerIntelligencePanel.css';

const segments:ReadonlyArray<{value:CustomerIntelligenceSegment;label:string}>=[
  {value:'top',label:'সেরা ক্রেতা'},
  {value:'repeat',label:'বারবার কেনেন'},
  {value:'oneTime',label:'একবার কিনেছেন'},
  {value:'zeroPurchase',label:'কেনেননি'}
];
const days:ReadonlyArray<{value:CustomerIntelligenceWindow;label:string}>=[
  {value:null,label:'সর্বকাল'},
  {value:30,label:'৩০ দিন'},
  {value:60,label:'৬০ দিন'},
  {value:90,label:'৯০ দিন'}
];
const bnDigits=(value:string)=>value.replace(/[0-9]/g,d=>'০১২৩৪৫৬৭৮৯'[Number(d)]);
export function formatCustomerIntelligenceBDT(minor:string):string{
  if(!/^(0|[1-9][0-9]*)$/.test(minor))return '—';
  const v=BigInt(minor),unit=v/100n,cents=v%100n;
  return '৳'+new Intl.NumberFormat('bn-BD',{maximumFractionDigits:0}).format(unit)+
    (cents===0n?'':'.'+bnDigits(cents.toString().padStart(2,'0')));
}
function readableDate(value:string|null){
  return value?new Date(value).toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka'}):'—';
}

/** Owner-only embed; A00 adds <CustomerIntelligencePanel shopId={shopId} owner={owner}/> to existing Owner view. */
export function CustomerIntelligencePanel({shopId,owner,revision=0}:{shopId:string;owner:boolean;revision?:number}){
  const [segment,setSegment]=useState<CustomerIntelligenceSegment>('top');
  const [windowDays,setWindowDays]=useState<CustomerIntelligenceWindow>(null);
  const [page,setPage]=useState(1);
  const [result,setResult]=useState<CustomerIntelligenceResponse|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!owner){setResult(null);return;}
    const controller=new AbortController();
    setBusy(true);setError('');setResult(null);
    void loadCustomerIntelligence(shopId,{segment,windowDays,page,limit:20},controller.signal)
      .then(data=>{if(!controller.signal.aborted)setResult(data);})
      .catch(e=>{if(!controller.signal.aborted)setError((e as Error).message);})
      .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
    return ()=>controller.abort();
  },[shopId,owner,segment,windowDays,page,revision]);
  // Do not fetch for, or expose financial summaries to, the Cashier.
  if(!owner)return null;
  const count=result?.total??'0';
  const canNext=result!==null&&BigInt(page*20)<BigInt(count);
  return <section className="panel ci-panel" aria-label="গ্রাহক ক্রয় বিশ্লেষণ">
    <div className="ci-heading"><div>
      <h2>গ্রাহক ক্রয় বিশ্লেষণ</h2>
      <p>মোট বিল থেকে যাচাইকৃত রিটার্ন ক্রেডিট বাদ দিয়ে হিসাব; টাকা আদায় নয়।</p>
    </div></div>
    <div className="ci-filters">
      <div className="ci-filter-group" role="group" aria-label="গ্রাহকের ধরন">
        {segments.map(s=><button key={s.value} type="button" aria-pressed={segment===s.value}
          className={segment===s.value?'ci-selected':''} onClick={()=>{setSegment(s.value);setPage(1);}}>
          {s.label}</button>)}
      </div>
      <label className="ci-window">ক্রয়ের সময়সীমা
        <select aria-label="ক্রয়ের সময়সীমা" value={windowDays??'all'} onChange={e=>{
          setWindowDays(e.target.value==='all'?null:Number(e.target.value) as 30|60|90);setPage(1);
        }}>
          {days.map(d=><option value={d.value??'all'} key={d.label}>{d.label}</option>)}
        </select>
      </label>
    </div>
    <p className="ci-explanation">গ্রাহকের ধরন নির্ধারণে <strong>সর্বকালের POSTED বিল</strong> গণনা হয়।
      {windowDays===null?' প্রদর্শিত টাকার পরিমাণও সর্বকালের।':
        ' '+windowDays+' দিনের অঙ্ক আলাদাভাবে দেখানো হয়; পুরোনো বিলের রিটার্নও বর্তমান হিসাব অনুযায়ী সমন্বিত।'}
    </p>
    {busy&&<p className="ci-message" role="status">প্রতিবেদন আসছে…</p>}
    {error&&<p className="ci-message ci-error" role="alert">{error}</p>}
    {result&&!busy&&<>
      {!result.coverage.complete&&<p className="ci-message ci-warning" role="status">
        <strong>তথ্য অসম্পূর্ণ:</strong> {result.coverage.note}
        {' '}ক্রেতার সঙ্গে যুক্ত নয় এমন বিল {bnDigits(result.coverage.unlinkedInvoiceCount)}টি,
        রিফান্ড ইভেন্ট {bnDigits(result.coverage.unlinkedRefundEventCount)}টি।
      </p>}
      <div className="ci-count">মোট {bnDigits(count)} জন · পৃষ্ঠা {bnDigits(String(page))}</div>
      <div className="ci-list">
        {result.customers.map(row=><article className="ci-customer" key={row.id}>
          <div className="ci-title"><span className="ci-rank">#{bnDigits(row.rank)}</span>
            <strong>{row.name}</strong>
            {!row.active&&<span className="ci-archived">নিষ্ক্রিয়</span>}
          </div>
          <div className="ci-numbers">
            <span>সর্বমোট ক্রয় <strong>{formatCustomerIntelligenceBDT(row.adjustedBilledMinor)}</strong></span>
            <span>বিলের সংখ্যা <strong>{bnDigits(row.qualifiedInvoiceCount)}</strong></span>
            <span>গড় বিল <strong>{formatCustomerIntelligenceBDT(row.averageBilledMinor)}</strong></span>
            {windowDays!==null&&<span>নির্বাচিত সময়ের ক্রয় <strong>{formatCustomerIntelligenceBDT(row.windowAdjustedBilledMinor)}
              {' '}({bnDigits(row.windowInvoiceCount)}টি)</strong></span>}
          </div>
          <div className="ci-dates"><span>প্রথম: {readableDate(row.firstPurchaseAt)}</span>
            <span>শেষ: {readableDate(row.lastPurchaseAt)}</span></div>
        </article>)}
        {!result.customers.length&&<p className="ci-message">
          {segment==='zeroPurchase'?'ক্রয়হীন কোনো সংরক্ষিত গ্রাহক নেই।':'এই শ্রেণিতে কোনো গ্রাহক পাওয়া যায়নি।'}
        </p>}
      </div>
      <div className="ci-pagination">
        <button type="button" className="secondary" disabled={page===1} onClick={()=>setPage(p=>p-1)}>আগের</button>
        <button type="button" className="secondary" disabled={!canNext} onClick={()=>setPage(p=>p+1)}>পরের</button>
      </div>
      <small className="ci-footer">গ্রাহকের মোবাইল নম্বর বিপণনের অনুমতি নয়। কোনো প্রচার বা বার্তা পাঠানো হয় না।</small>
    </>}
  </section>;
}
