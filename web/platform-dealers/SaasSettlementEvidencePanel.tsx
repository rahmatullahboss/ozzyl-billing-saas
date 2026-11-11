import React,{useEffect,useRef,useState} from 'react';
import {minorToTaka,takaToMinor} from './dealer-contract-draft.js';
import {
  digestLocalStatement,loadEvidenceQueue,submitEvidence,
  type EvidenceInput,type EvidenceQueue
} from './saas-settlement-evidence-api.js';

export function SaasSettlementEvidencePanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string
}){
 const [page,setPage]=useState<EvidenceQueue|null>(null);
 const [selected,setSelected]=useState('');
 const [amount,setAmount]=useState('');
 const [channel,setChannel]=useState<'BKASH_MERCHANT'|'BANK_TRANSFER'>('BANK_TRANSFER');
 const [reference,setReference]=useState('');
 const [settledAt,setSettledAt]=useState('');
 const [custodyRef,setCustodyRef]=useState('');
 const [reason,setReason]=useState('');
 const [file,setFile]=useState<File|null>(null);
 const [checked,setChecked]=useState(false);
 const [ready,setReady]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [revision,setRevision]=useState(0);
 const pending=useRef<EvidenceInput|null>(null);
 const hasPending=pending.current!==null;
 useEffect(()=>{
   let active=true;
   pending.current=null;setRevision(x=>x+1);setReady(false);setBusy(false);
   setPage(null);setSelected('');setAmount('');setReference('');setSettledAt('');
   setCustodyRef('');setReason('');setFile(null);setChecked(false);
   setError('');setNotice('');setChannel('BANK_TRANSFER');
   if(!enabled)return ()=>{active=false;};
   void loadEvidenceQueue().then(data=>{
     if(active){setPage(data);setReady(true);}
   }).catch(e=>{if(active)setError(e instanceof Error?e.message:'Evidence queue unavailable');});
   return ()=>{active=false;};
 },[enabled,sessionScope]);
 useEffect(()=>{
   if(!hasPending)return;
   const blocker=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
   window.addEventListener('beforeunload',blocker);
   return ()=>window.removeEventListener('beforeunload',blocker);
 },[hasPending,revision]);
 async function send(command:EvidenceInput){
   setBusy(true);setError('');setNotice('');
   try{
     const result=await submitEvidence(command);
     pending.current=null;setRevision(x=>x+1);
     setNotice(
       'Metadata archived as UNVERIFIED. '+
       (result.amountMatches&&result.channelMatches&&result.referenceMatches&&
       result.settledAtMatches?'Four metadata fields match (NOT bank verification).':
       'Metadata mismatch: independent investigation required.')+
       ' কোনো Dealer payable বা customer access পরিবর্তন হয়নি।'
     );
     const updated=await loadEvidenceQueue();
     setPage(updated);setSelected('');setReason('');setFile(null);
     setAmount('');setReference('');setSettledAt('');setCustodyRef('');setChecked(false);
   }catch(e){
     setError(e instanceof Error?e.message:'Uncertain result; original requestKey দিয়ে Retry করুন।');
   }finally{setBusy(false);}
 }
 async function submit(e:React.FormEvent){
   e.preventDefault();
   const row=page?.items.find(item=>item.request_id===selected);
   const minor=takaToMinor(amount);
   if(!enabled||!ready||busy||hasPending||!row||row.submission_count>=10||
      !checked||!file||!minor||!/^[1-9]\d{0,14}$/.test(minor)||
      !settledAt||!Number.isFinite(new Date(settledAt).getTime()))return;
   setBusy(true);setError('');setNotice('');
   try{
     // File contents remain local; only the resulting integrity fingerprint
     // is passed to the API. The file MUST already be in approved private custody.
     const hash=await digestLocalStatement(file);
     const command:EvidenceInput={
       proofRequestId:row.request_id,observedAmountMinor:minor,
       observedPaymentChannel:channel,
       observedExternalReference:reference.trim().toUpperCase(),
       observedSettledAt:new Date(settledAt).toISOString(),
       evidenceSha256:hash,privateCustodyReference:custodyRef.trim().toUpperCase(),
       reason:reason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
     };
     pending.current=command;setRevision(x=>x+1);
     await send(command);
   }catch(e){
     setError(e instanceof Error?e.message:'Metadata invalid; no evidence submitted.');
     setBusy(false);
   }
 }
 return <section className="od-private od-manual-evidence"
   aria-label="CP76 unverified external evidence intake">
   <h4>CP76 — Independent Statement Metadata Intake</h4>
   <p className="od-unavailable">
     এখানে PDF/CSV শুধু আপনার ব্রাউজারে SHA-256 hash করা হয়; মূল ফাইল
     সার্ভারে upload বা সংরক্ষণ হয় না। প্রমাণটি আগে approved private custody-তে
     রাখুন, তারপর তার reference দিন। Metadata মিলে গেলেও bank/PSP
     verification, subscription change, Dealer earning এবং payout হবে না।
   </p>
   {!enabled&&<p role="status">CP76 evidence intake gate বন্ধ।</p>}
   {error&&<p role="alert" className="od-error">{error}</p>}
   {notice&&<p role="status" className="od-success">{notice}</p>}
   {hasPending&&<div role="status" className="od-warning">
     আগের submission-এর ফল অনিশ্চিত। একই key পুনরায় ব্যবহার করুন।
     <button type="button" className="od-secondary" disabled={busy||!ready}
       onClick={()=>pending.current&&void send(pending.current)}>
       একই Evidence Retry
     </button>
   </div>}
   {ready&&<div className="od-manual-forms">
     <div className="od-contract">
       <h4>Pending external proof requests</h4>
       <button type="button" className="od-secondary"
         disabled={busy||hasPending}
         onClick={()=>void loadEvidenceQueue().then(setPage).catch(e=>
           setError(e instanceof Error?e.message:'Queue refresh failed'))}>
         Evidence Queue Refresh
       </button>
       {page?.items.map(item=><article className="od-contract" key={item.request_id}>
         <strong>Proof request: {item.request_id}</strong>
         <small>Receipt: {item.receipt_id} · Shop: {item.shop_id}</small>
         <span>Internal original ৳{minorToTaka(item.original_received_minor)}</span>
         <small>{item.submission_count} quarantined submissions,
           {item.metadata_matches_count} metadata-only matches (UNVERIFIED)</small>
         <button type="button" className="od-secondary"
           disabled={busy||hasPending||item.submission_count>=10}
           onClick={()=>{setSelected(item.request_id);setReason('');setChecked(false);}}>
           Evidence Metadata নির্বাচন
         </button>
       </article>)}
       {!page?.items.length&&<p>কোনো independent proof request নেই।</p>}
       {page?.hasNext&&<button type="button" className="od-secondary"
         disabled={busy||hasPending}
         onClick={()=>void(async()=>{
           try{
             const next=await loadEvidenceQueue(page.nextCursor??undefined);
             setPage(prev=>prev?{...next,items:[...prev.items,...next.items.filter(item=>
               !prev.items.some(old=>old.request_id===item.request_id))]}:next);
           }catch(e){setError(e instanceof Error?e.message:'Pagination error');}
         })()}>
         আরও request
       </button>}
     </div>
     <form className="od-action-form od-contract" onSubmit={e=>void submit(e)}>
       <h4>Metadata-only handoff</h4>
       <label>Selected proof request ID
         <input readOnly required value={selected}
           placeholder="বাম থেকে request নির্বাচন করুন"/>
       </label>
       <label>Statement-এ দেখা Gross (৳)
         <input required value={amount} onChange={e=>setAmount(e.target.value)}
           disabled={busy||hasPending} placeholder="123.45"/>
       </label>
       <label>Payment channel
         <select value={channel} disabled={busy||hasPending}
           onChange={e=>setChannel(e.target.value as typeof channel)}>
           <option value="BANK_TRANSFER">Bank transfer</option>
           <option value="BKASH_MERCHANT">bKash Merchant</option>
         </select>
       </label>
       <label>Statement external transaction reference
         <input required value={reference} disabled={busy||hasPending}
           onChange={e=>setReference(e.target.value)} placeholder="BANKREF2026"/>
       </label>
       <label>Statement observed settlement date/time
         <input required type="datetime-local" value={settledAt} disabled={busy||hasPending}
           onChange={e=>setSettledAt(e.target.value)}/>
       </label>
       <label>Approved private archive custody ID (not URL, account number, filename)
         <input required minLength={12} maxLength={80}
           value={custodyRef} disabled={busy||hasPending}
           onChange={e=>setCustodyRef(e.target.value)} placeholder="ARCHIVE_PROOF_2026"/>
       </label>
       <label>Local statement PDF/CSV (hash only; no file upload)
         <input required type="file" accept=".pdf,.csv,application/pdf,text/csv"
           disabled={busy||hasPending}
           onChange={e=>setFile(e.target.files?.[0]??null)}/>
       </label>
       <label>Independent Finance reason
         <textarea required minLength={8} maxLength={500} value={reason}
           disabled={busy||hasPending} onChange={e=>setReason(e.target.value)}/>
       </label>
       <label className="od-confirm">
         <input type="checkbox" checked={checked} disabled={busy||hasPending}
           onChange={e=>setChecked(e.target.checked)}/>
         আমি original proof requester, receipt poster বা owner certifier নই।
         ফাইলটি আলাদা approved private custody-তে রাখা হয়েছে; এটি এখনও UNVERIFIED।
       </label>
       <button type="submit" className="od-primary"
         disabled={busy||hasPending||!selected||!file||!checked}>
         EVIDENCE_SUBMITTED_UNVERIFIED
       </button>
     </form>
   </div>}
 </section>;
}
