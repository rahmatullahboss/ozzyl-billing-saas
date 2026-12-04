import React,{useEffect,useRef,useState} from 'react';
import {isVerifiedMarginComparisonSnapshot,type ComparisonSnapshot} from './ri06-comparison-integrity.js';
import {VerifiedDailyMonthlyMarginPanel} from './VerifiedDailyMonthlyMarginPanel.js';
import {verifiedMarginPageCsv} from './ri06-margin-page-csv.js';
import {Capacitor} from '@capacitor/core';
import {Filesystem,Directory,Encoding} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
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
type ProductMargin={productId:string;historicalLineDescription:string;lineCount:number;
 netRevenueMinor:string;netPhysicalCogsMinor:string;grossMarginMinor:string};
type Response={
 shopId:string;windowDays:30|60|90;page:number;limit:number;
 totalInvoices:string;verifiedInvoicesOnPage:number;unknownInvoicesOnPage:number;
 reportWindowBasis:'INVOICE_ISSUED_AT_DHAKA_DAY';
 returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT';collectionIncluded:false;
 unknownReasonsOnPage:Partial<Record<Coverage,number>>;
 verifiedOnlyTotalsOnPage:{netRevenueMinor:string;netPhysicalCogsMinor:string;grossMarginMinor:string};
 fullPageGrossMarginMinor:string|null;
 productCoverageBasis:'VERIFIED_INVOICES_CURRENT_PAGE_ONLY';
 productCountOnPage:number;productPreviewTruncated:boolean;
 productMarginsOnPage:ProductMargin[];
 invoices:Invoice[];auditedNetProfit:false;coverageBasis:'CURRENT_PAGE_ONLY';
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

function productPreviewMatchesPage(response:Response){
 if(response.productPreviewTruncated)
   return response.productMarginsOnPage.length===50&&response.productCountOnPage>50;
 try{
   let revenue=0n,cogs=0n,margin=0n;
   for(const p of response.productMarginsOnPage){
     if(!p.productId||!Number.isSafeInteger(p.lineCount)||p.lineCount<1)
       return false;
     const r=BigInt(p.netRevenueMinor),c=BigInt(p.netPhysicalCogsMinor),
       m=BigInt(p.grossMarginMinor);
     if(r<0n||c<0n||r-c!==m)return false;
     revenue+=r;cogs+=c;margin+=m;
   }
   return revenue===BigInt(response.verifiedOnlyTotalsOnPage.netRevenueMinor)&&
     cogs===BigInt(response.verifiedOnlyTotalsOnPage.netPhysicalCogsMinor)&&
     margin===BigInt(response.verifiedOnlyTotalsOnPage.grossMarginMinor);
 }catch{return false;}
}

/** RI-06 is a read-only source-evidence preview, never an audited net profit. */
export function VerifiedGrossMarginPanel({shopId}:{shopId:string}){
 const [days,setDays]=useState<30|60|90>(30);
 const [page,setPage]=useState(1);
 const [data,setData]=useState<Response|null>(null);
 const [error,setError]=useState('');
 const [reload,setReload]=useState(0);
 const compareAbort=useRef<AbortController|null>(null);
 const [comparison,setComparison]=useState<ComparisonSnapshot|null>(null);
 const [compareError,setCompareError]=useState('');
 const [compareLoading,setCompareLoading]=useState(false);
 useEffect(()=>{
   const controller=new AbortController();let alive=true;
   setError('');setData(null);
   void fetch('/api/shops/'+encodeURIComponent(shopId)+
      '/retail/cogs/verified-margin?days='+days+'&page='+page+'&limit=20',
     {credentials:'same-origin',headers:{'x-ozzyl-client':'1'},signal:controller.signal})
     .then(async r=>{
       const json=await r.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
       if(!r.ok)throw Error(json.message||'রিপোর্ট পাওয়া যায়নি');
       const response=json as Response;
       if(response.auditedNetProfit!==false||
          response.coverageBasis!=='CURRENT_PAGE_ONLY'||
          response.reportWindowBasis!=='INVOICE_ISSUED_AT_DHAKA_DAY'||
          response.returnBasis!=='LIFETIME_RECORDED_AS_OF_SNAPSHOT'||
          response.collectionIncluded!==false||
          !Array.isArray(response.invoices)||
          !Number.isSafeInteger(response.verifiedInvoicesOnPage)||
          !Number.isSafeInteger(response.unknownInvoicesOnPage)||
          response.verifiedInvoicesOnPage<0||response.unknownInvoicesOnPage<0||
          response.verifiedInvoicesOnPage+response.unknownInvoicesOnPage!==response.invoices.length||
          (response.unknownInvoicesOnPage>0&&response.fullPageGrossMarginMinor!==null)||
          response.productCoverageBasis!=='VERIFIED_INVOICES_CURRENT_PAGE_ONLY'||
          !Array.isArray(response.productMarginsOnPage)||
          !Number.isSafeInteger(response.productCountOnPage)||
          response.productCountOnPage<response.productMarginsOnPage.length||
          response.productCountOnPage<0||response.productMarginsOnPage.length>50||
          response.productPreviewTruncated!==(response.productCountOnPage>50)||
          (response.verifiedInvoicesOnPage===0&&response.productCountOnPage>0)||
          !productPreviewMatchesPage(response))
         throw Error('রিপোর্টের হিসাব ও যাচাইয়ের তথ্য মেলেনি');
       return response;
     })
     .then(json=>{if(alive)setData(json);})
     .catch(e=>{if(alive&&!(e instanceof Error&&e.name==='AbortError'))
       setError((e as Error).message);});
   return()=>{alive=false;controller.abort();};
 },[shopId,days,page,reload]);
 useEffect(()=>{
   setComparison(null);setCompareError('');setCompareLoading(false);
   return()=>compareAbort.current?.abort();
 },[shopId]);
 const exportCurrentPage=async()=>{
   if(!data)return;
   try{
     const csv=verifiedMarginPageCsv(data);
     const filename='ozzyl-verified-margin-'+days+'d-page-'+page+'.csv';
     if(Capacitor.getPlatform()==='android'){
       const possible=await Share.canShare();
       if(!possible.value)throw Error('Android Share unavailable');
       const file=await Filesystem.writeFile({
         path:filename,data:csv,encoding:Encoding.UTF8,directory:Directory.Cache
       });
       await Share.share({
         title:'Ozzyl Billing — Verified Gross Margin (current page only)',
         url:file.uri,dialogTitle:'শুধু এই পৃষ্ঠার CSV সংরক্ষণ বা শেয়ার করুন'
       });
       return;
     }
     const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
     try{
       const link=document.createElement('a');
       link.href=url;link.download=filename;
       document.body.appendChild(link);link.click();link.remove();
     }finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
   }catch{setError('এই পৃষ্ঠার CSV তথ্য যাচাই বা শেয়ার করা যায়নি');}
 };
 const requestComparison=()=>{
   compareAbort.current?.abort();
   const controller=new AbortController();
   compareAbort.current=controller;
   setCompareLoading(true);setCompareError('');setComparison(null);
   void fetch('/api/shops/'+encodeURIComponent(shopId)+
       '/retail/cogs/verified-margin-comparison',
      {credentials:'same-origin',headers:{'x-ozzyl-client':'1'},signal:controller.signal})
     .then(async r=>{
       const json=await r.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
       if(!r.ok)throw Error(json.message||'তুলনা পাওয়া যায়নি');
       if(!isVerifiedMarginComparisonSnapshot(json))
         throw Error('সময়সীমার তুলনার তথ্য মেলেনি');
       return json;
     })
     .then(json=>{if(!controller.signal.aborted)setComparison(json);})
     .catch(e=>{if(!controller.signal.aborted)
       setCompareError((e as Error).message);})
     .finally(()=>{if(!controller.signal.aborted)setCompareLoading(false);});
 };
 return <section className="panel ri06-margin" aria-label="প্রমাণিত গ্রস মার্জিন">
   <header className="ri06-margin-head">
     <div><h2>গ্রস মার্জিন যাচাই</h2>
       <p>শুধু উৎস-প্রমাণিত বিলের বিক্রয়মূল্য ও বাস্তব স্টক খরচের পার্থক্য। এটি নিট লাভ নয়।</p></div>
     <div className="ri06-margin-actions">
       <label>সময়সীমা
         <select value={days} onChange={e=>{setDays(Number(e.target.value) as 30|60|90);setPage(1);}}>
           <option value={30}>শেষ ৩০ দিন</option>
           <option value={60}>শেষ ৬০ দিন</option>
           <option value={90}>শেষ ৯০ দিন</option>
         </select>
       </label>
       <button type="button" className="secondary"
         disabled={!data||data.invoices.length===0}
         onClick={()=>{void exportCurrentPage();}}>এই পৃষ্ঠা CSV (পূর্ণ দোকান নয়)</button>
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
       অসম্পূর্ণ প্রমাণের কারণ (এই পৃষ্ঠা): {' '}
       {Object.entries(data.unknownReasonsOnPage)
         .filter(([,count])=>typeof count==='number'&&count>0)
         .map(([reason,count])=>(explanations[reason as Coverage]??'অযাচাইকৃত')+
           ' '+String(count)+'টি').join(' · ')}
     </p>}
     <div className="ri06-margin-summary" role="status">
       <strong>শুধু এই পৃষ্ঠার প্রমাণিত বিলের উপ-মোট:</strong>
       {' '}বিক্রয় {money(data.verifiedOnlyTotalsOnPage.netRevenueMinor)},
       {' '}স্টক খরচ {money(data.verifiedOnlyTotalsOnPage.netPhysicalCogsMinor)},
       {' '}গ্রস মার্জিন {money(data.verifiedOnlyTotalsOnPage.grossMarginMinor)}।
       {' '}<strong>পৃষ্ঠার সব বিলের গ্রস মার্জিন:</strong>
       {' '}{data.fullPageGrossMarginMinor===null?'তথ্য অসম্পূর্ণ':money(data.fullPageGrossMarginMinor)}।
       <small>এটি পুরো ৩০/৬০/৯০ দিনের মোট নয়; অসম্পূর্ণ বিলকে শূন্য খরচ ধরা হয়নি।</small>
       <small>সময় নির্বাচন বিল ইস্যুর ঢাকা তারিখ অনুযায়ী; ওই বিলের পরে নথিভুক্ত ফেরতও বর্তমান snapshot পর্যন্ত গণনায় আসে। টাকা আদায়ের তারিখ বা Cash Collection এই মার্জিন নয়।</small>
     </div>
     <div className="ri06-margin-scroll">
       <table>
         <thead><tr><th>বিল</th><th>নিট বিক্রয়</th><th>নিট স্টক খরচ</th>
           <th>গ্রস মার্জিন</th><th>হার</th><th>যাচাই</th></tr></thead>
         <tbody>{data.invoices.map(row=><tr key={row.invoiceId}>
           <td><strong>#{row.invoiceNumber}</strong>
             <small>{new Date(row.issuedAt).toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka'})}</small></td>
           <td>{row.netRevenueMinor===null?'তথ্য অসম্পূর্ণ':money(row.netRevenueMinor)}</td>
           <td>{row.netPhysicalCogsMinor===null?'তথ্য অসম্পূর্ণ':money(row.netPhysicalCogsMinor)}</td>
           <td>{row.grossMarginMinor===null?'তথ্য অসম্পূর্ণ':money(row.grossMarginMinor)}</td>
           <td>{rate(row.grossMarginRateBps)}</td>
           <td>{explanations[row.coverage]}</td>
         </tr>)}</tbody>
       </table>
       {!data.invoices.length&&<p>এই সময়সীমায় কোনো বিল পাওয়া যায়নি।</p>}
     </div>
     <section className="ri06-margin-product-preview" aria-label="উৎস-প্রমাণিত পণ্য মার্জিন">
       <h3>পণ্যভিত্তিক প্রমাণিত গ্রস মার্জিন — এই পৃষ্ঠা</h3>
       <p>শুধু এই পৃষ্ঠার প্রমাণিত বিল; অসম্পূর্ণ তথ্যের বিল বা পণ্য বাদ রয়েছে।
          পণ্যের নামটি মূল বিলের সংরক্ষিত তথ্য থেকে নেওয়া। পুরো সময়সীমার মোট লাভ নয়।</p>
       {data.productMarginsOnPage.length>0&&<div className="ri06-margin-scroll">
         <table>
           <thead><tr><th>পণ্য (বিলের নাম)</th><th>নিট বিক্রয়</th>
             <th>স্টক খরচ</th><th>গ্রস মার্জিন</th></tr></thead>
           <tbody>{data.productMarginsOnPage.map(p=><tr key={p.productId}>
             <td><strong>{p.historicalLineDescription}</strong>
               <small title={p.productId}>{p.productId.slice(0,8)} · {p.lineCount} লাইন</small></td>
             <td>{money(p.netRevenueMinor)}</td>
             <td>{money(p.netPhysicalCogsMinor)}</td>
             <td>{money(p.grossMarginMinor)}</td>
           </tr>)}</tbody>
         </table>
       </div>}
       {data.productMarginsOnPage.length===0&&<p>এই পৃষ্ঠায় প্রমাণিত পণ্যের মার্জিন নেই।</p>}
       {data.productPreviewTruncated&&<p>এখানে সর্বোচ্চ ৫০টি পণ্য দেখানো হচ্ছে;
         এই পৃষ্ঠায় প্রমাণিত পণ্য মোট {data.productCountOnPage}টি।</p>}
     </section>
     <div className="ri06-margin-pages">
       <button type="button" className="secondary" disabled={page<=1}
         onClick={()=>setPage(v=>v-1)}>আগের পৃষ্ঠা</button>
       <span>পৃষ্ঠা {page}</span>
       <button type="button" className="secondary"
         disabled={BigInt(page*20)>=BigInt(data.totalInvoices)}
         onClick={()=>setPage(v=>v+1)}>পরের পৃষ্ঠা</button>
     </div>
   </>}
   <section className="ri06-margin-comparison" aria-label="সময়সীমাভিত্তিক গ্রস মার্জিন তুলনা">
     <h3>৩০/৬০/৯০ দিনের সম্পূর্ণ সময়সীমার তুলনা</h3>
     <p>ঢাকার বিল ইস্যুর তারিখ অনুযায়ী বর্তমান সময়সীমা বনাম ঠিক আগের সমদৈর্ঘ্যের সময়সীমা।
       পরে হওয়া রিটার্ন বর্তমান snapshot পর্যন্ত ধরা হয়, এটি ঐতিহাসিক মাসশেষের হিসাব নয়।</p>
     <button type="button" className="secondary" disabled={compareLoading}
       onClick={requestComparison}>
       {compareLoading?'১৮০ দিনের উৎস-প্রমাণ যাচাই হচ্ছে…':'৩০/৬০/৯০ দিনের তুলনা যাচাই করুন'}
     </button>
     {compareError&&<p role="alert" className="alert error">{compareError}</p>}
     {comparison?.reportState==='TOO_LARGE'&&<p role="status">
       এই দোকানে শেষ ১৮০ দিনে {comparison.totalInvoices}টি বিল রয়েছে।
       নিরাপদ সীমা {comparison.scanLimit}টি হওয়ায় কোনো আংশিক মোট বা লাভ দেখানো হচ্ছে না।
     </p>}
     {comparison?.reportState==='COMPLETE_SCAN'&&
       <div className="ri06-margin-scroll">
         <p>১৮০ দিনে {comparison.scannedInvoices}টি বিল পরীক্ষা হয়েছে।
           অসম্পূর্ণ প্রমাণ থাকলে পুরো সময়সীমার লাভের তথ্য অসম্পূর্ণ থাকবে।</p>
         <table>
           <thead><tr><th>দিন</th><th>বর্তমান</th><th>আগের সমদৈর্ঘ্য</th>
             <th>পরিবর্তন</th><th>হার</th></tr></thead>
           <tbody>{comparison.comparisons?.map(item=><tr key={item.days}>
             <td>{item.days}</td>
             <td>{item.current.fullPeriodGrossMarginMinor===null?'তথ্য অসম্পূর্ণ':
               money(item.current.fullPeriodGrossMarginMinor)}
               <small>{item.current.verifiedInvoices}/{item.current.invoices} যাচাই হয়েছে</small></td>
             <td>{item.previous.fullPeriodGrossMarginMinor===null?'তথ্য অসম্পূর্ণ':
               money(item.previous.fullPeriodGrossMarginMinor)}
               <small>{item.previous.verifiedInvoices}/{item.previous.invoices} যাচাই হয়েছে</small></td>
             <td>{item.verifiedGrossMarginChangeMinor===null?'তথ্য অসম্পূর্ণ':
               money(item.verifiedGrossMarginChangeMinor)}</td>
             <td>{item.grossMarginChangeBps===null?'—':rate(item.grossMarginChangeBps)}</td>
           </tr>)}</tbody>
         </table>
       </div>}
     <p className="ri06-margin-note">বড় দোকানে পূর্ণ সময়সীমার নির্ভরযোগ্য হিসাব পাওয়া না গেলে মোট দেখানো হবে না। এখানে টাকা আদায় বা নিট লাভের তুলনা করা হয় না।</p>
   </section>
   <VerifiedDailyMonthlyMarginPanel shopId={shopId}/>
   <p className="ri06-margin-note">অসম্পূর্ণ খরচ, অনির্ধারিত রিটার্ন বা বাকি ডেলিভারির ক্ষেত্রে লাভ দেখানো হয় না।
     VAT/করসহ অসম্পূর্ণ রিটার্নেও মার্জিন দেখানো হয় না। কর্মচারী বেতন, ভাড়া, অন্যান্য ব্যয়,
     ব্যাংক বা নগদ সংগ্রহ এই গ্রস মার্জিনের অন্তর্ভুক্ত নয়।</p>
 </section>;
}
