import React,{useEffect,useState} from 'react';
import {
 loadProviderAuthRiskReadiness,type ProviderRiskPage
} from './provider-auth-risk-readiness-api.js';

const descriptions:Record<string,string>={
 REVOKED_EVIDENCE:'Revoked evidence — excluded from all later authentication',
 REJECTED_EVIDENCE:'Rejected evidence — no provider verification',
 FINGERPRINT_REUSED_ACROSS_REQUESTS:'The same document digest exists under other proof requests',
 CLAIM_METADATA_MISMATCH:'Unverified claim differs from the internal owner-reviewed receipt',
 PENDING_INDEPENDENT_REVIEW:'Independent Finance review has not yet happened',
 STALE_UNAUTHENTICATED_EVIDENCE:'Evidence is still unauthenticated after seven days',
 HELD_AWAITING_PROVIDER_AUTH:'Hold remains; official bank/PSP authentication unavailable'
};
/** Read-only risk triage; there is deliberately no "Verify" or "Pay" control. */
export function ProviderAuthRiskReadinessPanel({enabled,sessionScope}:{
 enabled:boolean;sessionScope:string
}){
 const [page,setPage]=useState<ProviderRiskPage|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
   let alive=true;setPage(null);setError('');setBusy(false);
   if(!enabled)return ()=>{alive=false;};
   void loadProviderAuthRiskReadiness().then(data=>{
     if(alive)setPage(data);
   }).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Risk unavailable');});
   return ()=>{alive=false;};
 },[enabled,sessionScope]);
 async function refresh(){
   if(busy)return;setBusy(true);setError('');
   try{setPage(await loadProviderAuthRiskReadiness());}
   catch(e){setError(e instanceof Error?e.message:'Risk unavailable');}
   finally{setBusy(false);}
 }
 async function more(){
   if(!page?.nextCursor||busy)return;
   setBusy(true);setError('');
   try{
     const next=await loadProviderAuthRiskReadiness(page.nextCursor);
     setPage(old=>old?{...next,items:[...old.items,...next.items.filter(n=>
       !old.items.some(v=>v.submission_id===n.submission_id))]}:next);
   }catch(e){setError(e instanceof Error?e.message:'Risk pagination unavailable');}
   finally{setBusy(false);}
 }
 return <section className="od-private od-manual-evidence"
   aria-label="CP78 external provider authentication risk">
   <h4>CP78 — Bank/PSP Authentication Risk & Custody Review</h4>
   <p className="od-unavailable">
     Bank transfer ও bKash Merchant-এর official authenticated provider
     connection এখনও NOT_CONFIGURED। Metadata মিল, SHA-256 digest বা
     স্বাধীন Finance Hold কোনোটা অর্থ প্রাপ্তির ব্যাংক-প্রমাণ নয়।
     এই পেজ শুধু risk দেখায়। এখানে Verify, earning, payout বা Shop access
     পরিবর্তনের কোনো ব্যবস্থা নেই।
   </p>
   {!enabled&&<p role="status">CP78 provider-auth risk feature gate বন্ধ।</p>}
   {error&&<p role="alert" className="od-error">{error}</p>}
   {page&&<div className="od-manual-forms">
     <div className="od-contract">
       <h4>Official provider connectors</h4>
       <p>Bank transfer — {page.bankAdapter.adapterStatus}, external auth not performed</p>
       <p>bKash Merchant — {page.bkashMerchantAdapter.adapterStatus}, external auth not performed</p>
       <p>Provider authenticated: No · Independent proof accepted: No · Dealer payable: No</p>
       <button type="button" className="od-secondary" disabled={busy}
         onClick={()=>void refresh()}>Risk Queue Refresh</button>
     </div>
     <div className="od-contract">
       <h4>Independent risk signals</h4>
       {page.items.map(item=><article className="od-contract" key={item.submission_id}>
         <strong>Evidence: {item.submission_id}</strong>
         <small>Proof request: {item.proof_request_id} · Shop: {item.shop_id}</small>
         <span>Risk: {item.risk_status}</span>
         <p>{descriptions[item.risk_status]}</p>
         <small>Finance review: {item.review_status}</small>
         <small>Matching amount/channel/reference/time:
           {item.amount_matches&&item.channel_matches&&item.reference_matches&&
            item.settled_at_matches?'All metadata matched (NOT verified)':
            'One or more mismatch'}
         </small>
         {item.fingerprint_reused_across_requests&&
           <p role="status">Cross-request fingerprint reuse — independent custody investigation required</p>}
         {item.awaiting_more_than_seven_days&&
           <p>Statement still unauthenticated more than seven days after submission</p>}
       </article>)}
       {!page.items.length&&<p>No submitted evidence for provider-auth risk evaluation.</p>}
       {page.hasNext&&<button type="button" className="od-secondary"
         disabled={busy} onClick={()=>void more()}>আরও risk দেখতে</button>}
     </div>
   </div>}
 </section>;
}
