import {useEffect,useRef,useState} from 'react';
import {useLanguage} from '../i18n.js';
import './pharmacy-invoice-history.css';

type Allocation={batchSaleEventId:string;batchId:string;batchNumber:string;expiresOn:string;manufacturer:string|null;
  invoiceLineId:string;description:string;lineNo:number;locationId:string|null;originalReceiptLineId:string|null;
  soldBase:string;returnedBase:string;remainingBase:string;recordedAt:string};
type Result={invoiceId:string;allocations:Allocation[];nextOffset:number|null;costBasis:string};

/** Owner-only historical evidence; intentionally separate from customer receipt/print and finance totals. */
export function PharmacyInvoiceHistory({shopId,invoiceId,revision}:{shopId:string;invoiceId:string;revision?:string}){
 const {language}=useLanguage(),bn=language==='bn';
 const [open,setOpen]=useState(false),[page,setPage]=useState<Result|null>(null);
 const [offset,setOffset]=useState(0),[reload,setReload]=useState(0);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const generation=useRef(0);
 useEffect(()=>{
   if(!open)return;
   const seq=++generation.current,controller=new AbortController();
   setBusy(true);setPage(null);setError('');
   const path='/api/shops/'+encodeURIComponent(shopId)+'/pharmacy/invoices/'+encodeURIComponent(invoiceId)+'/batch-allocations?limit=50&offset='+offset;
   void fetch(path,{credentials:'same-origin',headers:{'x-ozzyl-client':'1'},signal:controller.signal})
    .then(async response=>{
      const data=await response.json();
      if(!response.ok)throw Error(response.status===404?'UNAVAILABLE':String(data.code??'PHARMACY_REQUEST_FAILED'));
      if(data.invoiceId!==invoiceId||!Array.isArray(data.allocations)||data.costBasis!=='ORIGINAL_GRN_NOT_POSTED_COGS'||
        data.allocations.some((a:Allocation)=>!/^\d+$/.test(a.soldBase)||!/^\d+$/.test(a.returnedBase)||!/^\d+$/.test(a.remainingBase)||
          BigInt(a.soldBase)!==BigInt(a.returnedBase)+BigInt(a.remainingBase))||
        (data.nextOffset!==null&&(!Number.isSafeInteger(data.nextOffset)||data.nextOffset<=offset)))throw Error('PHARMACY_HISTORY_INCONSISTENT');
      if(generation.current===seq&&!controller.signal.aborted)setPage(data as Result);
    }).catch(e=>{if(generation.current===seq&&!controller.signal.aborted)setError(String(e.message));})
     .finally(()=>{if(generation.current===seq&&!controller.signal.aborted)setBusy(false);});
   return()=>{controller.abort();generation.current++;};
 },[open,shopId,invoiceId,revision,offset,reload]);
 return <section className="pharmacy-invoice-history" aria-label={bn?'মূল ওষুধ ব্যাচ ইতিহাস':'Original medicine batch history'}>
   <button type="button" className="secondary" aria-expanded={open} onClick={()=>{setOpen(v=>!v);setOffset(0);setPage(null);setError('');}}>
     {bn?'মূল ওষুধ ব্যাচ ইতিহাস':'Original medicine batch history'} {open?'−':'+'}</button>
   {open&&<div>
     <p>{bn?'মূল বিক্রির ব্যাচ ও পরিমাণ; বর্তমান বিক্রয়যোগ্য স্টক বা হিসাবভুক্ত COGS নয়।':'Original sale batches and quantities; not current saleable stock or posted COGS.'}</p>
     {busy&&<p role="status">{bn?'ব্যাচ ইতিহাস লোড হচ্ছে…':'Loading batch history…'}</p>}
     {error&&<p role="alert">{error==='UNAVAILABLE'?(bn?'ব্যাচ ইতিহাস অনুপলব্ধ।':'Batch history is unavailable.'):(bn?'ব্যাচ ইতিহাস যাচাই করা যায়নি।':'Batch history could not be verified.')} <button type="button" className="secondary" onClick={()=>setReload(v=>v+1)}>{bn?'আবার চেষ্টা':'Retry'}</button></p>}
     {page&&page.allocations.length===0&&<p role="status">{bn?'এই মেমোতে কোনো রেকর্ডকৃত ওষুধ ব্যাচ বরাদ্দ নেই।':'No recorded medicine batch allocations for this invoice.'}</p>}
     {page&&page.allocations.length>0&&<div className="pharmacy-history-scroll"><table><thead><tr>
       { (bn?['পণ্য / ব্যাচ','মেয়াদ','প্রস্তুতকারক','বিক্রি (পিস)','ফেরত (পিস)','অবশিষ্ট বিক্রি (পিস)','মূল GRN / লোকেশন']:['Item / batch','Expiry','Manufacturer','Sold (pcs)','Returned (pcs)','Net sold (pcs)','Original GRN / location']).map(h=><th key={h} scope="col">{h}</th>)}
     </tr></thead><tbody>{page.allocations.map(a=><tr key={a.batchSaleEventId}>
       <td>{a.description||a.invoiceLineId} <strong>{a.batchNumber}</strong></td>
       <td>{a.expiresOn}</td><td>{a.manufacturer??'—'}</td><td>{a.soldBase}</td><td>{a.returnedBase}</td><td>{a.remainingBase}</td>
       <td><small>{a.originalReceiptLineId??'—'} / {a.locationId??'—'}</small></td>
     </tr>)}</tbody></table></div>}
     {page&&(offset>0||page.nextOffset!==null)&&<div className="pharmacy-history-pages">
       <button type="button" className="secondary" disabled={offset===0} onClick={()=>setOffset(v=>Math.max(0,v-50))}>{bn?'আগের':'Previous'}</button>
       <button type="button" className="secondary" disabled={page.nextOffset===null} onClick={()=>{if(page.nextOffset!==null)setOffset(page.nextOffset);}}>{bn?'পরের':'Next'}</button>
     </div>}
   </div>}
 </section>;
}
