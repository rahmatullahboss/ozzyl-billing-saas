import React,{useState} from 'react';
import type {OpeningDraftLine} from '../../shared/gl-opening-draft.js';
import type {OpeningEvidenceAuditRow,OpeningEvidenceAuditStatus} from '../../shared/gl-opening-evidence-audit.js';

type Draft={revision:string;lines:OpeningDraftLine[]};
type Result={
 mode:'OPENING_EVIDENCE_INTEGRITY_ONLY';scope:'CURRENT_SAVED_REVISION';
 draftRevision:string;rows:OpeningEvidenceAuditRow[];
 totalLines:number;referenceLines:number;verifiedByteLines:number;fullyStoredLines:number;attentionLines:number;
 sourceAmountsIndependentlyVerified:false;thirdPartyAuthenticityVerified:false;evidenceVerified:false;
 openingSourceEligible:false;canImportOpeningBalances:false;canPostJournal:false;
};
const descriptions:Record<OpeningEvidenceAuditStatus,string>={
 CORRECTION_REQUESTED:'সংশোধনের নোট আছে',
 BYTE_INTEGRITY_FAILURE:'মূল ফাইলের অখণ্ডতায় সমস্যা',
 REFERENCE_MISSING:'দলিলের fingerprint নেই',
 ORIGINAL_NOT_STORED:'মূল ফাইল এখনও সংরক্ষিত হয়নি',
 ORIGINAL_PARTIAL:'কিছু মূল ফাইল অনুপস্থিত বা অসম্পূর্ণ',
 LOCAL_BYTES_INTACT_EXTERNAL_UNVERIFIED:'মূল ফাইলের bytes অক্ষত; বাহ্যিক সত্যতা অযাচাইকৃত'
};
const matching=(x:OpeningDraftLine,y:OpeningDraftLine)=>x.source===y.source&&
 x.accountId===y.accountId&&x.accountRevision===y.accountRevision&&
 x.evidenceRef===y.evidenceRef&&x.amountMinor===y.amountMinor&&x.side===y.side;
function contract(x:Result,draft:Draft):boolean{
 return x.mode==='OPENING_EVIDENCE_INTEGRITY_ONLY'&&
 x.scope==='CURRENT_SAVED_REVISION'&&x.draftRevision===draft.revision&&
 x.sourceAmountsIndependentlyVerified===false&&x.thirdPartyAuthenticityVerified===false&&
 x.evidenceVerified===false&&x.openingSourceEligible===false&&
 x.canImportOpeningBalances===false&&x.canPostJournal===false&&
 x.totalLines===draft.lines.length&&Array.isArray(x.rows)&&
 x.rows.length===draft.lines.length&&
 x.rows.every((r,i)=>r.lineIndex===i&&r.line&&matching(r.line,draft.lines[i])&&
   Object.hasOwn(descriptions,r.status));
}
/** GL04H local custody audit. Explicitly not a source authenticity
 * assessment, certification, proof approval or accounting activation. */
export function GLOpeningEvidenceAudit({shopId,draft}:{shopId:string;draft:Draft}){
 const [result,setResult]=useState<Result|null>(null);
 const [visible,setVisible]=useState(12);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 async function inspect(){
   if(busy)return;
   setBusy(true);setResult(null);setMessage('');setVisible(12);
   try{
     const res=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/accounting/opening-draft/evidence-audit?revision='+
       encodeURIComponent(draft.revision),
       {credentials:'same-origin',cache:'no-store',headers:{'x-ozzyl-client':'1'}});
     if(!res.ok)throw Error(res.status===409?'খসড়া বা Fiscal revision পরিবর্তিত হয়েছে; খসড়া পুনরায় লোড করুন।':
       'Evidence audit পাওয়া যায়নি (HTTP '+res.status+')');
     const data=await res.json() as Result;
     if(!contract(data,draft))throw Error('বর্তমান খসড়ার সঙ্গে Evidence Audit-এর server proof মেলেনি।');
     setResult(data);
   }catch(e){setMessage((e as Error).message);}
   finally{setBusy(false);}
 }
 return <section className="g17-note" aria-label="Opening evidence integrity audit">
   <h4>দলিল ও প্রমাণের ঘাটতি — GL-04H</h4>
   <p>সংরক্ষিত খসড়ার প্রত্যেকটি লাইনে fingerprint, মূল ফাইলের SHA-256 এবং সংশোধনের নোট মিলিয়ে দেখুন।
     এটি ফাইলের অখণ্ডতা যাচাই, ব্যাংক/সরবরাহকারীর হিসাব বা আর্থিক তথ্য সত্য—এমন নিশ্চয়তা নয়।</p>
   <button type="button" className="secondary" disabled={busy} onClick={()=>void inspect()}>
     {busy?'দলিল অডিট হচ্ছে…':'দলিল ও প্রমাণের অবস্থা যাচাই'}
   </button>
   {message&&<p role="alert">{message}</p>}
   {result&&<div>
     <p><strong>Draft revision {result.draftRevision}</strong> · মোট লাইন {result.totalLines} ·
       Fingerprint আছে {result.referenceLines} · সব মূল কপি অক্ষত {result.fullyStoredLines} ·
       পর্যালোচনা প্রয়োজন {result.attentionLines}</p>
     {result.rows.slice(0,visible).map(item=><div key={item.lineIndex}>
       <strong>{item.lineIndex+1}. {item.line.source} — {item.line.evidenceRef}</strong>
       <p>{descriptions[item.status]}</p>
       <small>Fingerprint {item.fingerprintCount} · সংরক্ষিত ফাইল {item.custodyCount} ·
         Hash অক্ষত {item.bytesIntegrityCount}
         {item.latestReviewDecision==='NEEDS_CORRECTION'&&' · সংশোধনের নোট রয়েছে'}
         {item.latestReviewDecision==='REFERENCE_REVIEWED'&&' · মালিক রেফারেন্স দেখেছেন (সত্যতা যাচাই নয়)'}
       </small>
     </div>)}
     {result.rows.length>visible&&<button type="button" className="secondary"
       onClick={()=>setVisible(v=>Math.min(result.rows.length,v+20))}>আরও লাইন দেখুন</button>}
     <p>Independent source confirmation: NO · Opening source eligibility: NO ·
       Journal Posting: OFF</p>
   </div>}
 </section>;
}
