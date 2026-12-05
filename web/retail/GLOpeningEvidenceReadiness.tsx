import React,{useState} from 'react';
import {projectOpeningEvidenceReadiness,type ReadinessDraft} from '../../shared/gl-opening-evidence-readiness.js';
import type {compareOpeningSources} from '../../shared/gl-opening-source-comparison.js';
import type {OpeningEvidenceAuditRow} from '../../shared/gl-opening-evidence-audit.js';

type Source=ReturnType<typeof compareOpeningSources>;
type Audit={mode:'OPENING_EVIDENCE_INTEGRITY_ONLY';scope:'CURRENT_SAVED_REVISION';
 draftRevision:string;rows:OpeningEvidenceAuditRow[];totalLines:number;referenceLines:number;
 verifiedByteLines:number;fullyStoredLines:number;attentionLines:number;
 sourceAmountsIndependentlyVerified:false;thirdPartyAuthenticityVerified:false;
 evidenceVerified:false;openingSourceEligible:false;canImportOpeningBalances:false;canPostJournal:false};
type Owner=Parameters<typeof projectOpeningEvidenceReadiness>[0]['owner'];
const sourceLabels={
 MATCHED_RECORDED_TOTAL:'রেকর্ডভিত্তিক উৎস-গ্রুপের মোট মিলে গেছে (প্রতি লাইনের প্রমাণ নয়)',
 AMOUNT_MISMATCH:'উৎস-গ্রুপের অঙ্কে অমিল',
 SOURCE_UNKNOWN:'রেকর্ডভিত্তিক উৎস অজানা',
 DRAFT_MISSING_OR_INVALID:'খসড়ার গঠন/রিভিশনে সমস্যা',
 EXTERNAL_EVIDENCE_REQUIRED:'বাহ্যিক/পুরোনো উৎসের প্রমাণ আলাদা প্রয়োজন'
} as const;
const fileLabels={
 CORRECTION_REQUESTED:'সংশোধনের নোট আছে',
 BYTE_INTEGRITY_FAILURE:'দলিলের মূল bytes মেলেনি',
 REFERENCE_MISSING:'Fingerprint নেই',
 ORIGINAL_NOT_STORED:'মূল দলিল সংরক্ষিত নেই',
 ORIGINAL_PARTIAL:'কিছু মূল দলিল অনুপস্থিত',
 LOCAL_BYTES_INTACT_EXTERNAL_UNVERIFIED:'মূল ফাইলের bytes অক্ষত, সত্যতা স্বাধীনভাবে যাচাই নয়'
} as const;
const ownerLabels={
 OWNER_CONFIRMED:'Owner নিজে নিশ্চিত করেছেন (স্বাধীন উৎসের যাচাই নয়)',
 OWNER_WITHDRAWN:'Owner নিশ্চিতকরণ প্রত্যাহার করেছেন'
} as const;
type Report=ReturnType<typeof projectOpeningEvidenceReadiness>;
/** GL04J: reuse existing source comparison, Owner latest and GL04H audit.
 * Zero new server routes, database mutations, gates, or posting authority. */
export function GLOpeningEvidenceReadiness({shopId,draft}:{shopId:string;draft:ReadinessDraft}){
 const [report,setReport]=useState<Report|null>(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [visible,setVisible]=useState(12);
 async function show(){
   if(busy)return;
   setBusy(true);setReport(null);setMessage('');setVisible(12);
   const base='/api/shops/'+encodeURIComponent(shopId)+'/accounting/opening-draft/';
   const rev=encodeURIComponent(draft.revision);
   const headers={'x-ozzyl-client':'1'};
   try{
     const endpoints=['source-comparison?revision='+rev,'evidence-audit?revision='+rev,
       'owner-source-assertions?revision='+rev];
     const results=await Promise.all(endpoints.map(async url=>{
       const res=await fetch(base+url,{credentials:'same-origin',cache:'no-store',headers});
       if(!res.ok)throw Error(res.status===409?'খসড়া বা Fiscal revision পরিবর্তিত—আবার লোড করুন।':
         'উৎস/দলিল যাচাই পাওয়া যায়নি (HTTP '+res.status+')');
       return await res.json() as unknown;
     }));
     const answer=projectOpeningEvidenceReadiness({
       draft,source:results[0] as Source,audit:results[1] as Audit,owner:results[2] as Owner});
     setReport(answer);
   }catch(e){setMessage((e as Error).message);}
   finally{setBusy(false);}
 }
 return <section className="g17-note" aria-label="Consolidated opening evidence gaps">
   <h4>উৎস ও দলিলের ঘাটতি — GL-04J</h4>
   <p>এক ক্লিকে বর্তমান সংরক্ষিত খসড়ার POS/স্টক/সরবরাহকারী গ্রুপের অঙ্ক,
     মূল ফাইলের SHA-256, সংশোধন-নোট এবং Owner-এর সর্বশেষ সিদ্ধান্ত পাশাপাশি দেখুন।
     কোনো নতুন approval বা posting gate তৈরি হয় না।</p>
   <button type="button" className="secondary" disabled={busy} onClick={()=>void show()}>
     {busy?'উৎস ও দলিল পরীক্ষা চলছে…':'সব উৎস ও দলিলের ঘাটতি একসঙ্গে দেখুন'}
   </button>
   {message&&<p role="alert">{message}</p>}
   {report&&<div>
     <p><strong>সংরক্ষিত Revision {report.draftRevision}</strong> · মোট লাইন {report.totalLines} ·
       মূল bytes অক্ষত {report.originalIntact} · Owner নিজে নিশ্চিত করেছেন {report.ownerConfirmed} ·
       POS source গ্রুপের মোট মিলেছে {report.recordedLineMatched} লাইনের ক্ষেত্রে ·
       স্থানীয় যাচাইয়ে আরও তথ্য প্রয়োজন {report.requiresAttention}</p>
     <p>গ্রুপের মোট মিলে গেলেও প্রত্যেক লাইন বা বাহ্যিক ব্যাংক/সরবরাহকারী নিশ্চিতকৃত নয়।</p>
     {report.lines.slice(0,visible).map(entry=><div key={entry.lineIndex}>
       <strong>{entry.lineIndex+1}. {entry.source} — {entry.evidenceRef}</strong>
       <p>{fileLabels[entry.integrity]}</p>
       <p>{entry.ownerDecision?ownerLabels[entry.ownerDecision]:'Owner-এর নিশ্চিতকরণ নেই'}</p>
       <p>{sourceLabels[entry.comparisonStatus]}</p>
     </div>)}
     {visible<report.lines.length&&<button type="button" className="secondary"
       onClick={()=>setVisible(v=>Math.min(v+20,report.lines.length))}>আরও লাইন দেখুন</button>}
     <p>Independent source verified: NO · Opening import: OFF · Journal Posting: OFF</p>
   </div>}
 </section>;
}
