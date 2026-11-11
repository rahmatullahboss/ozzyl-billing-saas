import React,{useEffect,useRef,useState} from 'react';
import {
  loadIndependentEvidenceReviews,recordIndependentEvidenceReview,
  type IndependentReviewCommand,type IndependentReviewPage
} from './saas-evidence-independent-review-api.js';

type Action=IndependentReviewCommand['action'];
const descriptions:Record<Action,string>={
 HOLD_FOR_PROVIDER_AUTHENTICATION:'Hold — provider authentication still needed',
 REJECT_EVIDENCE:'Reject — evidence unsuitable for verification',
 REVOKE_EVIDENCE:'Revoke — exclude untrusted evidence from future consideration'
};
export function SaasEvidenceIndependentReviewPanel({enabled,sessionScope}:{
 enabled:boolean;sessionScope:string
}){
 const [page,setPage]=useState<IndependentReviewPage|null>(null);
 const [selected,setSelected]=useState('');
 const [action,setAction]=useState<Action>('HOLD_FOR_PROVIDER_AUTHENTICATION');
 const [reason,setReason]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [ready,setReady]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [revision,setRevision]=useState(0);
 const pending=useRef<IndependentReviewCommand|null>(null);
 const hasPending=pending.current!==null;
 useEffect(()=>{
   let alive=true;
   pending.current=null;setRevision(n=>n+1);setReady(false);setBusy(false);
   setPage(null);setSelected('');setReason('');setConfirmed(false);
   setAction('HOLD_FOR_PROVIDER_AUTHENTICATION');setError('');setNotice('');
   if(!enabled)return ()=>{alive=false;};
   void loadIndependentEvidenceReviews().then(result=>{
     if(alive){setPage(result);setReady(true);}
   }).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Evidence review unavailable');});
   return ()=>{alive=false;};
 },[enabled,sessionScope]);
 useEffect(()=>{
   if(!hasPending)return;
   const blocker=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
   window.addEventListener('beforeunload',blocker);
   return ()=>window.removeEventListener('beforeunload',blocker);
 },[hasPending,revision]);
 async function refresh(){
   const data=await loadIndependentEvidenceReviews();
   setPage(data);setSelected('');setReason('');setConfirmed(false);
 }
 async function send(command:IndependentReviewCommand){
   setBusy(true);setError('');setNotice('');
   try{
     const result=await recordIndependentEvidenceReview(command);
     pending.current=null;setRevision(n=>n+1);
     setNotice(result.status+' recorded immutably. Evidence is still unverified; '+
       'no merchant access, Dealer commission or payout change.');
     await refresh();
   }catch(e){setError(e instanceof Error?e.message:'Review result uncertain');}
   finally{setBusy(false);}
 }
 function submit(e:React.FormEvent){
   e.preventDefault();
   const source=page?.items.find(i=>i.submission_id===selected);
   if(!enabled||!ready||busy||hasPending||!confirmed||reason.trim().length<12||
      !source||source.review_status==='REJECT_EVIDENCE'||
      source.review_status==='REVOKE_EVIDENCE'||
      (source.review_status==='HOLD_FOR_PROVIDER_AUTHENTICATION'&&
        action==='HOLD_FOR_PROVIDER_AUTHENTICATION'))return;
   const command={submissionId:selected,action,reason:reason.trim(),
     requestKey:crypto.randomUUID().replaceAll('-','')};
   pending.current=command;setRevision(n=>n+1);
   void send(command);
 }
 return <section className="od-private od-manual-evidence"
   aria-label="CP77 independent evidence reviewer">
   <h4>CP77 — Independent Evidence Review / Hold, Reject, Revoke</h4>
   <p className="od-unavailable">
     এটি কেবল CP76-এর UNVERIFIED evidence-এর স্বাধীন যাচাই-পরবর্তী
     Hold, Reject বা Revoke রেকর্ড করে। metadata match ব্যাংকের প্রকৃত প্রমাণ নয়।
     এখানে evidence acceptance, verified settlement, commission, payout বা
     Shop suspension বাটন নেই।
   </p>
   {!enabled&&<p role="status">Independent review gate বন্ধ।</p>}
   {error&&<p role="alert" className="od-error">{error}</p>}
   {notice&&<p role="status" className="od-success">{notice}</p>}
   {hasPending&&<div className="od-warning" role="status">
     Review ফল অনিশ্চিত; নতুন action বন্ধ। একই key দিয়ে retry করুন।
     <button type="button" className="od-secondary"
       disabled={busy||!ready} onClick={()=>pending.current&&void send(pending.current)}>
       একই Review Retry
     </button>
   </div>}
   {ready&&<div className="od-manual-forms">
     <div className="od-contract">
       <h4>Unverified evidence review queue</h4>
       <button type="button" className="od-secondary" disabled={busy||hasPending}
         onClick={()=>void loadIndependentEvidenceReviews()
           .then(setPage).catch(e=>setError(e instanceof Error?e.message:'Refresh error'))}>
         Review Queue Refresh
       </button>
       {page?.items.map(item=><article className="od-contract" key={item.submission_id}>
         <strong>Evidence: {item.submission_id}</strong>
         <small>Proof request: {item.proof_request_id} · Shop: {item.shop_id}</small>
         <span>Status: {item.review_status}</span>
         <small>Amount: {String(item.amount_matches)} · Channel: {String(item.channel_matches)}
           · Reference: {String(item.reference_matches)} · Time: {String(item.settled_at_matches)}
           (all metadata only; NOT verified)
         </small>
         {item.review_status!=='REJECT_EVIDENCE'&&item.review_status!=='REVOKE_EVIDENCE'?
           <button type="button" className="od-secondary" disabled={busy||hasPending}
             onClick={()=>{
               setSelected(item.submission_id);setReason('');setConfirmed(false);
               setAction(item.review_status==='HOLD_FOR_PROVIDER_AUTHENTICATION'?
                 'REVOKE_EVIDENCE':'HOLD_FOR_PROVIDER_AUTHENTICATION');
             }}>
             Independent Review নির্বাচন
           </button>:
           <small>Terminal review closed — আর পরিবর্তন সম্ভব নয়</small>}
       </article>)}
       {!page?.items.length&&<p>কোনো quarantined evidence নেই।</p>}
       {page?.hasNext&&<button type="button" className="od-secondary"
         disabled={busy||hasPending} onClick={()=>void(async()=>{
           try{
             const next=await loadIndependentEvidenceReviews(page.nextCursor??undefined);
             setPage(prev=>prev?{...next,items:[
               ...prev.items,...next.items.filter(item=>
                 !prev.items.some(old=>old.submission_id===item.submission_id))
             ]}:next);
           }catch(e){setError(e instanceof Error?e.message:'Pagination error');}
         })()}>
         আরও Evidence
       </button>}
     </div>
     <form className="od-action-form od-contract" onSubmit={submit}>
       <h4>Independent Finance evidence disposition</h4>
       <label>Selected CP76 Evidence UUID
         <input required readOnly value={selected}
           placeholder="Review queue থেকে evidence নির্বাচন করুন"/>
       </label>
       <label>Action — verification/payout নয়
         <select required disabled={busy||hasPending} value={action}
           onChange={e=>setAction(e.target.value as Action)}>
           {Object.entries(descriptions).map(([key,value])=>
             <option key={key} value={key}
               disabled={page?.items.find(item=>item.submission_id===selected)
                  ?.review_status==='HOLD_FOR_PROVIDER_AUTHENTICATION'&&
                  key==='HOLD_FOR_PROVIDER_AUTHENTICATION'}>
               {value}
             </option>)}
         </select>
       </label>
       <label>Independent reviewer-এর audit কারণ
         <textarea required minLength={12} maxLength={500}
           disabled={busy||hasPending} value={reason}
           onChange={e=>setReason(e.target.value)}/>
       </label>
       <label className="od-confirm"><input type="checkbox"
         checked={confirmed} disabled={busy||hasPending}
         onChange={e=>setConfirmed(e.target.checked)}/>
         আমি evidence submitter, proof requester, receipt poster বা statement
         certificate issuer নই। এই action কোনো bank verification,
         Shop suspension, Dealer commission বা payout নয়।
       </label>
       <button type="submit" className="od-primary"
         disabled={!selected||!confirmed||busy||hasPending}>
         Independent Review Record
       </button>
     </form>
   </div>}
 </section>;
}
