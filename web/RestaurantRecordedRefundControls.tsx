/** Source-verified Owner-only FULL *recorded* refund.
 * A recorded cash-clearing liability is NOT cash sent or bank settled.
 * No product return or raw-ingredient restocking occurs in this control.
 */
import React,{useRef,useState} from 'react';
import {readRecordedRefundPending,saveRecordedRefundPending,clearRecordedRefundPending,sameRecordedRefundSource,
 type RecordedRefundMethod,type RecordedRefundPending,type RefundPendingRead}
 from './restaurant-recorded-refund-retry.js';
type Receipt={
 invoiceId:string;refundId:string;invoiceReversalJournalId:string;
 recordedRefundJournalId:string;exactReplay:boolean;recordedOnly:true;
 rawIngredientRestored:false;externalBankOrCashSettlementConfirmed:false;
 refundMethod:RecordedRefundMethod;recordedRefundAmountMinor:string;
};
export function RestaurantRecordedRefundControls({shopId,invoiceId,originalTotalMinor,onRecorded}:{
 shopId:string;invoiceId:string;originalTotalMinor:string;onRecorded?:()=>void
}){
 const [restored]=useState<RefundPendingRead>(()=>{
  try{return readRecordedRefundPending(window.sessionStorage,shopId,invoiceId,originalTotalMinor)}
  catch{return {kind:'invalid'}};
 });
 const blocked=restored.kind==='invalid';
 const previous=restored.kind==='pending'?restored.pending:null;
 const [method,setMethod]=useState<RecordedRefundMethod>(previous?.payload.method??'CASH');
 const [reason,setReason]=useState(previous?.payload.reason??'');
 const [reference,setReference]=useState(previous?.payload.reference??'');
 const [busy,setBusy]=useState(false),[error,setError]=useState(
  blocked?'আগের Refund Request নিরাপদে পড়া যাচ্ছে না। নতুন Request পাঠাবেন না; মূল Invoice ও GL যাচাই করুন।':'');
 const [receipt,setReceipt]=useState<Receipt|null>(null);
 const [needsRetry,setNeedsRetry]=useState(restored.kind==='pending');
 const pending=useRef<RecordedRefundPending|null>(previous);
 // Keep this mounted Owner money-action form bound to its original invoice.
 // A parent can re-use the component for a different invoice without remounting.
 const originalSource=useRef({shopId,invoiceId,originalTotalMinor});
 const sourceChanged=!sameRecordedRefundSource(originalSource.current,{shopId,invoiceId,originalTotalMinor});
 const amount=Number(originalTotalMinor);
 const validAmount=/^[1-9][0-9]{0,15}$/.test(originalTotalMinor)
  &&Number.isSafeInteger(amount)&&amount<=9007199254740991;
 async function submit(){
  if(busy||receipt||blocked||sourceChanged||!validAmount)return;
  let draft=pending.current;
  if(!draft){
   const trimmedReason=reason.trim(),trimmedRef=reference.trim();
   if(trimmedReason.length<4||trimmedReason.length>300||
      trimmedRef.length>120){setError('সঠিক Refund Reason (৪–৩০০ অক্ষর) ও Reference দিন।');return;}
   if(!window.confirm('FULL Recorded Refund: মূল Invoice ও Collection-এর পুরো টাকা হিসাবের খাতায় Refund হিসেবে রেকর্ড হবে। এটি প্রকৃত Cash/Bank Payment নয়। রান্না করা কাঁচামাল Stock-এ ফেরত আসবে না। নিশ্চিত?'))return;
   const token=globalThis.crypto?.randomUUID?.().replaceAll('-','');
   if(!token){setError('নিরাপদ Refund Request ID তৈরি হয়নি।');return;}
   draft={idempotencyKey:token,payload:{
     expectedTotalMinor:amount,method,reason:trimmedReason,
     reference:trimmedRef||null}};
  }
  // Persist before posting: after navigation or a lost response, the same
  // request key AND exact original payload must be reused. Never overwrite a
  // conflicting pending refund or silently fall back to a new money request.
  let persisted=false;
  try{persisted=saveRecordedRefundPending(window.sessionStorage,shopId,invoiceId,draft)}
  catch{/* Browser storage unavailable => fail closed. */}
  if(!persisted){setError('Refund Retry সুরক্ষিতভাবে সংরক্ষণ হয়নি। নতুন Refund পাঠানো বন্ধ আছে; Browser Storage যাচাই করুন।');return;}
  pending.current=draft;setNeedsRetry(true);
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/restaurant/bills/'
    +encodeURIComponent(invoiceId)+'/recorded-refund',{
    method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:{'content-type':'application/json',Accept:'application/json',
      'x-ozzyl-client':'1','idempotency-key':draft.idempotencyKey},
    body:JSON.stringify(draft.payload)});
   const body:unknown=await response.json().catch(()=>null);
   if(!response.ok){
    const err=body as {code?:string}|null;
    throw Error(err?.code??'RESTAURANT_REFUND_HTTP_'+response.status);
   }
   const value=body as Receipt|null;
   if(!value||value.invoiceId!==invoiceId||value.recordedOnly!==true
     ||value.rawIngredientRestored!==false
     ||value.externalBankOrCashSettlementConfirmed!==false
     ||value.recordedRefundAmountMinor!==originalTotalMinor
     ||value.refundMethod!==draft.payload.method
     ||!value.refundId||!value.invoiceReversalJournalId||!value.recordedRefundJournalId)
    throw Error('RESTAURANT_REFUND_RECEIPT_UNVERIFIED');
   setReceipt(value);pending.current=null;setNeedsRetry(false);
   try{clearRecordedRefundPending(window.sessionStorage,shopId,invoiceId)}catch{}
   // A parent refresh callback can fail after the database has committed.
   // Never turn a verified refund receipt into a false "unknown commit" retry.
   try{onRecorded?.();}catch{
    setError('Recorded Refund সফল হয়েছে; তালিকা Refresh হয়নি। Receipt ID সংরক্ষিত আছে।');
   }
  }catch(e){
   // Do not invent a second key after an unknown network/commit outcome.
   setNeedsRetry(true);
   setError('Recorded Refund-এর ফল নিশ্চিত নয় ('+(e as Error).message+
     '). একই Request ID দিয়ে Retry করুন; আলাদা Cash/Bank Payment পাঠানো হয়নি।');
  }finally{setBusy(false)}
 }
 return <section className="restaurant-readiness-results" aria-label="Owner recorded-only cooked food refund">
  <h4>Record full refund — Original invoice only</h4>
  <p role="status">এই কাজটি শুধু Cash/Bank Refund-এর হিসাব রেকর্ড করে। কাউকে টাকা পাঠায় না, Raw Ingredient Stock ফেরত দেয় না।</p>
  {sourceChanged?
   <p role="alert">Refund ফর্মের Invoice বা Shop পরিবর্তিত হয়েছে। পুরোনো Request ID নিয়ে নতুন Invoice-এ কাজ বন্ধ আছে। নতুন Invoice খুলে আবার যাচাই করুন।</p>:
   receipt?
   <div role="status">
    <strong>Recorded Refund receipt saved</strong>
    <p>Refund ID: {receipt.refundId}</p>
    <p>Original Invoice Reversal GL: {receipt.invoiceReversalJournalId}</p>
    <p>Recorded Refund Clearing GL: {receipt.recordedRefundJournalId}</p>
    <p>Original Amount: {receipt.recordedRefundAmountMinor} minor units। External payment confirmed: No।</p>
   </div>:
   <>
    <p>Full Original Amount: <strong>{originalTotalMinor} minor units</strong>। Partial refund অনুমোদিত নয়।</p>
    <label>Refund Recording Method
     <select value={method} disabled={busy||needsRetry||blocked||sourceChanged} onChange={e=>setMethod(e.target.value as RecordedRefundMethod)}>
      <option value="CASH">Cash (Recorded only)</option>
      <option value="MANUAL_BANK">Manual Bank (Recorded only)</option>
      <option value="MANUAL_MOBILE">Manual Mobile (Recorded only)</option>
     </select>
    </label>
    <label>কারণ (বাধ্যতামূলক)
     <textarea rows={2} value={reason} disabled={busy||needsRetry||blocked||sourceChanged} maxLength={300}
       onChange={e=>setReason(e.target.value)}/>
    </label>
    <label>Reference (ঐচ্ছিক)
     <input value={reference} disabled={busy||needsRetry||blocked||sourceChanged} maxLength={120}
      onChange={e=>setReference(e.target.value)}/>
    </label>
    <button type="button" disabled={!validAmount||busy||blocked||sourceChanged}
      onClick={()=>void submit()}>{busy?'Recording যাচাই হচ্ছে…':
        needsRetry?'Retry same Recorded Refund request':'Confirm original full Recorded Refund'}</button>
   </>
  }
  {!sourceChanged&&needsRetry&&!receipt&&<p role="status">আগের একই Refund Request ID ও তথ্য সংরক্ষিত আছে। নতুন Request তৈরি না করে Retry করুন।</p>}
  {!sourceChanged&&error&&<p role="alert">{error}</p>}
 </section>;
}
