/** Owner-only read-only refund decision evidence for original cooked food.
 * Never show a usable money-post action until source-locked refund/GL writer
 * is certified. Original ingredient stock is never refundable as raw stock.
 */
import React,{useEffect,useState} from 'react';

type Readiness={
 invoiceId:string;ticketId:string;invoiceStatus:string;ticketStatus:string;
 originalTotalMinor:string;recordedPaidMinor:string;preparedCostMinor:string;
 costGlLinkMinor:string;preparedBatchCount:string;sourceReadyForManualReview:boolean;
 canRecordRefund:false;canUseRetailRefund:false;canRestoreRawIngredients:false;
 paymentSentOrBankSettled:false;previewOnly:true;blockers:string[];
};
const label:Record<string,string>={
 ORIGINAL_RESTAURANT_INVOICE_NOT_POSTED:'মূল Invoice/Ticket এখন Posted/Billed অবস্থায় নেই।',
 TRACKED_CREDIT_OR_DELIVERY_UNSUPPORTED:'বাকি/ডেলিভারির অর্থ ও স্টক হিসাব আলাদা যাচাই প্রয়োজন।',
 ORIGINAL_PAYMENT_COVERAGE_UNVERIFIED:'বিলের সম্পূর্ণ টাকা ও Original Payment মেলেনি।',
 PAYMENT_CORRECTION_REQUIRES_SPECIALIST:'Payment Correction থাকায় বিশেষ reconciliation প্রয়োজন।',
 RETURN_OR_REFUND_ALREADY_EXISTS:'আগে Return বা Refund রেকর্ড হয়েছে।',
 PREPARED_STOCK_COST_GL_OR_SOLD_SOURCE_INCOMPLETE:'Prepared Batch, Stock Cost, GL ও FOOD_SOLD source মেলেনি।',
 CERTIFIED_NONRESTOCK_CASH_AND_GL_REFUND_WRITER_MISSING:
 'আলাদা Non-restocking Refund Cash/GL writer-এর Production অনুমোদন বাকি।'
};
export function RestaurantRefundReadinessPanel({shopId,ticketId}:{
 shopId:string;ticketId:string
}){
 const [source,setSource]=useState<Readiness|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{setSource(null);setError('');setBusy(false)},[shopId,ticketId]);
 const load=async()=>{
  if(busy)return;setBusy(true);setError('');setSource(null);
  try{
   const url='/api/shops/'+encodeURIComponent(shopId)+'/restaurant/tickets/'
    +encodeURIComponent(ticketId)+'/refund-readiness';
   const response=await fetch(url,{credentials:'same-origin',cache:'no-store',
    redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}});
   const unknown:unknown=await response.json().catch(()=>null);
   if(!response.ok)throw Error('REFUND_READINESS_HTTP_'+response.status);
   const data=unknown as Readiness|null;
   if(!data||data.ticketId!==ticketId||data.canRecordRefund!==false||
      data.canRestoreRawIngredients!==false||data.previewOnly!==true||
      !Array.isArray(data.blockers)||data.blockers.length===0)
    throw Error('UNTRUSTED_REFUND_SOURCE');
   setSource(data);
  }catch(e){setError('Refund source যাচাই হয়নি ('+(e as Error).message+'). Refresh করে পুনরায় দেখুন।')}
  finally{setBusy(false)}
 };
 return <section className="restaurant-readiness" aria-label="Prepared Restaurant Refund Reconciliation">
  <h4>Restaurant Refund / Void — Original Source Review</h4>
  <p>রান্না করা খাবারের Refund হলে কাঁচা উপকরণ Stock-এ ফেরত যাবে না। এটি শুধু Invoice, Payment, Food Cost ও GL reconciliation preview; টাকা ফেরত দেওয়া হয় না।</p>
  <button type="button" className="btn-secondary" disabled={busy} onClick={()=>void load()}>
   {busy?'মূল হিসাব যাচাই হচ্ছে…':'Refund / Void হিসাব যাচাই'}
  </button>
  {error&&<p role="alert">{error}</p>}
  {source&&<div className="restaurant-readiness-results" role="region" aria-label="Original cooked food refund source">
   <strong>Refund posting: BLOCKED · Review only</strong>
   <p>Invoice: {source.invoiceId.slice(0,12)}… · {source.invoiceStatus}</p>
   <table><tbody>
    <tr><th>Original Bill</th><td>{source.originalTotalMinor} minor units</td></tr>
    <tr><th>Recorded Collection</th><td>{source.recordedPaidMinor} minor units</td></tr>
    <tr><th>Prepared Food Cost</th><td>{source.preparedCostMinor} minor units</td></tr>
    <tr><th>GL-linked Cost</th><td>{source.costGlLinkMinor} minor units</td></tr>
    <tr><th>Preparation Batches</th><td>{source.preparedBatchCount}</td></tr>
   </tbody></table>
   <strong>{source.sourceReadyForManualReview?'মূল Source পর্যালোচনার উপযোগী':'মূল হিসাব অসম্পূর্ণ'}</strong>
   <ul>{source.blockers.map(code=><li key={code}>{label[code]??code}</li>)}</ul>
   <p>নতুন Refund কিংবা raw Stock Return এ পৃষ্ঠা থেকে সম্ভব নয়। একবার Refund request দেওয়া থাকলে পুনরায় টাকা ফেরতের নির্দেশ দেবেন না।</p>
  </div>}
 </section>;
}
