import React,{useEffect,useState} from 'react';
import './VerifiedGrossMarginPanel.css';

type Coverage='KNOWN'|'VOID_OR_REFUNDED'|'NO_LINES'|'UNTRACKED_ITEM'|
 'PENDING_DELIVERY'|'MISSING_SALE_COGS'|'MISSING_RETURN_COGS'|
 'TAX_RETURN_ALLOCATION_UNVERIFIED'|'INVALID_FINANCIAL_EVIDENCE';
type Invoice={
 invoiceId:string;invoiceNumber:string;issuedAt:string;
 status:string;coverage:Coverage;netRevenueMinor:string|null;
 netPhysicalCogsMinor:string|null;grossMarginMinor:string|null;
 grossMarginRateBps:string|null;auditedNetProfit:false;
};
type Response={
 shopId:string;windowDays:30|60|90;page:number;limit:number;
 totalInvoices:string;verifiedInvoicesOnPage:number;unknownInvoicesOnPage:number;
 invoices:Invoice[];auditedNetProfit:false;coverageBasis:'CURRENT_PAGE_ONLY';
 unknownReasonsOnPage:Partial<Record<Coverage,number>>;
 verifiedOnlyTotalsOnPage:{netRevenueMinor:string;netPhysicalCogsMinor:string;grossMarginMinor:string};
 fullPageGrossMarginMinor:string|null;
 productCountOnPage:number;productPreviewTruncated:boolean;
 productCoverageBasis:'VERIFIED_INVOICES_CURRENT_PAGE_ONLY';
 productMarginsOnPage:Array<{productId:string;historicalLineDescription:string;lineCount:number;
  netRevenueMinor:string;netPhysicalCogsMinor:string;grossMarginMinor:string}>;
};
const explanations:Record<Coverage,string>={
 KNOWN:'প্রমাণিত',VOID_OR_REFUNDED:'বাতিল/ফেরত বিল',
 NO_LINES:'পণ্যের লাইন অনুপস্থিত',UNTRACKED_ITEM:'খরচ অজানা পণ্য/সেবা',
 PENDING_DELIVERY:'ডেলিভারি অসম্পূর্ণ',MISSING_SALE_COGS:'ক্রয়মূল্যের প্রমাণ অসম্পূর্ণ',
 MISSING_RETURN_COGS:'ফেরতের খরচ অসম্পূর্ণ',
 TAX_RETURN_ALLOCATION_UNVERIFIED:'ট্যাক্সসহ ফেরতের হিসাব অসম্পূর্ণ',
 INVALID_FINANCIAL_EVIDENCE:'হিসাবে অসংগতি'
};
function money(s:string|null){
 if(s===null)return '—';
 const val=BigInt(s),minus=val<0n?'−':'',n=val<0n?-val:val;
 return minus+'৳'+(n/100n).toLocaleString('bn-BD')+'.'+(n%100n).toString().padStart(2,'0');
}
function rate(s:string|null){
 if(s===null)return '—';
 const val=BigInt(s),minus=val<0n?'−':'',n=val<0n?-val:val;
 return minus+(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0')+'%';
}

/** RI-06 is a read-only source-evidence preview, never an audited net profit. */
export function VerifiedGrossMarginPanel({shopId}:{shopId:string}){
 const [days,setDays]=useState<30|60|90>(30);
 const [page,setPage]=useState(1);
 const [data,setData]=useState<Response|null>(null);
 const [error,setError]=useState('');
 const [reload,setReload]=useState(0);
 useEffect(()=>{
   const controller=new AbortController();let alive=true;
   setError('');setData(null);
   void fetch('/api/shops/'+encodeURIComponent(shopId)+
      '/retail/cogs/verified-margin?days='+days+'&page='+page+'&limit=20',
     {credentials:'same-origin',headers:{'x-ozzyl-client':'1'},signal:controller.signal})
     .then(async r=>{
       const json=await r.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
       if(!r.ok)throw Error(json.message||'রিপোর্ট পাওয়া যায়নি');
       return json as Response;
     })
     .then(json=>{if(alive)setData(json);})
     .catch(e=>{if(alive&&!(e instanceof Error&&e.name==='AbortError'))
       setError((e as Error).message);});
   return()=>{alive=false;controller.abort();};
 },[shopId,days,page,reload]);
 return <section className="panel ri06-margin" aria-label="প্রমাণিত গ্রস মার্জিন">
   <header className="ri06-margin-head">
     <div><h2>গ্রস মার্জিন যাচাই (RI-06)</h2>
       <p>শুধু উৎস-প্রমাণিত বিলের বিক্রয়মূল্য ও বাস্তব স্টক খরচের পার্থক্য। এটি নিট লাভ নয়।</p></div>
     <div className="ri06-margin-actions">
       <label>সময়সীমা
         <select value={days} onChange={e=>{setDays(Number(e.target.value) as 30|60|90);setPage(1);}}>
           <option value={30}>শেষ ৩০ দিন</option>
           <option value={60}>শেষ ৬০ দিন</option>
           <option value={90}>শেষ ৯০ দিন</option>
         </select>
       </label>
       <button type="button" className="secondary" onClick={()=>setReload(v=>v+1)}>রিফ্রেশ</button>
     </div>
   </header>
   {error&&<p role="alert" className="alert error">{error}</p>}
   {!data&&!error&&<p role="status">প্রমাণিত বিক্রয় ও খরচ যাচাই হচ্ছে…</p>}
   {data&&<>
     <p className="ri06-margin-summary">
       এই পৃষ্ঠায়: <strong>{data.verifiedInvoicesOnPage}টি প্রমাণিত</strong>,
       {' '}{data.unknownInvoicesOnPage}টি অসম্পূর্ণ ·
       সময়সীমায় মোট {data.totalInvoices}টি বিল।
     </p>
     {data.unknownInvoicesOnPage>0&&<p role="note">
       অসম্পূর্ণ খরচের কারণ (এই পৃষ্ঠা): {' '}
       {Object.entries(data.unknownReasonsOnPage)
         .filter(([,count])=>count>0)
         .map(([reason,count])=>(explanations[reason as Coverage]??'অযাচাইকৃত')+
           ' '+String(count)+'টি').join(' · ')}
     </p>}
     <div className="ri06-margin-scroll">
       <table>
         <thead><tr><th>বিল</th><th>নিট বিক্রয়</th><th>নিট স্টক খরচ</th>
           <th>গ্রস মার্জিন</th><th>হার</th><th>যাচাই</th></tr></thead>
         <tbody>{data.invoices.map(row=><tr key={row.invoiceId}>
           <td><strong>#{row.invoiceNumber}</strong>
             <small>{new Date(row.issuedAt).toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka'})}</small></td>
           <td>{money(row.netRevenueMinor)}</td><td>{money(row.netPhysicalCogsMinor)}</td>
           <td>{money(row.grossMarginMinor)}</td>
           <td>{rate(row.grossMarginRateBps)}</td>
           <td>{explanations[row.coverage]}</td>
         </tr>)}</tbody>
       </table>
       {!data.invoices.length&&<p>এই সময়সীমায় কোনো বিল পাওয়া যায়নি।</p>}
       {data.verifiedInvoicesOnPage>0&&<div aria-label="শুধু যাচাইকৃত বর্তমান পৃষ্ঠার হিসাব">
         <h3>শুধু এই পৃষ্ঠার যাচাইকৃত বিলের যোগফল</h3>
         <p>নিট বিক্রয়: {money(data.verifiedOnlyTotalsOnPage.netRevenueMinor)} ·
           স্টক খরচ: {money(data.verifiedOnlyTotalsOnPage.netPhysicalCogsMinor)} ·
           গ্রস মার্জিন: {money(data.verifiedOnlyTotalsOnPage.grossMarginMinor)}</p>
         {data.fullPageGrossMarginMinor===null&&
           <p role="note">এই পৃষ্ঠায় অসম্পূর্ণ বিল রয়েছে; সম্পূর্ণ পৃষ্ঠার মোট মার্জিন অজানা।</p>}
       </div>}
       {data.productMarginsOnPage.length>0&&<div aria-label="যাচাইকৃত পণ্যের মার্জিন">
         <h3>পণ্যভিত্তিক যাচাইকৃত মার্জিন — বর্তমান পৃষ্ঠা</h3>
         <table>
           <thead><tr><th>পণ্য (বিলের বিবরণ)</th><th>নিট বিক্রয়</th>
             <th>স্টক খরচ</th><th>গ্রস মার্জিন</th></tr></thead>
           <tbody>{data.productMarginsOnPage.map(product=><tr key={product.productId}>
             <td>{product.historicalLineDescription}<small>{product.lineCount}টি লাইন</small></td>
             <td>{money(product.netRevenueMinor)}</td>
             <td>{money(product.netPhysicalCogsMinor)}</td>
             <td>{money(product.grossMarginMinor)}</td>
           </tr>)}</tbody>
         </table>
         {data.productPreviewTruncated&&<p role="note">প্রথম ৫০টি পণ্য দেখানো হয়েছে;
           সম্পূর্ণ তালিকা এই পৃষ্ঠার বাইরে গণনা করা হয়নি।</p>}
       </div>}
     </div>
     <div className="ri06-margin-pages">
       <button type="button" className="secondary" disabled={page<=1}
         onClick={()=>setPage(v=>v-1)}>আগের পৃষ্ঠা</button>
       <span>পৃষ্ঠা {page}</span>
       <button type="button" className="secondary"
         disabled={BigInt(page*20)>=BigInt(data.totalInvoices)}
         onClick={()=>setPage(v=>v+1)}>পরের পৃষ্ঠা</button>
     </div>
   </>}
   <p className="ri06-margin-note">এই হিসাব বিল তৈরির তারিখ অনুযায়ী নির্বাচিত সময়সীমার,
     কিন্তু রিটার্ন ও ক্রেডিট দেখানো হয়েছে বর্তমান সার্ভার স্ন্যাপশট পর্যন্ত।
     এটি ঐতিহাসিক মাসশেষের হিসাব নয়। পণ্য ও যোগফল শুধু বর্তমান পৃষ্ঠার যাচাইকৃত বিলের।
     অসম্পূর্ণ খরচ, অনির্ধারিত রিটার্ন বা বাকি ডেলিভারির ক্ষেত্রে লাভ দেখানো হয় না।
     VAT/করসহ অসম্পূর্ণ রিটার্নেও মার্জিন দেখানো হয় না। কর্মচারী বেতন, ভাড়া, অন্যান্য ব্যয়,
     ব্যাংক বা নগদ সংগ্রহ এই গ্রস মার্জিনের অন্তর্ভুক্ত নয়।</p>
 </section>;
}
