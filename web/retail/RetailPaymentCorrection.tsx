import {useEffect,useState} from 'react';
import {orderApi} from '../order-delivery-api.js';
import type {RefundAllocationEvidence} from '../../shared/order-delivery-contract.js';
import {PaymentCorrectionReview} from './PaymentCorrectionReview.js';

/** Reuses the original tracked-order owner correction UI and source writer. */
export function RetailPaymentCorrection({shopId,invoiceId,language}:{
 shopId:string;invoiceId:string;language:string
}){
 const [evidence,setEvidence]=useState<RefundAllocationEvidence|null>(null);
 useEffect(()=>{
  let live=true;setEvidence(null);
  void orderApi<RefundAllocationEvidence>(shopId,'/bills/'+encodeURIComponent(invoiceId)+'/cash-correction-sources')
    .then(v=>{if(live)setEvidence(v);}).catch(()=>{if(live)setEvidence(null);});
  return()=>{live=false;};
 },[shopId,invoiceId]);
 if(!evidence?.available)return null;
 return <details className="retail-immediate-payment-correction">
   <summary>{language==='bn'?'মূল বিলের পেমেন্ট পদ্ধতি সংশোধন':'Correct original retail payment method'}</summary>
   <p>{language==='bn'?'শুধু একই অঙ্কে CASH এবং ম্যানুয়াল ব্যাংক/মোবাইল পদ্ধতির ভুল রেকর্ড সংশোধন করা যায়। বাস্তব ক্যাশ গণনা ও খোলা শিফট আবশ্যক; কোনো টাকা ফেরত দেওয়া বা ব্যাংক ট্রান্সফার করা হয় না।':'Equal-value CASH/manual method correction only. Requires OPEN shift and witnessed drawer count; no physical payout or bank transfer.'}</p>
   <PaymentCorrectionReview shopId={shopId} invoiceId={invoiceId} evidence={evidence} language={language} immediateRetail/>
 </details>;
}
