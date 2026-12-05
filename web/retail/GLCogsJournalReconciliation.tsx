import React,{useState} from 'react';
import './gl-fiscal-calendar.css';
type Status='SOURCE_UNVERIFIED'|'ORIGINAL_INVOICE_NOT_POSTED'|'COGS_NOT_POSTED'|
 'POSTED_COGS_SOURCE_DIGEST_MATCHED'|'BOOKED_SOURCE_DIGEST_MISMATCH'|
 'POSTED_INVOICE_AND_COGS_DIGESTS_MATCHED'|'ORIGINAL_INVOICE_SOURCE_MISMATCH'|
 'POSTED_AMOUNT_AND_AUDIT_MATCH_DIGEST_UNCHECKED'|'BOOKED_SOURCE_MISMATCH';
type Report={mode:'COGS_JOURNAL_RECONCILIATION_ONLY';status:Status;
 source:{mode:'COGS_SOURCE_ADMISSION_ONLY';status:'SOURCE_VERIFIED'|'BLOCKED';
  invoiceId:string;sourceCostMinor:string|null;blockers:string[];canPostJournal:false};
 journal:{journalId:string;effectiveDay:string;amountMinor:string;receiptDigest:string}|null;
 originalInvoiceAudited:boolean;bookedAmountAndAuditMatch:boolean;
 originalJournalDigestRecomputed:boolean;inventoryAssetBalanceReconciled:false;
 originalInvoiceDigestRecomputed:boolean;originalInvoiceDigestMatches:boolean;
  cogsSourceDigestRecomputed:boolean;cogsSourceDigestMatches:boolean;
  originalInvoiceSourceReplayed:boolean;
 returnsCovered:false;financialStatementsCertified:false;canPostJournal:false};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function money(minor:string|null){
 if(!minor||!/^(0|[1-9][0-9]*)$/.test(minor))return '—';
 const v=BigInt(minor);return '৳'+(v/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,',')+
  '.'+(v%100n).toString().padStart(2,'0');
}
const descriptions:Record<Status,string>={
 SOURCE_UNVERIFIED:'মূল Stock/Cost evidence অসম্পূর্ণ — reconciliation সম্ভব নয়',
 ORIGINAL_INVOICE_NOT_POSTED:'মূল Invoice Journal পোস্ট করা নেই বা তার audit অসম্পূর্ণ',
 COGS_NOT_POSTED:'মূল Source verified, কিন্তু COGS Journal এখনো পোস্ট হয়নি',
 POSTED_AMOUNT_AND_AUDIT_MATCH_DIGEST_UNCHECKED:'বুক করা COGS amount ও Audit মিলেছে; Source Digest যাচাই হয়নি',
 POSTED_COGS_SOURCE_DIGEST_MATCHED:'মূল COGS Source Digest, বুক করা Amount এবং Audit মিলেছে',
 POSTED_INVOICE_AND_COGS_DIGESTS_MATCHED:'Original Invoice ও COGS Source Digest—দুটোই Booked Journal-এর সঙ্গে মিলেছে',
 ORIGINAL_INVOICE_SOURCE_MISMATCH:'Original Invoice Source Digest আর Booked Journal-এর সঙ্গে মিলছে না',
 BOOKED_SOURCE_DIGEST_MISMATCH:'মূল COGS Source Digest আর Posted Journal-এর সঙ্গে মিলছে না',
 BOOKED_SOURCE_MISMATCH:'Journal amount, account lines বা original source/audit-এ অমিল'
};
function valid(r:Report,id:string){
 const allowed=Object.keys(descriptions);
 return r.mode==='COGS_JOURNAL_RECONCILIATION_ONLY'&&
  allowed.includes(r.status)&&r.source?.mode==='COGS_SOURCE_ADMISSION_ONLY'&&
  r.source.invoiceId===id&&r.source.canPostJournal===false&&
  typeof r.originalJournalDigestRecomputed==='boolean'&&
   r.inventoryAssetBalanceReconciled===false&&
   typeof r.originalInvoiceDigestRecomputed==='boolean'&&
   typeof r.originalInvoiceDigestMatches==='boolean'&&
  r.financialStatementsCertified===false&&r.returnsCovered===false&&
  r.canPostJournal===false&&
  typeof r.originalInvoiceAudited==='boolean'&&
  typeof r.bookedAmountAndAuditMatch==='boolean'&&
   typeof r.cogsSourceDigestRecomputed==='boolean'&&
   typeof r.cogsSourceDigestMatches==='boolean'&&
   typeof r.originalInvoiceSourceReplayed==='boolean'&&
   (r.originalInvoiceSourceReplayed===r.originalInvoiceDigestMatches)&&
   (r.originalJournalDigestRecomputed===r.originalInvoiceDigestMatches)&&
   (!r.originalInvoiceDigestMatches||r.originalInvoiceDigestRecomputed)&&
   (r.bookedAmountAndAuditMatch===
    (r.status==='POSTED_INVOICE_AND_COGS_DIGESTS_MATCHED'||
     r.status==='ORIGINAL_INVOICE_SOURCE_MISMATCH'||
     r.status==='POSTED_COGS_SOURCE_DIGEST_MATCHED'||
     r.status==='BOOKED_SOURCE_DIGEST_MISMATCH'||
     r.status==='POSTED_AMOUNT_AND_AUDIT_MATCH_DIGEST_UNCHECKED'))&&
   (r.cogsSourceDigestMatches===
    (r.status==='POSTED_INVOICE_AND_COGS_DIGESTS_MATCHED'||
     r.status==='ORIGINAL_INVOICE_SOURCE_MISMATCH'||
     r.status==='POSTED_COGS_SOURCE_DIGEST_MATCHED'))&&
   (r.originalInvoiceDigestMatches===(r.status==='POSTED_INVOICE_AND_COGS_DIGESTS_MATCHED'))&&
   (!r.cogsSourceDigestMatches||r.cogsSourceDigestRecomputed)&&
   Array.isArray(r.source.blockers)&&
  (r.source.status==='BLOCKED'?r.source.sourceCostMinor===null:
   r.source.status==='SOURCE_VERIFIED'&&
   typeof r.source.sourceCostMinor==='string'&&/^[1-9][0-9]*$/.test(r.source.sourceCostMinor))&&
  (r.journal===null||(uuid.test(r.journal.journalId)&&
    /^\d{4}-\d{2}-\d{2}$/.test(r.journal.effectiveDay)&&
    /^[0-9a-f]{64}$/.test(r.journal.receiptDigest)&&
    /^(0|[1-9][0-9]*)$/.test(r.journal.amountMinor)));
}
export function GLCogsJournalReconciliation({shopId}:{shopId:string}){
 const [invoiceId,setInvoiceId]=useState(''),[busy,setBusy]=useState(false),
  [error,setError]=useState(''),[report,setReport]=useState<Report|null>(null);
 async function check(){
  if(!uuid.test(invoiceId)||busy)return;
  setBusy(true);setError('');setReport(null);
  try{
   const res=await fetch('/api/shops/'+encodeURIComponent(shopId)+
    '/accounting/cogs-reconciliation/'+encodeURIComponent(invoiceId),
    {credentials:'same-origin'});
   if(!res.ok)throw Error(res.status===403?'Owner permission নেই।':
    'COGS Journal reconciliation পাওয়া যায়নি (HTTP '+res.status+')');
   const body=await res.json() as Report;
   if(!valid(body,invoiceId))throw Error('Immutable journal reconciliation প্রমাণ অসম্পূর্ণ।');
   setReport(body);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="g17-fiscal-preview" aria-label="COGS journal reconciliation">
  <details>
   <summary>COGS Journal — Source ও Audit Reconciliation</summary>
   <p className="g17-fiscal-note">মূল Invoice, যাচাইকৃত Stock Cost ও immutable COGS Journal মিলিয়ে দেখুন।
    এটি read-only; বর্তমান Original COGS Source Digest পুনর্গণনা হবে। অরিজিনাল Invoice ও COGS Source Digest আলাদাভাবে পুনর্গণনা হয়; সম্পূর্ণ Inventory Asset balance যাচাই নয়।</p>
   <label>Invoice ID (UUID)
    <input aria-label="COGS reconciliation invoice ID" maxLength={36}
     value={invoiceId} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
     onChange={e=>{setInvoiceId(e.target.value.trim().toLowerCase());
      setReport(null);setError('');}}/>
   </label>
   <div className="g17-fiscal-actions">
    <button type="button" disabled={busy||!uuid.test(invoiceId)} onClick={()=>void check()}>
     {busy?'যাচাই হচ্ছে…':'Check COGS Journal & Audit'}
    </button>
   </div>
   {error&&<p role="alert">{error}</p>}
   {report&&<div aria-label="COGS journal reconciliation result">
    <p role="status">{descriptions[report.status]}</p>
    <p>মূল Source: {report.source.status==='SOURCE_VERIFIED'?'Verified':'Blocked'} ·
     Source Cost: {money(report.source.sourceCostMinor)}</p>
    <p>মূল Invoice Journal Audit: {report.originalInvoiceAudited?'Present':'Missing'} ·
     COGS Journal: {report.journal?'Recorded':'Not recorded'}</p>
    {report.journal&&<p>Recorded Cost: {money(report.journal.amountMinor)} ·
     Date: {report.journal.effectiveDay}</p>}
    {!!report.source.blockers.length&&<p>কারণ: {report.source.blockers.join(', ')}</p>}
    <p>COGS Source Digest: {report.cogsSourceDigestMatches?'মিলেছে':
     report.cogsSourceDigestRecomputed?'অমিল':'যাচাই অসম্পূর্ণ'}</p>
    <p>Original Invoice Source Digest: {report.originalInvoiceDigestMatches?'মিলেছে':
     report.originalInvoiceDigestRecomputed?'অমিল':'যাচাই অসম্পূর্ণ'}</p>
    <p className="g17-fiscal-note">Original COGS Digest আলাদাভাবে পুনর্গণনা করা হয়;
     Original Invoice Source replay আলাদাভাবে যাচাই করা হয়; Journal receipt digest ও Inventory Asset balance reconcile হয়নি ·
     Return/Correction অন্তর্ভুক্ত নয় · Journal Posting: OFF</p>
   </div>}
  </details>
 </section>;
}
