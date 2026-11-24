import {useEffect,useRef,useState} from 'react';
import {newOrderKey,orderApi,OrderRequestError,partialRefundMinor} from '../order-delivery-api.js';
import type {RefundAllocationEvidence} from '../../shared/order-delivery-contract.js';
type Draft={paymentId:string;amountMinor:number;reason:string;targetMethod?:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE'};
type Review=Omit<Draft,'amountMinor'>&{requestedMinor:number;invoiceId:string;sourceMethod:string;remainingSourceMinor:string;currentDueMinor:string;hypotheticalDueMinor:string;snapshotDigest:string;reviewOnly:true;postingAllowed:false;physicalCashDisbursed:false;externalReversalExecuted:false;targetMethod?:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE'};
type Receipt=Review&{reviewId:string;recordedAt:string;status:'PENDING_CANONICAL_WRITER'|'WITHDRAWN'|'POSTED_NONCASH_CORRECTION'|'POSTED_NONCASH_METHOD_RECLASSIFICATION'|'POSTED_CASH_CORRECTION'|'POSTED_CASH_METHOD_RECLASSIFICATION';replayed?:boolean;withdrawalId?:string;withdrawnAt?:string;withdrawalReason?:string;compensatingPaymentId?:string;reclassifiedPaymentId?:string;postedAt?:string};
const money=(v:string)=>'৳'+(BigInt(v)/100n)+'.'+String(BigInt(v)%100n).padStart(2,'0');
export function PaymentCorrectionReview({shopId,invoiceId,evidence,language,immediateRetail=false}:{shopId:string;invoiceId:string;evidence:RefundAllocationEvidence;language:string;immediateRetail?:boolean}){
 const bn=language==='bn';
 const path='/orders/'+encodeURIComponent(invoiceId)+'/payment-correction-review';
 const [paymentId,setPaymentId]=useState(''),[amount,setAmount]=useState(''),[reason,setReason]=useState('');
 const [correctionKind,setCorrectionKind]=useState<'AMOUNT'|'METHOD'>(immediateRetail?'METHOD':'AMOUNT');
 const [targetMethod,setTargetMethod]=useState<'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE'>('MANUAL_MOBILE');
 const [quote,setQuote]=useState<Review|null>(null),[history,setHistory]=useState<Receipt[]>([]),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const [pending,setPending]=useState(false);const attempt=useRef<{key:string;body:Draft&{snapshotDigest:string;reviewOnly:true}}|null>(null),sending=useRef(false);
 useEffect(()=>{let live=true;void orderApi<{reviews:Receipt[]}>(shopId,path).then(r=>{if(live&&Array.isArray(r.reviews))setHistory(r.reviews);}).catch(()=>{});return()=>{live=false;};},[shopId,path]);
 const [withdrawId,setWithdrawId]=useState(''),[withdrawReason,setWithdrawReason]=useState('');
 const [cashShiftId,setCashShiftId]=useState(''),[observedCash,setObservedCash]=useState(''),[cashConfirmed,setCashConfirmed]=useState(false);
 const [openShifts,setOpenShifts]=useState<Array<{id:string;status:string;branchId?:string|null;cashierUserId:string}>>([]);
 useEffect(()=>{let active=true;void orderApi<{shifts:Array<{id:string;status:string;branchId?:string|null;cashierUserId:string}>}>(shopId,'/cash-shifts')
   .then(v=>{if(active)setOpenShifts(v.shifts.filter(s=>s.status==='OPEN'));}).catch(()=>{});
   return()=>{active=false;};},[shopId]);
 const withdrawal=useRef<{reviewId:string;reason:string;key:string}|null>(null);
 const posting=useRef<{reviewId:string;key:string;snapshotDigest:string;endpoint:string;body:Record<string,unknown>}|null>(null);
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
  if(sending.current||pending||busy||review.status!=='PENDING_CANONICAL_WRITER')return;
  const cashSide=review.sourceMethod==='CASH'||review.targetMethod==='CASH';
  const countMinor=partialRefundMinor(observedCash);
  if(cashSide&&(!cashShiftId||!cashConfirmed||countMinor===null))return;
  if(!posting.current)posting.current={
   reviewId:review.reviewId,key:newOrderKey(),snapshotDigest:review.snapshotDigest,
   endpoint:cashSide?'/post-cash':review.targetMethod?'/post-method':'/post',
   body:{snapshotDigest:review.snapshotDigest,...(cashSide?
     {cashShiftId,observedCashMinor:String(countMinor),confirmedCashReconciliation:true}:{})}
  };
  const p=posting.current;
  if(p.reviewId!==review.reviewId)return;
  sending.current=true;setBusy(true);setMessage('');
  try{
   const r=await orderApi<{invoiceId:string;reviewId:string;compensatingPaymentId:string;reclassifiedPaymentId?:string;drawerEventId?:string;
    postedAt:string;status:string;recordedOnly:boolean;reversedRecordedMinor?:number;reclassifiedRecordedMinor?:number;recordedCorrectionMinor?:number;
    targetMethod?:string;physicalCashDisbursed:boolean;externalReversalExecuted:boolean;replayed:boolean}>
    (shopId,path+'/'+encodeURIComponent(p.reviewId)+p.endpoint,{method:'POST',body:p.body,key:p.key});
   const expected=cashSide?(review.targetMethod?'POSTED_CASH_METHOD_RECLASSIFICATION':'POSTED_CASH_CORRECTION'):
    (review.targetMethod?'POSTED_NONCASH_METHOD_RECLASSIFICATION':'POSTED_NONCASH_CORRECTION');
   if(r.invoiceId!==invoiceId||r.reviewId!==p.reviewId||!r.compensatingPaymentId||r.status!==expected||
     r.recordedOnly!==true||r.physicalCashDisbursed!==false||r.externalReversalExecuted!==false||
     (cashSide?(!r.drawerEventId||r.recordedCorrectionMinor!==review.requestedMinor):
       review.targetMethod?(r.reclassifiedRecordedMinor!==review.requestedMinor):r.reversedRecordedMinor!==review.requestedMinor)||
     (Boolean(review.targetMethod)!==Boolean(r.reclassifiedPaymentId))||
     (review.targetMethod&&r.targetMethod!==review.targetMethod))
    throw Error('Canonical correction receipt not verified; retry same request');
   setHistory(h=>h.map(x=>x.reviewId===p.reviewId?{...x,status:expected as Receipt['status'],
    compensatingPaymentId:r.compensatingPaymentId,reclassifiedPaymentId:r.reclassifiedPaymentId,postedAt:r.postedAt}:x));
   posting.current=null;
   setMessage(cashSide?(bn?'মূল পেমেন্ট ও খোলা নগদ শিফট মিলিয়ে সংশোধন পোস্ট হয়েছে; কোনো ক্যাশ রিফান্ড বা ব্যাংক ট্রান্সফার করা হয়নি।':'Original journal and OPEN drawer reconciled; no cash payout or bank transfer performed.'):
    review.targetMethod?(bn?'নন-ক্যাশ পদ্ধতি সংশোধন নথিভুক্ত হয়েছে; ব্যাংক ট্রান্সফার হয়নি।':'Recorded noncash method reclassified; no transfer performed.'):
    (bn?'নন-ক্যাশ আদায় সংশোধন পোস্ট হয়েছে; কোনো ক্যাশ রিফান্ড হয়নি।':'Recorded noncash correction posted; no cash refund performed.'));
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
  <h3>{bn?'Payment Correction — রিভিউ ও সোর্স-ভিত্তিক পোস্টিং':'Payment correction — original-source review and posting'}</h3>
  <p>{bn?'প্রথমে রিভিউ নথিভুক্ত করুন। নন-ক্যাশ ও খোলা শিফটের যাচাইকৃত CASH সংশোধন করা যাবে। এটি কোনো বাস্তব রিফান্ড বা ব্যাংক/মোবাইল ট্রান্সফার করে না।':'Record a review first. Correct manual methods and OPEN-shift witnessed CASH recording. No physical payout or external transfer is executed.'}</p>
  <label>{bn?'সংশোধনের ধরন':'Correction type'}<select aria-label="Correction kind" value={correctionKind} disabled={!canEdit} onChange={e=>{clear();setCorrectionKind(e.target.value as 'AMOUNT'|'METHOD');}}>
    {!immediateRetail&&<option value="AMOUNT">{bn?'ভুল অঙ্ক':'Wrong amount'}</option>}<option value="METHOD">{bn?'ভুল পেমেন্ট পদ্ধতি':'Wrong recorded method'}</option></select></label>
   <label>{bn?'মূল আদায়':'Original payment'}<select aria-label="Correction original payment" value={paymentId} disabled={!canEdit} onChange={e=>{clear();setPaymentId(e.target.value);const chosen=evidence.sources.find(s=>s.paymentId===e.target.value);setTargetMethod(immediateRetail&&chosen?.method!=='CASH'?'CASH':chosen?.method==='MANUAL_BANK'?'MANUAL_MOBILE':'MANUAL_BANK');}}><option value="">—</option>{evidence.sources.filter(s=>BigInt(s.remainingMinor)>0n).map(s=><option key={s.paymentId} value={s.paymentId}>{s.method} · {s.receivedAt.slice(0,10)} · {money(s.remainingMinor)} · {s.paymentId.slice(0,8)}</option>)}</select></label>
  {correctionKind==='METHOD'&&<label>{bn?'সঠিক রেকর্ডকৃত পদ্ধতি':'Correct recorded method'}<select aria-label="Correct recorded payment method" value={targetMethod} disabled={!canEdit} onChange={e=>{clear();setTargetMethod(e.target.value as 'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE');}}>
    <option value="MANUAL_BANK">{bn?'ম্যানুয়াল ব্যাংক':'Manual bank (recorded only)'}</option>
    <option value="MANUAL_MOBILE">{bn?'ম্যানুয়াল মোবাইল':'Manual mobile (recorded only)'}</option><option value="CASH">{bn?'নগদ (খোলা শিফটের প্রমাণ আবশ্যক)':'CASH (open-shift proof required)'}</option></select></label>}
   <label>{bn?'সংশোধনের টাকা':'Correction amount'}<input aria-label="Correction amount" inputMode="decimal" value={amount} disabled={!canEdit} onChange={e=>{clear();setAmount(e.target.value);}}/></label>
  <label>{bn?'কারণ':'Reason'}<textarea aria-label="Correction reason" value={reason} maxLength={300} disabled={!canEdit} onChange={e=>{clear();setReason(e.target.value);}}/></label>
  <button type="button" disabled={!canEdit||!paymentId||!partialRefundMinor(amount)||reason.trim().length<8} onClick={()=>void preview()}>{bn?'সংশোধনের প্রভাব যাচাই':'Preview correction'}</button>
  {quote&&<p>{bn?'বর্তমান বকেয়া':'Current due'} {money(quote.currentDueMinor)} · {bn?'সংশোধন হলে সম্ভাব্য বকেয়া':'Hypothetical due'} {money(quote.hypotheticalDueMinor)}</p>}
  {(quote||pending)&&<button type="button" disabled={busy||!!withdrawId} onClick={()=>void record()}>{pending?(bn?'একই অনুরোধ আবার চেষ্টা':'Retry same review'):(bn?'শুধু পর্যালোচনা নথিভুক্ত':'Record review only')}</button>}
  {message&&<p role="status">{message}</p>}
  {history.map(r=><div key={r.reviewId}><p>{r.recordedAt.slice(0,10)} · {r.sourceMethod} · {money(String(r.requestedMinor))} · {r.status==='POSTED_CASH_METHOD_RECLASSIFICATION'?(bn?'নগদ-পদ্ধতি সংশোধন সম্পন্ন':'Cash method reclassified'):r.status==='POSTED_CASH_CORRECTION'?(bn?'নগদ রেকর্ড সংশোধন সম্পন্ন':'Cash recording corrected'):r.status==='POSTED_NONCASH_METHOD_RECLASSIFICATION'?(bn?'পদ্ধতি সংশোধন পোস্ট হয়েছে':'Recorded method reclassified'):r.status==='POSTED_NONCASH_CORRECTION'?(bn?'রেকর্ড সংশোধন পোস্ট হয়েছে':'Recorded correction posted'):r.status==='WITHDRAWN'?(bn?'পর্যালোচনা বাতিল':'Review withdrawn'):(bn?'সংশোধন পোস্ট করা বাকি':'Correction pending')}</p>
   {r.targetMethod&&<small>{bn?'সঠিক পদ্ধতি':'Correct method'}: {r.targetMethod}</small>}
   {r.compensatingPaymentId&&<small>{bn?'সংশোধনী পেমেন্ট আইডি':'Compensating payment ID'}: {r.compensatingPaymentId} · {r.postedAt?.slice(0,10)} {r.reclassifiedPaymentId&&(' · '+r.reclassifiedPaymentId)}</small>}
    {r.status==='WITHDRAWN'&&<small>{r.withdrawnAt?.slice(0,10)} · {r.withdrawalReason}</small>}
   {r.status==='PENDING_CANONICAL_WRITER'&&(r.sourceMethod==='CASH'||r.targetMethod==='CASH')&&!withdrawId&&
      <div>
       <p>{bn?'শুধু মূল ক্যাশ রেকর্ড ভুল হলে বা শিফটে প্রকৃত নগদ গৃহীত থাকলে এই সমন্বয় অনুমোদিত। এটি টাকা ফেরত বা ব্যাংক ট্রান্সফার নয়। বন্ধ শিফটের রেকর্ড অপরিবর্তিত।':'Confirm original cash recording error or actual cash held in the OPEN shift. This does not execute a payout or provider transfer. Closed shifts are immutable.'}</p>
       <label>{bn?'খোলা ক্যাশ শিফট':'Open cash shift'}<select aria-label="Cash correction shift" value={cashShiftId} disabled={busy||!!posting.current} onChange={e=>setCashShiftId(e.target.value)}>
        <option value="">—</option>{openShifts.map(sh=><option key={sh.id} value={sh.id}>{sh.id.slice(0,8)} · {sh.cashierUserId.slice(0,8)}</option>)}
       </select></label>
       <label>{bn?'সংশোধনের পরে বাস্তবে গণনা করা ক্যাশ (৳)':'Counted cash after correction (৳)'}
        <input aria-label="Observed drawer cash" inputMode="decimal" value={observedCash} disabled={busy||!!posting.current} onChange={e=>setObservedCash(e.target.value)}/></label>
       <label><input type="checkbox" checked={cashConfirmed} disabled={busy||!!posting.current} onChange={e=>setCashConfirmed(e.target.checked)}/>
        {bn?'আমি মূল ক্যাশ সোর্স ও প্রকৃত গণনা মিলিয়ে নিশ্চিত করেছি; কোনো টাকা ফেরত দেওয়া হয়নি।':'I have verified the original source and counted physical cash; no payout was made.'}</label>
      </div>}
   {r.status==='PENDING_CANONICAL_WRITER'&&!withdrawId&&<button type="button"
     disabled={busy||pending||((r.sourceMethod==='CASH'||r.targetMethod==='CASH')&&(!cashShiftId||partialRefundMinor(observedCash)===null||!cashConfirmed))}
     onClick={()=>void postCorrection(r)}>
      {r.sourceMethod==='CASH'||r.targetMethod==='CASH'?(bn?'ক্যাশ সোর্স মিলিয়ে পোস্ট করুন':'Post cash reconciliation'):
       r.targetMethod?(bn?'পদ্ধতি সংশোধন পোস্ট করুন':'Post method reclassification'):
       (bn?'নন-ক্যাশ সংশোধন পোস্ট করুন':'Post noncash correction')}</button>}
    {r.status==='PENDING_CANONICAL_WRITER'&&!withdrawId&&<button type="button" disabled={busy||pending} onClick={()=>{clear();setWithdrawId(r.reviewId);setWithdrawReason('');}}>{bn?'পর্যালোচনা বাতিল করুন':'Withdraw review'}</button>}
   {withdrawId===r.reviewId&&<div><label>{bn?'বাতিলের কারণ':'Withdrawal reason'}<textarea aria-label="Withdrawal reason" maxLength={300} disabled={busy||!!withdrawal.current} value={withdrawReason} onChange={e=>setWithdrawReason(e.target.value)}/></label>
   <button type="button" disabled={busy||withdrawReason.trim().length<8} onClick={()=>void withdraw()}>{bn?'বাতিল নিশ্চিত করুন':'Confirm withdrawal'}</button>
   <button type="button" disabled={busy||!!withdrawal.current} onClick={()=>{setWithdrawId('');setWithdrawReason('');}}>{bn?'ফিরে যান':'Back'}</button></div>}
  </div>)}
 </section>;
}
