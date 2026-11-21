import {useEffect,useRef,useState} from 'react';
import {newOrderKey,orderApi,OrderRequestError,partialRefundMinor} from '../order-delivery-api.js';
import type {RefundAllocationEvidence} from '../../shared/order-delivery-contract.js';
type Draft={paymentId:string;amountMinor:number;reason:string};
type Review=Omit<Draft,'amountMinor'>&{requestedMinor:number;invoiceId:string;sourceMethod:string;remainingSourceMinor:string;currentDueMinor:string;hypotheticalDueMinor:string;snapshotDigest:string;reviewOnly:true;postingAllowed:false;physicalCashDisbursed:false;externalReversalExecuted:false};
type Receipt=Review&{reviewId:string;recordedAt:string;status:'PENDING_CANONICAL_WRITER';replayed?:boolean};
const money=(v:string)=>'৳'+(BigInt(v)/100n)+'.'+String(BigInt(v)%100n).padStart(2,'0');
export function PaymentCorrectionReview({shopId,invoiceId,evidence,language}:{shopId:string;invoiceId:string;evidence:RefundAllocationEvidence;language:string}){
 const bn=language==='bn';
 const path='/orders/'+encodeURIComponent(invoiceId)+'/payment-correction-review';
 const [paymentId,setPaymentId]=useState(''),[amount,setAmount]=useState(''),[reason,setReason]=useState('');
 const [quote,setQuote]=useState<Review|null>(null),[history,setHistory]=useState<Receipt[]>([]),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const [pending,setPending]=useState(false);const attempt=useRef<{key:string;body:Draft&{snapshotDigest:string;reviewOnly:true}}|null>(null),sending=useRef(false);
 useEffect(()=>{let live=true;void orderApi<{reviews:Receipt[]}>(shopId,path).then(r=>{if(live&&Array.isArray(r.reviews))setHistory(r.reviews);}).catch(()=>{});return()=>{live=false;};},[shopId,path]);
 const clear=()=>{setQuote(null);setMessage('');};
 const canEdit=evidence.available&&!busy&&!pending;
 async function preview(){
  const amountMinor=partialRefundMinor(amount);
  if(sending.current||!canEdit||!paymentId||amountMinor===null||amountMinor<=0||reason.trim().length<8)return;
  const body={paymentId,amountMinor,reason:reason.trim()};sending.current=true;setBusy(true);clear();
  try{
   const r=await orderApi<Review>(shopId,path+'/preview',{method:'POST',body});
   if(r.invoiceId!==invoiceId||r.paymentId!==paymentId||r.requestedMinor!==amountMinor||!/^\d+$/.test(r.currentDueMinor)||!/^\d+$/.test(r.hypotheticalDueMinor)||r.reviewOnly!==true||r.postingAllowed!==false||r.externalReversalExecuted!==false||r.physicalCashDisbursed!==false||!/^[a-f0-9]{64}$/.test(r.snapshotDigest))throw Error('Correction preview not verified');
   setQuote(r);
  }catch(e){setMessage((e as Error).message);}finally{sending.current=false;setBusy(false);}
 }
 async function record(){
  if(sending.current||(!attempt.current&&!quote))return;
  if(!attempt.current){const amountMinor=partialRefundMinor(amount);if(amountMinor===null)return;
   attempt.current={key:newOrderKey(),body:{paymentId,amountMinor,reason:reason.trim(),snapshotDigest:quote!.snapshotDigest,reviewOnly:true}};
  }
  const a=attempt.current;sending.current=true;setBusy(true);setPending(true);setMessage('');
  try{
   const r=await orderApi<Receipt>(shopId,path,{method:'POST',body:a.body,key:a.key});
   if(!r.reviewId||r.invoiceId!==invoiceId||r.paymentId!==a.body.paymentId||r.snapshotDigest!==a.body.snapshotDigest||r.requestedMinor!==a.body.amountMinor||r.status!=='PENDING_CANONICAL_WRITER'||r.reviewOnly!==true||r.postingAllowed!==false||r.physicalCashDisbursed!==false||r.externalReversalExecuted!==false)throw Error('Correction review receipt not verified; retry same request.');
   setHistory(h=>[r,...h.filter(x=>x.reviewId!==r.reviewId)]);attempt.current=null;setPending(false);setQuote(null);setAmount('');setReason('');
   setMessage(bn?'পর্যালোচনা নথিভুক্ত হয়েছে; টাকা বা বকেয়া পরিবর্তন হয়নি।':'Review recorded; no payment or due changed.');
  }catch(e){setMessage((e as Error).message);
   if(e instanceof OrderRequestError&&e.status>=400&&e.status<500&&e.status!==408&&e.status!==429){attempt.current=null;setPending(false);setQuote(null);}
  }finally{sending.current=false;setBusy(false);}
 }
 return <section aria-label="Payment correction review">
  <h3>{bn?'Payment Correction — পর্যালোচনা':'Payment correction — evidence review'}</h3>
  <p>{bn?'শুধু যাচাই ও নথিভুক্তি; টাকা ফেরত, আদায় সংশোধন বা বকেয়া পরিবর্তন এখন হবে না।':'Review only; no refund, payment correction or due change is executed.'}</p>
  <label>{bn?'মূল আদায়':'Original payment'}<select aria-label="Correction original payment" value={paymentId} disabled={!canEdit} onChange={e=>{clear();setPaymentId(e.target.value);}}><option value="">—</option>{evidence.sources.filter(s=>BigInt(s.remainingMinor)>0n).map(s=><option key={s.paymentId} value={s.paymentId}>{s.method} · {s.receivedAt.slice(0,10)} · {money(s.remainingMinor)} · {s.paymentId.slice(0,8)}</option>)}</select></label>
  <label>{bn?'প্রস্তাবিত সংশোধনের টাকা':'Proposed correction amount'}<input aria-label="Correction amount" inputMode="decimal" value={amount} disabled={!canEdit} onChange={e=>{clear();setAmount(e.target.value);}}/></label>
  <label>{bn?'কারণ':'Reason'}<textarea aria-label="Correction reason" value={reason} maxLength={300} disabled={!canEdit} onChange={e=>{clear();setReason(e.target.value);}}/></label>
  <button type="button" disabled={!canEdit||!paymentId||!partialRefundMinor(amount)||reason.trim().length<8} onClick={()=>void preview()}>{bn?'সংশোধনের প্রভাব যাচাই':'Preview correction'}</button>
  {quote&&<p>{bn?'বর্তমান বকেয়া':'Current due'} {money(quote.currentDueMinor)} · {bn?'সংশোধন হলে সম্ভাব্য বকেয়া':'Hypothetical due'} {money(quote.hypotheticalDueMinor)}</p>}
  {(quote||pending)&&<button type="button" disabled={busy} onClick={()=>void record()}>{pending?(bn?'একই অনুরোধ আবার চেষ্টা':'Retry same review'):(bn?'শুধু পর্যালোচনা নথিভুক্ত':'Record review only')}</button>}
  {message&&<p role="status">{message}</p>}
  {history.map(r=><p key={r.reviewId}>{r.recordedAt.slice(0,10)} · {r.sourceMethod} · {money(String(r.requestedMinor))} · {bn?'পর্যালোচনা বাকি (কোনো লেনদেন হয়নি)':'Pending canonical writer; no money posted'}</p>)}
 </section>;
}
