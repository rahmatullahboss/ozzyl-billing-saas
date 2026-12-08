import React,{useState} from 'react';
import './gl-fiscal-calendar.css';
type Status='RECEIPT_NOT_FOUND'|'RECEIPT_AP_MISSING'|
 'RECORDED_AP_JOURNAL_NOT_POSTED'|'SOURCE_AMOUNT_MISMATCH'|
 'STORED_JOURNAL_AUDIT_CONFLICT'|
 'STORED_JOURNAL_AMOUNT_AUDIT_MATCH_DIGEST_UNCHECKED'|
 'STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED'|
 'POSTED_GRN_SOURCE_DIGEST_MATCHED'|'POSTED_GRN_SOURCE_DIGEST_MISMATCH'|
 'POSTED_GRN_SOURCE_EVIDENCE_UNVERIFIED'|
 'POSTED_GRN_SOURCE_AND_JOURNAL_RECEIPTS_MATCHED'|
 'POSTED_GRN_JOURNAL_RECEIPT_MISMATCH'|
 'POSTED_GRN_JOURNAL_RECEIPT_EVIDENCE_INVALID';
type Readback={
 mode:'ORIGINAL_GRN_AP_JOURNAL_READBACK_ONLY';receiptId:string;status:Status;
 receiptAmountMinor:string|null;payableAmountMinor:string|null;
 recordedPaymentCount:string;recordedReturnCount:string;
 journal:null|{journalId:string;day:string;debitMinor:string;creditMinor:string;
  sourceDigest:string;receiptDigest:string};
 bookedAmountAndStoredAuditMatch:boolean;
 currentSourceDigestRecomputed:boolean;
 currentSourceDigestMatches?:boolean;currentSourceEventCount?:string|null;
 sourceDigestReason?:string|null;journalReceiptIndependentlyRecomputed:boolean;
 journalReceiptMatches?:boolean;journalReceiptAuditMatches?:boolean;
 journalReceiptReason?:string|null;
 supplierBankDisbursementVerified:false;adjustmentsCovered:false;
 supplierApAccountBalanceCertified:false;fullSourceToJournalReconciliationCertified:false;
 canPostJournal:false;
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money=/^(0|[1-9][0-9]*)$/;
const copy:Record<Status,string>={
 RECEIPT_NOT_FOUND:'এই Receipt ID-তে কোনো Purchase Receipt নেই',
 RECEIPT_AP_MISSING:'Purchase Receipt আছে, কিন্তু matching Supplier Payable নেই',
 RECORDED_AP_JOURNAL_NOT_POSTED:'Purchase Receipt ও payable আছে, তবে GRN/AP Journal posted হয়নি',
 SOURCE_AMOUNT_MISMATCH:'Receipt ও payable-এর অঙ্ক মিলছে না',
 STORED_JOURNAL_AUDIT_CONFLICT:'Stored Journal, audit বা recorded amount-এর অমিল আছে',
 STORED_JOURNAL_AMOUNT_AUDIT_MATCH_DIGEST_UNCHECKED:'Stored Journal ও audit amount মিলেছে; বর্তমান Source Digest পুনরায় যাচাই হয়নি',
 STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED:'Stored Journal মিলেছে, কিন্তু পরবর্তী payment/return-এর compensating journal যাচাই হয়নি',
 POSTED_GRN_SOURCE_DIGEST_MATCHED:'মূল GRN ও physical COGS source-এর digest posted journal-এর সঙ্গে মেলেছে; পূর্ণ AP reconciliation নয়',
 POSTED_GRN_SOURCE_DIGEST_MISMATCH:'বর্তমান GRN source digest ও posted journal source digest মেলেনি',
 POSTED_GRN_SOURCE_EVIDENCE_UNVERIFIED:'মূল GRN বা physical COGS source evidence পুনঃযাচাইয়ে অসম্পূর্ণ',
 POSTED_GRN_SOURCE_AND_JOURNAL_RECEIPTS_MATCHED:'Original GRN source SHA ও Journal receipt SHA, audit ও booked amount মিলে গেছে; পূর্ণ AP settlement নয়',
 POSTED_GRN_JOURNAL_RECEIPT_MISMATCH:'Journal receipt SHA256 বা audit booked record-এর সঙ্গে মেলেনি',
 POSTED_GRN_JOURNAL_RECEIPT_EVIDENCE_INVALID:'Journal receipt line snapshot বা audit পুনঃযাচাইয়ে অসম্পূর্ণ'
};
function taka(value:string|null){
 if(value===null||!money.test(value))return 'পাওয়া যায়নি';
 const n=BigInt(value);return '৳'+(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');
}
function valid(v:Readback,expected:string){
 if(!v||v.mode!=='ORIGINAL_GRN_AP_JOURNAL_READBACK_ONLY'||
   v.receiptId.toLowerCase()!==expected.toLowerCase()||
   !Object.hasOwn(copy,v.status)||v.canPostJournal!==false||
   typeof v.currentSourceDigestRecomputed!=='boolean'||
   typeof v.journalReceiptIndependentlyRecomputed!=='boolean'||
   v.supplierBankDisbursementVerified!==false||
   v.adjustmentsCovered!==false||
   v.supplierApAccountBalanceCertified!==false||
   v.fullSourceToJournalReconciliationCertified!==false||
   typeof v.bookedAmountAndStoredAuditMatch!=='boolean')return false;
 if(![v.receiptAmountMinor,v.payableAmountMinor].every(x=>x===null||money.test(x)))return false;
 if(!money.test(v.recordedPaymentCount)||!money.test(v.recordedReturnCount))return false;
 if(v.status==='STORED_JOURNAL_AMOUNT_AUDIT_MATCH_DIGEST_UNCHECKED'&&
   (!v.bookedAmountAndStoredAuditMatch||v.journal===null||
    v.recordedPaymentCount!=='0'||v.recordedReturnCount!=='0'))return false;
 if(v.currentSourceDigestMatches!==undefined&&typeof v.currentSourceDigestMatches!=='boolean')return false;
 if(v.currentSourceEventCount!==undefined&&v.currentSourceEventCount!==null&&
   !/^(0|[1-9][0-9]*)$/.test(v.currentSourceEventCount))return false;
 if(v.sourceDigestReason!==undefined&&v.sourceDigestReason!==null&&
  !/^[A-Z][A-Z0-9_]{2,90}$/.test(v.sourceDigestReason))return false;
 if(v.status==='POSTED_GRN_SOURCE_DIGEST_MATCHED'&&
   (!v.currentSourceDigestRecomputed||v.currentSourceDigestMatches!==true||
    !v.bookedAmountAndStoredAuditMatch||!v.journal||
    v.recordedPaymentCount!=='0'||v.recordedReturnCount!=='0'))return false;
 if(v.status==='POSTED_GRN_SOURCE_DIGEST_MISMATCH'&&
   (!v.currentSourceDigestRecomputed||v.currentSourceDigestMatches!==false||
    !v.bookedAmountAndStoredAuditMatch))return false;
 if(v.status==='POSTED_GRN_SOURCE_EVIDENCE_UNVERIFIED'&&
   (v.currentSourceDigestRecomputed||v.currentSourceDigestMatches!==false||
    !v.bookedAmountAndStoredAuditMatch))return false;
 if(v.journalReceiptMatches!==undefined&&typeof v.journalReceiptMatches!=='boolean')return false;
 if(v.journalReceiptAuditMatches!==undefined&&typeof v.journalReceiptAuditMatches!=='boolean')return false;
 if(v.journalReceiptReason!==undefined&&v.journalReceiptReason!==null&&
  !/^[A-Z][A-Z0-9_]{2,90}$/.test(v.journalReceiptReason))return false;
 if(v.status==='POSTED_GRN_SOURCE_AND_JOURNAL_RECEIPTS_MATCHED'&&
   (!v.journalReceiptIndependentlyRecomputed||v.journalReceiptMatches!==true||
    v.journalReceiptAuditMatches!==true||!v.currentSourceDigestMatches||
    !v.bookedAmountAndStoredAuditMatch||v.recordedPaymentCount!=='0'||
    v.recordedReturnCount!=='0'||!v.journal))return false;
 if(v.status==='POSTED_GRN_JOURNAL_RECEIPT_MISMATCH'&&
   (!v.journalReceiptIndependentlyRecomputed||v.journalReceiptMatches!==false||
    !v.currentSourceDigestMatches))return false;
 if(v.status==='POSTED_GRN_JOURNAL_RECEIPT_EVIDENCE_INVALID'&&
   (v.journalReceiptIndependentlyRecomputed||v.journalReceiptMatches!==false||
    !v.currentSourceDigestMatches))return false;
 if(v.journal){
  if(!uuid.test(v.journal.journalId)||
    !/^\d{4}-\d{2}-\d{2}$/.test(v.journal.day)||
    !money.test(v.journal.debitMinor)||!money.test(v.journal.creditMinor)||
    !/^[0-9a-f]{64}$/.test(v.journal.sourceDigest)||
    !/^[0-9a-f]{64}$/.test(v.journal.receiptDigest))return false;
 }
 return true;
}
export function GLGrnApJournalReadback({shopId}:{shopId:string}){
 const [receipt,setReceipt]=useState(''),[busy,setBusy]=useState(false),
  [error,setError]=useState(''),[data,setData]=useState<Readback|null>(null);
 async function check(){
  const clean=receipt.trim().toLowerCase();
  setError('');setData(null);
  if(busy)return;
  if(!uuid.test(clean)){setError('সঠিক Purchase Receipt ID (UUID) লিখুন');return;}
  setBusy(true);
  try{
   const r=await fetch('/api/shops/'+encodeURIComponent(shopId)+
    '/accounting/grn-ap-journal/'+encodeURIComponent(clean),{
    credentials:'same-origin',headers:{'Accept':'application/json'}});
   if(!r.ok)throw Error(r.status===403?'Owner permission নেই':
    'Journal readback করা যায়নি (HTTP '+r.status+')');
   const value=await r.json() as Readback;
   if(!valid(value,clean))throw Error('GRN/AP journal evidence অসম্পূর্ণ বা পরিবর্তিত');
   setData(value);
  }catch(e){setError((e as Error).message)}
  finally{setBusy(false)}
 }
 return <section className="g17-fiscal-preview gl05az-readback" aria-label="owner grn ap journal readback">
  <details>
   <summary>Purchase Receipt → AP Journal Audit (Read-only)</summary>
   <p className="g17-fiscal-note">একটি Receipt ID দিয়ে stored Supplier AP Journal ও immutable audit মিলিয়ে দেখুন।
    হিসাবের অঙ্ক মিললেও মূল cost source-এর digest, Supplier bank transfer বা পূর্ণ ledger certified নয়।</p>
   <form onSubmit={e=>{e.preventDefault();void check()}}>
    <label htmlFor="gl05az-receipt-id">Purchase Receipt ID</label>
    <input id="gl05az-receipt-id" aria-label="GRN AP receipt ID"
     value={receipt} maxLength={36} spellCheck={false} autoComplete="off"
     placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
     onChange={e=>{setReceipt(e.target.value);setData(null);setError('')}}/>
    <div className="g17-fiscal-actions">
     <button type="submit" disabled={busy}>
      {busy?'Audit দেখা হচ্ছে…':'Check GRN/AP Journal'}</button>
    </div>
   </form>
   {error&&<p role="alert">{error}</p>}
   {data&&<div aria-label="grn ap journal readback result">
    <p role="status">{copy[data.status]}</p>
    <p>Receipt total: {taka(data.receiptAmountMinor)} ·
     Recorded Supplier AP: {taka(data.payableAmountMinor)}</p>
    <p>Recorded supplier payments: {data.recordedPaymentCount} ·
     Supplier returns: {data.recordedReturnCount}</p>
    {data.journal&&<p>Stored Journal: {data.journal.journalId} ·
     Effective day: {data.journal.day} · Debit: {taka(data.journal.debitMinor)} ·
     Credit: {taka(data.journal.creditMinor)}</p>}
    <p className="g17-fiscal-note">Stored journal/audit amount match:
     {data.bookedAmountAndStoredAuditMatch?' YES (source digest unchecked)':' NO'} ·
     Current Source Digest Recomputed: {data.currentSourceDigestRecomputed?'YES':'NO'} ·
     Source Digest Match: {data.currentSourceDigestMatches===true?'YES':'NO'} ·
     Journal Receipt Recomputed: {data.journalReceiptIndependentlyRecomputed?'YES':'NO'} ·
     Journal Receipt Match: {data.journalReceiptMatches===true?'YES':'NO'} ·
     Bank Payout Verification: NO ·
     Adjustments Covered: NO · Posting: OFF।</p>
    {data.sourceDigestReason&&<p>Source check: {data.sourceDigestReason}</p>}
    {data.journalReceiptReason&&<p>Journal receipt check: {data.journalReceiptReason}</p>}
   </div>}
  </details>
 </section>
}
