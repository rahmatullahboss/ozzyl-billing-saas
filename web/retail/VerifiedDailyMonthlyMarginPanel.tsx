import React,{useEffect,useRef,useState} from 'react';
import {isVerifiedDailyMonthlyReport,type DailyMonthlySnapshot,
  type MarginBucket} from './ri06-daily-monthly-integrity.js';
import './VerifiedDailyMonthlyMarginPanel.css';
import {shareVerifiedMarginCsv} from './ri06-daily-monthly-export.js';

type Days=30|60|90|180;
const money=(input:string|null):string=>{
  if(input===null)return 'UNKNOWN';
  const val=BigInt(input),negative=val<0n,n=negative?-val:val;
  return (negative?'−':'')+'৳'+(n/100n).toLocaleString('bn-BD')+
    '.'+(n%100n).toString().padStart(2,'0');
};
function PeriodRows({title,rows}:{title:string;rows:MarginBucket[]}){
  return <div className="ri06-calendar-table">
    <h4>{title}</h4>
    <div className="ri06-margin-scroll">
      <table>
        <thead><tr><th>সময়</th><th>যাচাই</th><th>গ্রস মার্জিন</th>
          <th>প্রমাণিত অংশের বিক্রয়</th><th>প্রমাণিত অংশের COGS</th></tr></thead>
        <tbody>{rows.map(row=><tr key={row.period}>
          <td>{row.period}</td>
          <td>{row.verifiedInvoices}/{row.invoices}
            {row.unknownInvoices>0&&<small>UNKNOWN {row.unknownInvoices}</small>}</td>
          <td><strong>{money(row.fullPeriodGrossMarginMinor)}</strong>
            {row.unknownInvoices>0&&<small>প্রমাণিত অংশ: {money(row.verifiedOnlyGrossMarginMinor)}</small>}</td>
          <td>{money(row.verifiedOnlyRevenueMinor)}</td>
          <td>{money(row.verifiedOnlyCogsMinor)}</td>
        </tr>)}</tbody>
      </table>
      {!rows.length&&<p>নির্বাচিত সময়ের মধ্যে বিল নেই।</p>}
    </div>
  </div>;
}

/** Explicit opt-in: never run the expensive 180-day source scan automatically. */
export function VerifiedDailyMonthlyMarginPanel({shopId}:{shopId:string}){
  const [days,setDays]=useState<Days>(90);
  const [data,setData]=useState<DailyMonthlySnapshot|null>(null);
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState<'daily'|'monthly'|null>(null);
  const [error,setError]=useState('');
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>{
    // Never display a prior shop's financial snapshot when the operator
    // switches shops. The server separately enforces RLS and Owner access.
    controller.current?.abort();controller.current=null;
    setData(null);setError('');setLoading(false);
    return()=>controller.current?.abort();
  },[shopId]);
  const endpoint=(format='json')=>'/api/shops/'+encodeURIComponent(shopId)+
    '/retail/cogs/verified-daily-monthly?days='+days+'&format='+format;
  const refresh=()=>{
    controller.current?.abort();
    const abort=new AbortController();controller.current=abort;
    setData(null);setError('');setLoading(true);
    void fetch(endpoint(),{
      credentials:'same-origin',headers:{'x-ozzyl-client':'1'},
      signal:abort.signal
    }).then(async response=>{
      const parsed=await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
      if(!response.ok)throw Error(parsed.message||'রিপোর্ট পাওয়া যায়নি');
      if(!isVerifiedDailyMonthlyReport(parsed))
        throw Error('দিন, মাস ও সম্পূর্ণ সময়সীমার হিসাব মেলেনি');
      return parsed;
    }).then(report=>{if(!abort.signal.aborted)setData(report);})
      .catch(e=>{if(!abort.signal.aborted)setError(e instanceof Error?e.message:String(e));})
      .finally(()=>{if(!abort.signal.aborted)setLoading(false);});
  };
  const exportCsv=async(granularity:'daily'|'monthly')=>{
    if(!data||data.reportState!=='COMPLETE_SCAN'||saving!==null)return;
    setError('');setSaving(granularity);
    try{
      const response=await fetch(endpoint(granularity+'-csv'),{
        credentials:'same-origin',headers:{'x-ozzyl-client':'1'},cache:'no-store'
      });
      if(!response.ok)throw Error('CSV রপ্তানি হয়নি; পুনরায় যাচাই করুন');
      if(!response.headers.get('content-type')?.includes('text/csv'))
        throw Error('CSV রপ্তানির ফরম্যাট সঠিক নয়');
      await shareVerifiedMarginCsv(await response.text(),granularity,data.asOfDhakaDate);
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setSaving(null);}
  };
  return <section className="ri06-calendar-panel" aria-label="দিন-মাসভিত্তিক যাচাইকৃত গ্রস মার্জিন">
    <h3>দিন ও মাসভিত্তিক প্রমাণিত গ্রস মার্জিন</h3>
    <p>বিল ইস্যুর ঢাকা তারিখ; পরে হওয়া রিটার্নও বর্তমান snapshot পর্যন্ত ধরা হয়।
      এটি ঐতিহাসিক মাসশেষের হিসাব, টাকা আদায় বা নিরীক্ষিত নিট লাভ নয়।</p>
    <div className="ri06-calendar-controls">
      <label>সময় বেছে নিন
        <select value={days} onChange={e=>{
          controller.current?.abort();setData(null);setError('');setLoading(false);
          setDays(Number(e.target.value) as Days);
        }}>
          <option value={30}>৩০ দিন</option><option value={60}>৬০ দিন</option>
          <option value={90}>৯০ দিন</option><option value={180}>১৮০ দিন</option>
        </select>
      </label>
      <button type="button" className="secondary" onClick={refresh}
        disabled={loading}>{loading?'মূল প্রমাণ যাচাই হচ্ছে…':'দিন/মাস রিপোর্ট যাচাই করুন'}</button>
    </div>
    {error&&<p role="alert" className="alert error">{error}</p>}
    {data?.reportState==='TOO_LARGE'&&<p role="status">
      এই দোকানে শেষ ১৮০ দিনে {data.totalInvoices}টি বিল রয়েছে (নিরাপদ সীমা {data.scanLimit})।
      কোনো আংশিক সময়সীমার হিসাব বা CSV রপ্তানি দেখানো হচ্ছে না।
    </p>}
    {data?.reportState==='COMPLETE_SCAN'&&<>
      <p role="status">এই নির্বাচিত {data.windowDays} দিনে {data.periodTotals.invoices}টি বিলের
        মধ্যে {data.periodTotals.verifiedInvoices}টি প্রমাণিত,
        {data.periodTotals.unknownInvoices}টি UNKNOWN।</p>
      <div className="ri06-calendar-totals">
        <strong>সম্পূর্ণ সময়ের গ্রস মার্জিন: {money(data.periodTotals.fullPeriodGrossMarginMinor)}</strong>
        <span>প্রমাণিত বিলের উপ-মোট: {money(data.periodTotals.verifiedOnlyGrossMarginMinor)}</span>
        <span>প্রমাণিত বিক্রয়: {money(data.periodTotals.verifiedOnlyRevenueMinor)}</span>
        <span>প্রমাণিত স্টক খরচ: {money(data.periodTotals.verifiedOnlyCogsMinor)}</span>
      </div>
      {data.periodTotals.unknownInvoices>0&&<p role="note">
        অসম্পূর্ণ উৎস: {Object.entries(data.periodTotals.unknownReasons)
          .map(([key,count])=>key+' '+count+'টি').join(' · ')}।
        অসম্পূর্ণ COGS কখনো শূন্য ধরা হয়নি।
      </p>}
      <div className="ri06-calendar-controls">
        <button type="button" className="secondary" disabled={saving!==null}
          onClick={()=>void exportCsv('daily')}>
          {saving==='daily'?'রপ্তানি হচ্ছে…':'দিনভিত্তিক CSV'}
        </button>
        <button type="button" className="secondary" disabled={saving!==null}
          onClick={()=>void exportCsv('monthly')}>
          {saving==='monthly'?'রপ্তানি হচ্ছে…':'মাসভিত্তিক CSV'}
        </button>
      </div>
      <PeriodRows title="মাসভিত্তিক" rows={data.monthly}/>
      <details><summary>দিনভিত্তিক বিস্তারিত</summary>
        <PeriodRows title="দিনভিত্তিক" rows={data.daily}/></details>
      <small>CSV-তে প্রমাণিত অংশের subtotal পৃথক; UNKNOWN থাকলে সম্পূর্ণ-period gross margin UNKNOWN।
        রিপোর্ট সর্বোচ্চ ১০০০টি সোর্স বিল স্ক্যান করে, তার বেশি হলে বন্ধ থাকে।</small>
    </>}
  </section>;
}
