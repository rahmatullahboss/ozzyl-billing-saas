import type {RefundAllocationEvidence} from '../../shared/order-delivery-contract.js';
import {partialRefundMinor,type RefundPaymentAllocation} from '../order-delivery-api.js';
export type AllocationDraft={enabled:boolean;amounts:Record<string,string>};
export const emptyAllocation=():AllocationDraft=>({enabled:false,amounts:{}});
export function allocationPayload(evidence:RefundAllocationEvidence|undefined,draft:AllocationDraft,refundMinor:number):RefundPaymentAllocation[]|undefined|null{
 if(!draft.enabled)return undefined;
 if(!evidence?.available||!Number.isSafeInteger(refundMinor)||refundMinor<=0)return null;
 const selected:RefundPaymentAllocation[]=[];
 let total=0n;
 for(const [paymentId,raw] of Object.entries(draft.amounts)){
   if(!raw.trim())continue;
   const amountMinor=partialRefundMinor(raw);
   const source=evidence.sources.find(s=>s.paymentId===paymentId);
   if(amountMinor===null||!source||BigInt(amountMinor)>BigInt(source.remainingMinor))return null;
   if(amountMinor>0){selected.push({paymentId,amountMinor});total+=BigInt(amountMinor);}
 }
 return selected.length>0&&total===BigInt(refundMinor)?selected:null;
}
export function RefundPaymentAllocationFields({evidence,draft,onChange,refundMinor,disabled,language}:{
 evidence?:RefundAllocationEvidence;draft:AllocationDraft;onChange:(x:AllocationDraft)=>void;refundMinor:number;
 disabled:boolean;language:string;
}){
 if(!evidence||refundMinor<=0)return null;
 const bn=language==='bn';
 if(!evidence.available)return <p role="status">{bn?'পূর্ববর্তী সংগ্রহ বা রিফান্ডের উৎস অসম্পূর্ণ। নির্দিষ্ট payment allocation করা যাবে না।':'Original payment/refund history incomplete. Exact allocation unavailable.'}</p>;
 const invalid=allocationPayload(evidence,draft,refundMinor)===null;
 return <fieldset disabled={disabled} className="tracked-return-inspection">
  <legend>{bn?'মূল আদায়ের বিপরীতে রিফান্ড':'Refund against original collections'}</legend>
  <label className="retail-refund-check"><input type="checkbox" checked={draft.enabled} onChange={e=>onChange({enabled:e.target.checked,amounts:{}})}/>{bn?'মূল payment নির্দিষ্ট করব':'Select original payments'}</label>
  {draft.enabled&&<>
    {evidence.sources.filter(s=>BigInt(s.remainingMinor)>0n).map(s=><label key={s.paymentId}>
     {s.method} · {s.receivedAt.slice(0,10)} · {s.paymentId.slice(0,8)} · {bn?'অবশিষ্ট':'Remaining'} ৳{(BigInt(s.remainingMinor)/100n).toString()}.{(BigInt(s.remainingMinor)%100n).toString().padStart(2,'0')}
     <input aria-label={(bn?'এই payment-এ রিফান্ড ':'Refund allocation ')+s.paymentId.slice(0,8)} inputMode="decimal" value={draft.amounts[s.paymentId]??''} onChange={e=>onChange({...draft,amounts:{...draft.amounts,[s.paymentId]:e.target.value}})}/>
    </label>)}
    {invalid&&<p role="alert">{bn?'সব নির্ধারিত টাকার যোগফল রিফান্ডের সমান হতে হবে।':'Allocated amounts must equal the refund and stay within each remaining payment.'}</p>}
    <p>{bn?'এটি মূল আদায়ের সঙ্গে রিফান্ডের হিসাব সংযোগ; ব্যাংক reversal বা নগদ প্রদান নয়।':'This links recorded refund to original payments; it is not a bank reversal or cash payout.'}</p>
  </>}
 </fieldset>;
}
