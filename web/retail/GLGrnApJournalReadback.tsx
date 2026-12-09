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
 adjustmentSource?:AdjustmentEvidence;
 supplierReturnCost?:SupplierReturnCostEvidence;
 supplierBankDisbursementVerified:false;adjustmentsCovered:false;
 supplierApAccountBalanceCertified:false;fullSourceToJournalReconciliationCertified:false;
 canPostJournal:false;
};

type AdjustmentEvidence={
 mode:'GRN_AP_RECORDED_ADJUSTMENT_EVIDENCE_ONLY';
 status:'NO_RECEIPT_OR_PAYABLE'|'RECORDED_ADJUSTMENTS_NOT_GL_VERIFIED'|
  'NO_RECORDED_ADJUSTMENTS'|'ADJUSTMENT_SOURCE_CONFLICT'|'SOURCE_SCAN_OVERFLOW';
 reason:string;paymentCount:string;returnCount:string;refundReceiptCount:string;
 originalMinor:string|null;recordedPaymentMinor:string|null;returnCreditMinor:string|null;
 apOffsetMinor:string|null;refundReceivableMinor:string|null;
 recordedRefundReceiptMinor:string|null;recordedDueMinor:string|null;
 sourceConsistent:boolean;scanOverflow:boolean;recordedEvidenceOnly:true;
 bankOrCashDisbursementVerified:false;supplierRefundReceiptBankVerified:false;
 compensatingJournalVerified:false;supplierApAccountBalanceCertified:false;
 canPostJournal:false
};
const adjustmentText:Record<AdjustmentEvidence['status'],string>={
 NO_RECEIPT_OR_PAYABLE:'মূল Receipt অথবা matching Supplier Payable নেই',
 NO_RECORDED_ADJUSTMENTS:'কোনো supplier payment, return বা refund receipt record পাওয়া যায়নি',
 RECORDED_ADJUSTMENTS_NOT_GL_VERIFIED:'Recorded payment/return/refund source মিলেছে; ব্যাংক বা GL settlement যাচাই হয়নি',
 ADJUSTMENT_SOURCE_CONFLICT:'Recorded supplier adjustment, physical return বা allocation source-এ অমিল আছে',
 SOURCE_SCAN_OVERFLOW:'Source scan সীমা অতিক্রম করেছে; কোনো আংশিক হিসাব নিশ্চিত করা হয়নি'
};
function validAdjustment(a:AdjustmentEvidence|undefined,v:Readback){
 if(!a)return true; // Legacy preview mocks; live Owner API always sends this proof.
 if(a.mode!=='GRN_AP_RECORDED_ADJUSTMENT_EVIDENCE_ONLY'||
   !Object.hasOwn(adjustmentText,a.status)||
   !/^[A-Z][A-Z0-9_]{2,90}$/.test(a.reason)||
   typeof a.sourceConsistent!=='boolean'||typeof a.scanOverflow!=='boolean'||
   a.recordedEvidenceOnly!==true||a.bankOrCashDisbursementVerified!==false||
   a.supplierRefundReceiptBankVerified!==false||
   a.compensatingJournalVerified!==false||
   a.supplierApAccountBalanceCertified!==false||a.canPostJournal!==false)return false;
 const count=[a.paymentCount,a.returnCount,a.refundReceiptCount];
 if(count.some(n=>!money.test(n)||BigInt(n)>1000n)||a.paymentCount!==v.recordedPaymentCount||
  a.returnCount!==v.recordedReturnCount)return false;
 const nums=[a.originalMinor,a.recordedPaymentMinor,a.returnCreditMinor,a.apOffsetMinor,
  a.refundReceivableMinor,a.recordedRefundReceiptMinor,a.recordedDueMinor];
 if(nums.some(n=>n!==null&&!money.test(n)))return false;
 if(a.sourceConsistent){
  if(a.scanOverflow||nums.some(n=>n===null)||a.originalMinor!==v.payableAmountMinor)return false;
  const [original,paid,credit,offset,claim,refund,due]=nums.map(n=>BigInt(n!));
  if(paid+offset>original||credit!==offset+claim||refund>claim||
   due!==original-paid-offset)return false;
  if(a.status!==(count.every(n=>n==='0')?'NO_RECORDED_ADJUSTMENTS':
   'RECORDED_ADJUSTMENTS_NOT_GL_VERIFIED'))return false;
 }else if(nums.some(n=>n!==null)||
  !['NO_RECEIPT_OR_PAYABLE','ADJUSTMENT_SOURCE_CONFLICT','SOURCE_SCAN_OVERFLOW'].includes(a.status))return false;
 return true;
}


type SupplierReturnCostEvidence={
 mode:'SUPPLIER_RETURN_CARRYING_COST_SOURCE_READONLY';
 status:'NO_RECORDED_RETURNS'|'CARRYING_COST_VERIFIED_NOT_GL'|
  'CARRYING_COST_CREDIT_VARIANCE'|'SOURCE_UNVERIFIED'|'SOURCE_SCAN_OVERFLOW';
 reason:string;returnCount:string;verifiedReturnCount:string;
 returnCreditMinor:string|null;verifiedCarryingCostMinor:string|null;
 carryingCostMinusCreditMinor:string|null;sourceVerified:boolean;
 scanOverflow:boolean;supplierCreditIsNotInventoryCost:true;
 costVarianceIsNotProfit:true;bankOrCashDisbursementVerified:false;
 supplierReturnCompensatingJournalVerified:false;
 financialStatementsCertified:false;canPostJournal:false
};
const supplierReturnCostLabels:Record<SupplierReturnCostEvidence['status'],string>={
 NO_RECORDED_RETURNS:'এই Purchase Receipt-এর জন্য Supplier Return নেই',
 CARRYING_COST_VERIFIED_NOT_GL:'Return-এর carrying cost-এর original source যাচাই হয়েছে; GL posting হয়নি',
 CARRYING_COST_CREDIT_VARIANCE:'Supplier credit ও inventory carrying cost আলাদা; variance accounting review প্রয়োজন',
 SOURCE_UNVERIFIED:'Supplier Return-এর মূল carrying-cost evidence অসম্পূর্ণ—অঙ্ক নিশ্চিত করা যাবে না',
 SOURCE_SCAN_OVERFLOW:'Supplier Return cost-source scan সীমা ছাড়িয়েছে; আংশিক অঙ্ক দেখানো হবে না'
};
const signedMoney=/^(?:0|-?[1-9][0-9]*)$/;
function takaSigned(v:string|null){
 if(v===null||!signedMoney.test(v))return 'পাওয়া যায়নি';
 return (v.startsWith('-')?'-':'')+taka(v.startsWith('-')?v.slice(1):v);
}
function validSupplierReturnCost(s:SupplierReturnCostEvidence|undefined,base:Readback){
 if(!s)return true; // Existing historical preview mocks do not include GL05BD.
 if(s.mode!=='SUPPLIER_RETURN_CARRYING_COST_SOURCE_READONLY'||
  !Object.hasOwn(supplierReturnCostLabels,s.status)||
  !money.test(s.returnCount)||!money.test(s.verifiedReturnCount)||
  BigInt(s.returnCount)>101n||BigInt(s.verifiedReturnCount)>BigInt(s.returnCount)||
  !/^[A-Z][A-Z0-9_]{2,90}$/.test(s.reason)||
  typeof s.sourceVerified!=='boolean'||typeof s.scanOverflow!=='boolean'||
  s.supplierCreditIsNotInventoryCost!==true||s.costVarianceIsNotProfit!==true||
  s.bankOrCashDisbursementVerified!==false||
  s.supplierReturnCompensatingJournalVerified!==false||
  s.financialStatementsCertified!==false||s.canPostJournal!==false ||
  (s.returnCount!==base.recordedReturnCount&&
   !(s.scanOverflow&&s.returnCount==='101'&&BigInt(base.recordedReturnCount)>100n)))return false;
 const values=[s.returnCreditMinor,s.verifiedCarryingCostMinor];
 if(values.some(v=>v!==null&&!money.test(v))||
  (s.carryingCostMinusCreditMinor!==null&&!signedMoney.test(s.carryingCostMinusCreditMinor)))return false;
 if(s.sourceVerified){
  if(s.scanOverflow||values.some(v=>v===null)||s.carryingCostMinusCreditMinor===null||
   s.returnCount!==s.verifiedReturnCount)return false;
  if(BigInt(values[1]!)-BigInt(values[0]!)!==BigInt(s.carryingCostMinusCreditMinor!))return false;
  if(base.adjustmentSource?.sourceConsistent===true &&
   base.adjustmentSource.returnCreditMinor!==s.returnCreditMinor)return false;
  if(s.status!==(s.returnCount==='0'?'NO_RECORDED_RETURNS':
   s.carryingCostMinusCreditMinor==='0'?
    'CARRYING_COST_VERIFIED_NOT_GL':'CARRYING_COST_CREDIT_VARIANCE'))return false;
 }else if(values.some(v=>v!==null)||s.carryingCostMinusCreditMinor!==null||
  !['SOURCE_UNVERIFIED','SOURCE_SCAN_OVERFLOW'].includes(s.status))return false;
 return true;
}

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
 if(!validAdjustment(v.adjustmentSource,v)||!validSupplierReturnCost(v.supplierReturnCost,v))return false;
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
    {data.supplierReturnCost&&<div aria-label="supplier return carrying cost evidence">
      <p role="note">{supplierReturnCostLabels[data.supplierReturnCost.status]}</p>
      <p>Supplier Return events: {data.supplierReturnCost.returnCount} ·
       Source-verified returns: {data.supplierReturnCost.verifiedReturnCount}</p>
      {data.supplierReturnCost.sourceVerified&&<p>
       Supplier credit: {taka(data.supplierReturnCost.returnCreditMinor)} ·
       Inventory carrying cost: {taka(data.supplierReturnCost.verifiedCarryingCostMinor)} ·
       Carrying cost less supplier credit: {takaSigned(data.supplierReturnCost.carryingCostMinusCreditMinor)}</p>}
      {!data.supplierReturnCost.sourceVerified&&<p>Cost source reason: {data.supplierReturnCost.reason}</p>}
      <p>Supplier credit is not inventory cost ·
       Difference is not profit · Compensating GL journal verified: NO · Posting: OFF</p>
     </div>}
    {data.adjustmentSource&&<div aria-label="recorded supplier adjustment evidence">
      <p role="note">{adjustmentText[data.adjustmentSource.status]}</p>
      <p>Recorded supplier payments: {data.adjustmentSource.paymentCount} ·
       Supplier returns: {data.adjustmentSource.returnCount} ·
       Recorded supplier refund receipts: {data.adjustmentSource.refundReceiptCount}</p>
      {data.adjustmentSource.sourceConsistent&&<p>
       Recorded paid (not bank-verified): {taka(data.adjustmentSource.recordedPaymentMinor)} ·
       Return credit: {taka(data.adjustmentSource.returnCreditMinor)} ·
       AP offset: {taka(data.adjustmentSource.apOffsetMinor)} ·
       Refund receivable: {taka(data.adjustmentSource.refundReceivableMinor)} ·
       Refund receipt recorded only: {taka(data.adjustmentSource.recordedRefundReceiptMinor)} ·
       Recorded AP due: {taka(data.adjustmentSource.recordedDueMinor)}</p>}
      <p>Supplier bank/cash disbursement verified: NO ·
       Refund bank receipt verified: NO ·
       Compensating GL journal verified: NO · Posting: OFF</p>
      {!data.adjustmentSource.sourceConsistent&&<p>Adjustment source check: {data.adjustmentSource.reason}</p>}
     </div>}
   </div>}
  </details>
 </section>
}
