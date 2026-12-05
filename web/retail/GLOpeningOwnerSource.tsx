import React,{useEffect,useState} from 'react';
import type {OpeningDraftLine} from '../../shared/gl-opening-draft.js';

type Draft={openingDate:string;fiscalPolicyRevision:string;revision:string;lines:OpeningDraftLine[]};
type Decision='OWNER_CONFIRMED'|'OWNER_WITHDRAWN';
type Event={
 id:string;draftRevision:string;openingDate:string;fiscalRevision:string;lineIndex:number;
 line:OpeningDraftLine;documentId:string;amountMinor:string;sourceCutoffDate:string;
 decision:Decision;note:string;recordedBy:string;recordedAt:string
};
type Document={id:string;sha256:string;byteSize:string;mimeType:string;recordedAt:string};
type Boundary={mode:'OPENING_OWNER_SOURCE_ASSERTION_ONLY';ownerAttestationOnly:true;
 independentBankOrSupplierVerified:false;sourceAmountsIndependentlyVerified:false;
 evidenceVerified:false;sourceEligibleForPosting:false;
 canImportOpeningBalances:false;canPostJournal:false};
type Result=Boundary&{draftRevision:string;latest?:Event[];
 originalDocuments?:Document[];lineIndex?:number;event?:Event;
 events?:Event[];nextOffset?:number|null};
const contract=(x:Result)=>x.mode==='OPENING_OWNER_SOURCE_ASSERTION_ONLY'&&
 x.ownerAttestationOnly===true&&x.independentBankOrSupplierVerified===false&&
 x.sourceAmountsIndependentlyVerified===false&&x.evidenceVerified===false&&
 x.sourceEligibleForPosting===false&&x.canImportOpeningBalances===false&&x.canPostJournal===false;
function same(a:OpeningDraftLine,b:OpeningDraftLine){
 return a.source===b.source&&a.accountId===b.accountId&&a.accountRevision===b.accountRevision&&
  a.amountMinor===b.amountMinor&&a.evidenceRef===b.evidenceRef&&a.side===b.side;
}
const money=(v:string)=>{
 if(!/^(0|[1-9]\d{0,18})$/.test(v))return 'অবৈধ';
 const n=BigInt(v);return (n/100n).toLocaleString('en-US')+'.'+String(n%100n).padStart(2,'0');
};
function previousDay(date:string):string{
 const millis=Date.parse(date+'T00:00:00Z');
 return Number.isFinite(millis)?new Date(millis-86400000).toISOString().slice(0,10):'';
}
/** Owner self-attested amount, never a bank/supplier verified statement. */
export function GLOpeningOwnerSource({shopId,draft}:{shopId:string;draft:Draft}){
 const [lineIndex,setLineIndex]=useState(0);
 const [docs,setDocs]=useState<Document[]>([]);
 const [latest,setLatest]=useState<Event[]>([]);
 const [documentId,setDocumentId]=useState('');
 const [decision,setDecision]=useState<Decision>('OWNER_CONFIRMED');
 const [note,setNote]=useState('');
 const [ack,setAck]=useState(false);
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(false);
 const [activated,setActivated]=useState(false);
 const [message,setMessage]=useState('');
 const [attempt,setAttempt]=useState<{id:string;draftRevision:string;lineIndex:number;
  documentId:string;amountMinor:string;sourceCutoffDate:string;decision:Decision;note:string}|null>(null);
 const [history,setHistory]=useState<Event[]|null>(null);
 const [nextOffset,setNextOffset]=useState<number|null>(null);
 const base='/api/shops/'+encodeURIComponent(shopId)+'/accounting/opening-draft/owner-source-assertions';
 const line=draft.lines[lineIndex];
 const cutoff=previousDay(draft.openingDate);
 const last=latest.find(e=>e.lineIndex===lineIndex&&e.draftRevision===draft.revision&&
  same(e.line,line))??null;
 const verifiedDocs=docs.filter(d=>/^[0-9a-f]{64}$/.test(d.sha256)&&
  /^[0-9a-f-]{36}$/.test(d.id));
 async function read(path:string,signal?:AbortSignal):Promise<Result>{
   const response=await fetch(base+path,{credentials:'same-origin',cache:'no-store',
     signal,headers:{'x-ozzyl-client':'1'}});
   if(!response.ok)throw Error(response.status===409?'Draft বা Fiscal revision পরিবর্তিত; রিলোড করুন।':
      'Owner উৎস যাচাই লোড হয়নি (HTTP '+response.status+')');
   const data=await response.json() as Result;
   if(!contract(data)||data.draftRevision!==draft.revision)throw Error('Owner source response প্রমাণ মেলেনি');
   return data;
 }
 async function loadLatest(signal?:AbortSignal){
   const data=await read('?revision='+encodeURIComponent(draft.revision),signal);
   if(!Array.isArray(data.latest)||data.latest.some(e=>e.draftRevision!==draft.revision||
     !draft.lines[e.lineIndex]||!same(e.line,draft.lines[e.lineIndex])))
     throw Error('Owner উৎস রিসিপ্টে লাইন মেলেনি');
   if(!signal?.aborted)setLatest(data.latest);
 }
 useEffect(()=>{
   if(!activated)return;
   const ctrl=new AbortController();setLoading(true);setDocs([]);setDocumentId('');
   setHistory(null);setNextOffset(null);setMessage('');setAttempt(null);setAck(false);
   void loadLatest(ctrl.signal).catch(e=>{
     if(!ctrl.signal.aborted)setMessage((e as Error).message);
   });
   // Dedicated stored-original selector is line-scoped to avoid long document lists.
   void read('/documents?revision='+encodeURIComponent(draft.revision)+'&lineIndex='+lineIndex,ctrl.signal)
     .then(data=>{
       if(data.lineIndex!==lineIndex||!Array.isArray(data.originalDocuments)||
         data.originalDocuments.length>20)throw Error('মূল দলিলের তালিকা অনির্ভরযোগ্য');
       if(!ctrl.signal.aborted)setDocs(data.originalDocuments);
     }).catch(e=>{if(!ctrl.signal.aborted)setMessage((e as Error).message)})
     .finally(()=>{if(!ctrl.signal.aborted)setLoading(false)});
   return()=>ctrl.abort();
 },[shopId,draft.revision,lineIndex,activated]);
 async function submit(){
   if(busy||loading||!line||!cutoff||!ack||!documentId||!note.trim())return;
   setBusy(true);setMessage('');
   const input=attempt??{id:crypto.randomUUID(),draftRevision:draft.revision,lineIndex,
     documentId,amountMinor:line.amountMinor,sourceCutoffDate:cutoff,
     decision,note:note.trim()};
   setAttempt(input);
   try{
     if(!verifiedDocs.some(d=>d.id===input.documentId))throw Error('এই লাইনের অক্ষত মূল ফাইল নির্বাচন করুন');
     const res=await fetch(base,{method:'POST',credentials:'same-origin',
       headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(input)});
     if(!res.ok)throw Error(res.status===409?'Draft/দলিল/অঙ্ক পরিবর্তিত হয়েছে বা ID conflict।':
       'Owner confirmation সংরক্ষণ নিশ্চিত নয় (HTTP '+res.status+'); একই ID দিয়ে আবার চেষ্টা করুন।');
     const data=await res.json() as Result;const event=data.event;
     if(!contract(data)||!event||event.id!==input.id||event.draftRevision!==input.draftRevision||
       event.openingDate!==draft.openingDate||event.fiscalRevision!==draft.fiscalPolicyRevision||
       event.lineIndex!==lineIndex||event.documentId!==input.documentId||
       event.amountMinor!==input.amountMinor||event.sourceCutoffDate!==input.sourceCutoffDate||
       event.decision!==input.decision||event.note!==input.note||!event.recordedBy||!event.recordedAt||
       !same(event.line,line))throw Error('Owner assertion-এর server receipt অনির্ভরযোগ্য; একই ID দিয়ে পুনরায় চেষ্টা করুন');
     setAttempt(null);setAck(false);setNote('');setHistory(null);setNextOffset(null);
     setMessage('Owner-এর নিজস্ব নিশ্চিতকরণ সংরক্ষিত; ব্যাংক বা সরবরাহকারী স্বাধীনভাবে যাচাই হয়নি।');
     try{await loadLatest();}catch{setMessage('Receipt সংরক্ষিত; History আবার লোড করুন।');}
   }catch(e){setMessage((e as Error).message);}
   finally{setBusy(false);}
 }
 async function openHistory(offset=0){
   setBusy(true);setMessage('');
   try{
     const data=await read('/history?revision='+draft.revision+
       '&lineIndex='+lineIndex+'&offset='+offset);
     if(data.lineIndex!==lineIndex||!Array.isArray(data.events)||
       data.events.some(e=>e.draftRevision!==draft.revision||e.lineIndex!==lineIndex||
        !same(e.line,line)))throw Error('History-এর line proof মেলেনি');
     setHistory(old=>offset===0?data.events!:[...(old??[]),...data.events!]);
     setNextOffset(data.nextOffset??null);
   }catch(e){setMessage((e as Error).message);}
   finally{setBusy(false);}
 }
 return <section className="g17-note" aria-label="Owner source amount confirmation">
   <h4>মূল দলিল দেখে অঙ্কের মালিকানা নিশ্চিতকরণ — GL-04I</h4>
   <p>আপনি নিজে দলিল দেখে সংরক্ষিত Opening Balance-এর অঙ্ক মিলিয়েছেন কি না, তার
     অপরিবর্তনীয় রেকর্ড। এটি <strong>Owner-confirmed</strong>—ব্যাংক, সরবরাহকারী বা
     স্বাধীন কোনো কর্তৃপক্ষের Verified নয়। হিসাব পোস্ট করার অনুমতিও নয়।</p>
   {!activated&&<button type="button" className="secondary" onClick={()=>setActivated(true)}>
     মূল দলিল ও Owner history লোড করুন
   </button>}
   <fieldset disabled={!activated||busy||loading||!!attempt}>
     <label>Opening Balance লাইন<select aria-label="Owner source line" value={lineIndex}
       onChange={e=>{setLineIndex(Number(e.target.value));setAttempt(null);setMessage('');setNote('');setAck(false);setHistory(null);}}>
       {draft.lines.map((l,i)=><option key={i} value={i}>{i+1}. {l.source} — {l.evidenceRef}</option>)}
     </select></label>
     <p>সংরক্ষিত অঙ্ক: <strong>৳{money(line.amountMinor)}</strong> ·
       উৎস cutoff: <strong>{cutoff||'অজানা'}</strong></p>
     <label>এই লাইনের সংরক্ষিত মূল দলিল
       <select aria-label="Owner original document" value={documentId} onChange={e=>{setDocumentId(e.target.value);setAck(false);}}>
         <option value="">মূল দলিল নির্বাচন করুন</option>
         {verifiedDocs.map(d=><option key={d.id} value={d.id}>
           {d.mimeType.split('/').pop()} · {d.sha256.slice(0,12)}… · {d.byteSize} bytes
         </option>)}
       </select>
     </label>
     {verifiedDocs.length===0&&<p>এই লাইনের মূল ফাইল নেই বা SHA-256 অক্ষত নয়।
       উপরের Fingerprint ও মূল কপি বিভাগে প্রথমে ফাইল সংরক্ষণ করুন।</p>}
     <label>Owner সিদ্ধান্ত<select aria-label="Owner confirmation decision" value={decision}
       onChange={e=>{setDecision(e.target.value as Decision);setAck(false);}}>
       <option value="OWNER_CONFIRMED">দলিল নিজে দেখে অঙ্ক মিলিয়েছি</option>
       <option value="OWNER_WITHDRAWN">আগের নিশ্চিতকরণ প্রত্যাহার করছি</option>
     </select></label>
     <label>সংক্ষিপ্ত নোট (ব্যাংক নম্বর বা ব্যক্তিগত তথ্য নয়)
       <textarea aria-label="Owner source note" rows={2} maxLength={240} value={note}
         onChange={e=>setNote(e.target.value)}/>
     </label>
     <label><input type="checkbox" aria-label="Owner document acknowledgement"
       checked={ack} onChange={e=>setAck(e.target.checked)}/>
       আমি এই মূল দলিল নিজে দেখে সংরক্ষিত অঙ্ক ও cutoff বুঝে সিদ্ধান্ত দিচ্ছি।
       এটি স্বাধীন যাচাই নয়।</label>
   </fieldset>
   <button type="button" className="secondary"
     disabled={!activated||busy||loading||(!attempt&&(!documentId||!note.trim()||!ack))}
     onClick={()=>void submit()}>{attempt?'একই Owner receipt পুনরায় চেষ্টা করুন':
       'Owner-এর সিদ্ধান্ত সংরক্ষণ করুন'}</button>
   {attempt&&<button type="button" className="secondary" disabled={busy}
     onClick={()=>setAttempt(null)}>নতুন Owner receipt প্রস্তুত করুন</button>}
   <button type="button" className="secondary" disabled={!activated||busy}
     onClick={()=>void openHistory()}>এই লাইনের Owner history</button>
   {message&&<p role="alert">{message}</p>}
   <p>সর্বশেষ Owner সিদ্ধান্ত: {last?(last.decision==='OWNER_CONFIRMED'?
      'OWNER CONFIRMED ONLY (external unverified)':'OWNER WITHDRAWN'):'কোনো Owner নিশ্চিতকরণ নেই'}</p>
   {history&&<div>
     <strong>Immutable Owner history ({history.length})</strong>
     {history.map(e=><p key={e.id}>{e.decision==='OWNER_CONFIRMED'?'Owner confirmed':'Withdrawn'}
       {' · '}{e.recordedAt} · {e.note}</p>)}
     {nextOffset!==null&&<button type="button" className="secondary" disabled={busy}
       onClick={()=>void openHistory(nextOffset)}>আরও ইতিহাস</button>}
   </div>}
   <p>Third-party amount verification: NO · Source posting eligibility: NO · Journal Posting: OFF</p>
 </section>;
}
