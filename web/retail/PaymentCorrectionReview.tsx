import {useEffect,useRef,useState} from 'react';
import {newOrderKey,orderApi,OrderRequestError,partialRefundMinor} from '../order-delivery-api.js';
import type {RefundAllocationEvidence} from '../../shared/order-delivery-contract.js';
type Draft={paymentId:string;amountMinor:number;reason:string;targetMethod?:'MANUAL_BANK'|'MANUAL_MOBILE'};
type Review=Omit<Draft,'amountMinor'>&{requestedMinor:number;invoiceId:string;sourceMethod:string;remainingSourceMinor:string;currentDueMinor:string;hypotheticalDueMinor:string;snapshotDigest:string;reviewOnly:true;postingAllowed:false;physicalCashDisbursed:false;externalReversalExecuted:false;targetMethod?:'MANUAL_BANK'|'MANUAL_MOBILE'};
type Receipt=Review&{reviewId:string;recordedAt:string;status:'PENDING_CANONICAL_WRITER'|'WITHDRAWN'|'POSTED_NONCASH_CORRECTION'|'POSTED_NONCASH_METHOD_RECLASSIFICATION';replayed?:boolean;withdrawalId?:string;withdrawnAt?:string;withdrawalReason?:string;compensatingPaymentId?:string;reclassifiedPaymentId?:string;postedAt?:string};
const money=(v:string)=>'৳'+(BigInt(v)/100n)+'.'+String(BigInt(v)%100n).padStart(2,'0');
export function PaymentCorrectionReview({shopId,invoiceId,evidence,language}:{shopId:string;invoiceId:string;evidence:RefundAllocationEvidence;language:string}){
 const bn=language==='bn';
 const path='/orders/'+encodeURIComponent(invoiceId)+'/payment-correction-review';
 const [paymentId,setPaymentId]=useState(''),[amount,setAmount]=useState(''),[reason,setReason]=useState('');
 const [correctionKind,setCorrectionKind]=useState<'AMOUNT'|'METHOD'>('AMOUNT');
 const [targetMethod,setTargetMethod]=useState<'MANUAL_BANK'|'MANUAL_MOBILE'>('MANUAL_MOBILE');
 const [quote,setQuote]=useState<Review|null>(null),[history,setHistory]=useState<Receipt[]>([]),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const [pending,setPending]=useState(false);const attempt=useRef<{key:string;body:Draft&{snapshotDigest:string;reviewOnly:true}}|null>(null),sending=useRef(false);
 useEffect(()=>{let live=true;void orderApi<{reviews:Receipt[]}>(shopId,path).then(r=>{if(live&&Array.isArray(r.reviews))setHistory(r.reviews);}).catch(()=>{});return()=>{live=false;};},[shopId,path]);
 const [withdrawId,setWithdrawId]=useState(''),[withdrawReason,setWithdrawReason]=useState('');
 const withdrawal=useRef<{reviewId:string;reason:string;key:string}|null>(null);
 const posting=useRef<{reviewId:string;key:string;snapshotDigest:string}|null>(null);
 const clear=()=>{setQuote(null);setMessage('');};
 const canEdit=evidence.available&&!busy&&!pending&&!withdrawId;
 async function preview(){
  const amountMinor=partialRefundMinor(amount);
  if(sending.current||!canEdit||!paymentId||amountMinor===null||amountMinor<=0||reason.trim().length<8)return;
  const body:Draft={paymentId,amountMinor,reason:reason.trim(),...(correctionKind==='METHOD'?{targetMethod}:{})};sending.current=true;setBusy(true);clear();
  try{
   const r=await orderApi<Review>(shopId,path+'/preview',{method:'POST',body});
   if(r.invoiceId!==invoiceId||r.paymentId!==paymentId||r.requestedMinor!==amountMinor||!/^\d+$/.test(r.currentDueMinor)||!/^\d+$/.test(r.hypotheticalDueMinor)||r.reviewOnly!==true||r.postingAllowed!==false||r.externalReversalExecuted!==false||r.physicalCashDisbursed!==false||r.targetMethod!==body.targetMethod||!/^[a-f0-9]{64}$/.test(r.snapshotDigest))throw Error('Correction preview not verified');
   setQuote(r);
  }catch(e){setMessage((e as Error).message);}finally{sending.current=false;setBusy(false);}
 }
 async function record(){
  if(sending.current||withdrawId||(!attempt.current&&!quote))return;
  if(!attempt.current){const amountMinor=partialRefundMinor(amount);if(amountMinor===null)return;
   attempt.current={key:newOrderKey(),body:{paymentId,amountMinor,reason:reason.trim(),...(quote!.targetMethod?{targetMethod:quote!.targetMethod}:{}),snapshotDigest:quote!.snapshotDigest,reviewOnly:true}};
  }
  const a=attempt.current;sending.current=true;setBusy(true);setPending(true);setMessage('');
  try{
   const r=await orderApi<Receipt>(shopId,path,{method:'POST',body:a.body,key:a.key});
   if(!r.reviewId||r.invoiceId!==invoiceId||r.paymentId!==a.body.paymentId||r.snapshotDigest!==a.body.snapshotDigest||r.requestedMinor!==a.body.amountMinor||r.targetMethod!==a.body.targetMethod||r.status!=='PENDING_CANONICAL_WRITER'||r.reviewOnly!==true||r.postingAllowed!==false||r.physicalCashDisbursed!==false||r.externalReversalExecuted!==false)throw Error('Correction review receipt not verified; retry same request.');
   setHistory(h=>h.some(x=>x.reviewId===r.reviewId&&x.status==='WITHDRAWN')?h:[r,...h.filter(x=>x.reviewId!==r.reviewId)]);attempt.current=null;setPending(false);setQuote(null);setAmount('');setReason('');
   setMessage(bn?'পর্যালোচনা নথিভুক্ত হয়েছে; টাকা বা বকেয়া পরিবর্তন হয়নি।':'Review recorded; no payment or due changed.');
  }catch(e){setMessage((e as Error).message);
   if(e instanceof OrderRequestError&&e.status>=400&&e.status<500&&e.status!==408&&e.status!==429){attempt.current=null;setPending(false);setQuote(null);}
  }finally{sending.current=false;setBusy(false);}
 }
 async function postCorrection(review:Receipt){
  if(sending.current||pending||busy||review.status!=='PENDING_CANONICAL_WRITER'||!['MANUAL_BANK','MANUAL_MOBILE'].includes(review.sourceMethod))return;
  if(!posting.current)posting.current={reviewId:review.reviewId,key:newOrderKey(),snapshotDigest:review.snapshotDigest};
  const p=posting.current;
  if(p.reviewId!==review.reviewId)return;
  sending.current=true;setBusy(true);setMessage('');
  try{
   const r=await orderApi<{invoiceId:string;reviewId:string;compensatingPaymentId:string;reclassifiedPaymentId?:string;postedAt:string;status:string;recordedOnly:boolean;reversedRecordedMinor?:number;reclassifiedRecordedMinor?:number;targetMethod?:string;physicalCashDisbursed:boolean;externalReversalExecuted:boolean;replayed:boolean}>(shopId,path+'/'+encodeURIComponent(p.reviewId)+(review.targetMethod?'/post-method':'/post'),{method:'POST',body:{snapshotDigest:p.snapshotDigest},key:p.key});
   if(r.invoiceId!==invoiceId||r.reviewId!==p.reviewId||!r.compensatingPaymentId||r.status!==(review.targetMethod?'POSTED_NONCASH_METHOD_RECLASSIFICATION':'POSTED_NONCASH_CORRECTION')||r.recordedOnly!==true||r.physicalCashDisbursed!==false||r.externalReversalExecuted!==false||(review.targetMethod?(r.targetMethod!==review.targetMethod||!r.reclassifiedPaymentId||r.reclassifiedRecordedMinor!==review.requestedMinor):r.reversedRecordedMinor!==review.requestedMinor))
    throw Error('Canonical correction receipt not verified; retry same request');
   setHistory(h=>h.map(x=>x.reviewId===p.reviewId?{...x,status:review.targetMethod?'POSTED_NONCASH_METHOD_RECLASSIFICATION':'POSTED_NONCASH_CORRECTION',compensatingPaymentId:r.compensatingPaymentId,reclassifiedPaymentId:r.reclassifiedPaymentId,postedAt:r.postedAt}:x));
   posting.current=null;
   setMessage(review.targetMethod?(bn?'নন-ক্যাশ আদায়ের পদ্ধতি সংশোধন নথিভুক্ত হয়েছে; কোনো ব্যাংক ট্রান্সফার হয়নি।':'Recorded noncash method reclassified; no external transfer was performed.'):(bn?'রেকর্ডকৃত নন-ক্যাশ আদায় সংশোধন পোস্ট হয়েছে; কোনো বাস্তব ব্যাংক রিভার্সাল বা ক্যাশ রিফান্ড করা হয়নি।':'Recorded noncash correction posted; no actual bank reversal or cash refund was performed.'));
  }catch(e){setMessage((e as Error).message);
   if(e instanceof OrderRequestError&&e.status>=400&&e.status<500&&e.status!==408&&e.status!==429)posting.current=null;
  }finally{sending.current=false;setBusy(false);}
 }
 async function withdraw(){
  if(sending.current||pending||!withdrawId||withdrawReason.trim().length<8)return;
  const original=history.find(r=>r.reviewId===withdrawId&&r.status==='PENDING_CANONICAL_WRITER');
  if(!original)return;
  if(!withdrawal.current)withdrawal.current={reviewId:withdrawId,reason:withdrawReason.trim(),key:newOrderKey()};
  const a=withdrawal.current;sending.current=true;setBusy(true);setMessage('');
  try{
   const r=await orderApi<{invoiceId:string;reviewId:string;withdrawalId:string;withdrawnAt:string;status:string;reason:string;snapshotDigest:string;reviewOnly:boolean;postingAllowed:boolean;physicalCashDisbursed:boolean;externalReversalExecuted:boolean}>(shopId,path+'/'+encodeURIComponent(a.reviewId)+'/withdraw',{method:'POST',body:{reason:a.reason},key:a.key});
   if(r.invoiceId!==invoiceId||r.reviewId!==a.reviewId||!r.withdrawalId||!r.withdrawnAt||r.status!=='WITHDRAWN'||r.reason!==a.reason||r.snapshotDigest!==original.snapshotDigest||r.reviewOnly!==true||r.postingAllowed!==false||r.physicalCashDisbursed!==false||r.externalReversalExecuted!==false)throw Error('Withdrawal receipt not verified; retry same request.');
   setHistory(h=>h.map(x=>x.reviewId===a.reviewId?{...x,status:'WITHDRAWN',withdrawalId:r.withdrawalId,withdrawnAt:r.withdrawnAt,withdrawalReason:r.reason}:x));
   withdrawal.current=null;setWithdrawId('');setWithdrawReason('');
   setMessage(bn?'পর্যালোচনা বাতিল হয়েছে; কোনো টাকা পরিবর্তন হয়নি।':'Review withdrawn; no money changed.');
  }catch(e){setMessage((e as Error).message);if(e instanceof OrderRequestError&&e.status>=400&&e.status<500&&e.status!==408&&e.status!==429)withdrawal.current=null;}
  finally{sending.current=false;setBusy(false);}
 }
 return <section aria-label="Payment correction review">
  <h3>{bn?'Payment Correction — রিভিউ ও নন-ক্যাশ পোস্টিং':'Payment correction — review and noncash posting'}</h3>
  <p>{bn?'প্রথমে রিভিউ নথিভুক্ত করুন। MANUAL_BANK ও MANUAL_MOBILE-এর ভুল অঙ্ক অথবা ভুল রেকর্ডকৃত পদ্ধতি সংশোধন করা যাবে। CASH বা প্রকৃত ব্যাংক/মোবাইল ট্রান্সফার এখানে হয় না।':'Record a review first. Correct recorded amount or method for MANUAL_BANK/MANUAL_MOBILE. No CASH or external refund/transfer is executed here.'}</p>
  <label>{bn?'সংশোধনের ধরন':'Correction type'}<select aria-label="Correction kind" value={correctionKind} disabled={!canEdit} onChange={e=>{clear();setCorrectionKind(e.target.value as 'AMOUNT'|'METHOD');}}>
    <option value="AMOUNT">{bn?'ভুল অঙ্ক':'Wrong amount'}</option><option value="METHOD">{bn?'ভুল পেমেন্ট পদ্ধতি':'Wrong recorded method'}</option></select></label>
   <label>{bn?'মূল আদায়':'Original payment'}<select aria-label="Correction original payment" value={paymentId} disabled={!canEdit} onChange={e=>{clear();setPaymentId(e.target.value);const chosen=evidence.sources.find(s=>s.paymentId===e.target.value);setTargetMethod(chosen?.method==='MANUAL_BANK'?'MANUAL_MOBILE':'MANUAL_BANK');}}><option value="">—</option>{evidence.sources.filter(s=>BigInt(s.remainingMinor)>0n).map(s=><option key={s.paymentId} value={s.paymentId}>{s.method} · {s.receivedAt.slice(0,10)} · {money(s.remainingMinor)} · {s.paymentId.slice(0,8)}</option>)}</select></label>
  {correctionKind==='METHOD'&&<label>{bn?'সঠিক রেকর্ডকৃত পদ্ধতি':'Correct recorded method'}<select aria-label="Correct recorded payment method" value={targetMethod} disabled={!canEdit} onChange={e=>{clear();setTargetMethod(e.target.value as 'MANUAL_BANK'|'MANUAL_MOBILE');}}>
    <option value="MANUAL_BANK">{bn?'ম্যানুয়াল ব্যাংক':'Manual bank (recorded only)'}</option>
    <option value="MANUAL_MOBILE">{bn?'ম্যানুয়াল মোবাইল':'Manual mobile (recorded only)'}</option></select></label>}
   <label>{bn?'সংশোধনের টাকা':'Correction amount'}<input aria-label="Correction amount" inputMode="decimal" value={amount} disabled={!canEdit} onChange={e=>{clear();setAmount(e.target.value);}}/></label>
  <label>{bn?'কারণ':'Reason'}<textarea aria-label="Correction reason" value={reason} maxLength={300} disabled={!canEdit} onChange={e=>{clear();setReason(e.target.value);}}/></label>
  <button type="button" disabled={!canEdit||!paymentId||!partialRefundMinor(amount)||reason.trim().length<8} onClick={()=>void preview()}>{bn?'সংশোধনের প্রভাব যাচাই':'Preview correction'}</button>
  {quote&&<p>{bn?'বর্তমান বকেয়া':'Current due'} {money(quote.currentDueMinor)} · {bn?'সংশোধন হলে সম্ভাব্য বকেয়া':'Hypothetical due'} {money(quote.hypotheticalDueMinor)}</p>}
  {(quote||pending)&&<button type="button" disabled={busy||!!withdrawId} onClick={()=>void record()}>{pending?(bn?'একই অনুরোধ আবার চেষ্টা':'Retry same review'):(bn?'শুধু পর্যালোচনা নথিভুক্ত':'Record review only')}</button>}
  {message&&<p role="status">{message}</p>}
  {history.map(r=><div key={r.reviewId}><p>{r.recordedAt.slice(0,10)} · {r.sourceMethod} · {money(String(r.requestedMinor))} · {r.status==='POSTED_NONCASH_METHOD_RECLASSIFICATION'?(bn?'পদ্ধতি সংশোধন পোস্ট হয়েছে':'Recorded method reclassified'):r.status==='POSTED_NONCASH_CORRECTION'?(bn?'রেকর্ড সংশোধন পোস্ট হয়েছে':'Recorded correction posted'):r.status==='WITHDRAWN'?(bn?'পর্যালোচনা বাতিল':'Review withdrawn'):(bn?'সংশোধন পোস্ট করা বাকি':'Correction pending')}</p>
   {r.targetMethod&&<small>{bn?'সঠিক পদ্ধতি':'Correct method'}: {r.targetMethod}</small>}
   {r.compensatingPaymentId&&<small>{bn?'সংশোধনী পেমেন্ট আইডি':'Compensating payment ID'}: {r.compensatingPaymentId} · {r.postedAt?.slice(0,10)} {r.reclassifiedPaymentId&&(' · '+r.reclassifiedPaymentId)}</small>}
    {r.status==='WITHDRAWN'&&<small>{r.withdrawnAt?.slice(0,10)} · {r.withdrawalReason}</small>}
   {r.status==='PENDING_CANONICAL_WRITER'&&['MANUAL_BANK','MANUAL_MOBILE'].includes(r.sourceMethod)&&!withdrawId&&<button type="button" disabled={busy||pending} onClick={()=>void postCorrection(r)}>{r.targetMethod?(bn?'পদ্ধতি সংশোধন পোস্ট করুন':'Post method reclassification'):(bn?'নন-ক্যাশ সংশোধন পোস্ট করুন':'Post noncash correction')}</button>}
    {r.status==='PENDING_CANONICAL_WRITER'&&!withdrawId&&<button type="button" disabled={busy||pending} onClick={()=>{clear();setWithdrawId(r.reviewId);setWithdrawReason('');}}>{bn?'পর্যালোচনা বাতিল করুন':'Withdraw review'}</button>}
   {withdrawId===r.reviewId&&<div><label>{bn?'বাতিলের কারণ':'Withdrawal reason'}<textarea aria-label="Withdrawal reason" maxLength={300} disabled={busy||!!withdrawal.current} value={withdrawReason} onChange={e=>setWithdrawReason(e.target.value)}/></label>
   <button type="button" disabled={busy||withdrawReason.trim().length<8} onClick={()=>void withdraw()}>{bn?'বাতিল নিশ্চিত করুন':'Confirm withdrawal'}</button>
   <button type="button" disabled={busy||!!withdrawal.current} onClick={()=>{setWithdrawId('');setWithdrawReason('');}}>{bn?'ফিরে যান':'Back'}</button></div>}
  </div>)}
 </section>;
}
