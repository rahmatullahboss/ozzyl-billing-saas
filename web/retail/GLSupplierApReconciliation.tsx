import React,{useEffect,useRef,useState} from 'react';
import {GLSupplierApReceiptChoices} from './GLSupplierApReceiptChoices.js';
import './gl-fiscal-calendar.css';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const statuses={
 RECEIPT_OR_PAYABLE_MISSING:'Receipt বা Supplier Payable পাওয়া যায়নি।',
 SOURCE_EVIDENCE_CONFLICT:'Supplier-এর original/adjustment source verification ব্যর্থ হয়েছে।',
 ORIGINAL_AP_JOURNAL_NOT_POSTED:'Original Purchase AP journal এখনো posted হয়নি।',
 ORIGINAL_GRN_JOURNAL_CONFLICT:'Original Purchase journal ও মূল source evidence মিলছে না।',
 LINKED_JOURNAL_CONFLICT:'একটি linked Cash/Return/Refund journal-এ অমিল পাওয়া গেছে।',
 COMPENSATING_JOURNALS_INCOMPLETE:'সব Cash/Return/Refund journal পোস্ট হয়নি।',
 RECORDED_NONCASH_NOT_BANK_VERIFIED:'Recorded bank/mobile payment আছে—GL-এ bank settlement verified নয়।',
 REFUND_CLAIM_STILL_OUTSTANDING:'Supplier refund পাওনা এখনো অবশিষ্ট আছে।',
 LINKED_RECORDED_CASH_JOURNALS_RECONCILED:'Source-linked recorded cash journal অঙ্ক মিলেছে; bank/financial statements certified নয়।'
} as const;
type Status=keyof typeof statuses;
type Report={
 mode:'SUPPLIER_AP_SOURCE_LINKED_RECONCILIATION_READONLY';
 receiptId:string;status:Status;reason:string;
 sourceConsistent:boolean;linkedJournalEvidenceMatches:boolean;
 originalMinor:string|null;recordedDueMinor:string|null;
 postedApRemainingMinor:string|null;operationalGlGapMinor:string|null;
 recordedNoncashMinor:string|null;refundClaimRemainingMinor:string|null;
 counts:{payments:string;returns:string;refunds:string;journals:string;
  missingCash:string;missingReturn:string;missingRefund:string};
 bankSettlementVerified:false;externalCashAttested:false;
 journalPostingEnabled:false;fullFinancialStatementsCertified:false;
 canPostJournal:false
};
const validAmount=(x:string|null)=>x===null||/^(0|[1-9][0-9]*)$/.test(x);
function validate(value:Report,receipt:string){
 if(value.mode!=='SUPPLIER_AP_SOURCE_LINKED_RECONCILIATION_READONLY'||
  value.receiptId!==receipt||!Object.hasOwn(statuses,value.status)||
  !/^[A-Z][A-Z0-9_]{2,90}$/.test(value.reason)||
  value.bankSettlementVerified!==false||value.externalCashAttested!==false||
  value.journalPostingEnabled!==false||value.fullFinancialStatementsCertified!==false||
  value.canPostJournal!==false||
  typeof value.sourceConsistent!=='boolean'||typeof value.linkedJournalEvidenceMatches!=='boolean'||
  !Object.values(value.counts??{}).every(x=>typeof x==='string'&&/^(0|[1-9][0-9]*)$/.test(x))||
  [value.originalMinor,value.recordedDueMinor,value.postedApRemainingMinor,
    value.operationalGlGapMinor,value.recordedNoncashMinor,
    value.refundClaimRemainingMinor].some(v=>!validAmount(v)))return false;
 if(value.linkedJournalEvidenceMatches&&
  (value.counts.missingCash!=='0'||value.counts.missingReturn!=='0'||
   value.counts.missingRefund!=='0'||value.operationalGlGapMinor===null))return false;
 return true;
}
const money=(v:string|null)=>v===null?'যাচাইকৃত নয়':
 '৳'+(BigInt(v)/100n).toLocaleString('bn-BD')+'.'+(BigInt(v)%100n).toString().padStart(2,'0');
export function GLSupplierApReconciliation({shopId}:{shopId:string}){
 const [receipt,setReceipt]=useState(''),[busy,setBusy]=useState(false);
 const [report,setReport]=useState<Report|null>(null),[error,setError]=useState('');
 const active=useRef<AbortController|null>(null);
 useEffect(()=>{
  setReceipt('');setReport(null);setError('');setBusy(false);
  return ()=>active.current?.abort();
 },[shopId]);
 async function check(){
  const id=receipt.trim().toLowerCase();
  setReport(null);setError('');
  if(busy)return;
  if(!uuid.test(id)){setError('সঠিক Receipt ID (UUID) প্রয়োজন।');return;}
  const ac=new AbortController();active.current?.abort();active.current=ac;
  setBusy(true);
  try{
   const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+
    '/accounting/supplier-ap-reconciliation/'+encodeURIComponent(id),{
    credentials:'same-origin',headers:{Accept:'application/json'},signal:ac.signal});
   if(!response.ok)throw Error(response.status===403?'Owner permission প্রয়োজন।':
    'Reconciliation পাওয়া যায়নি (HTTP '+response.status+')');
   const value=await response.json() as Report;
   if(!validate(value,id))throw Error('Reconciliation প্রমাণ অসম্পূর্ণ; আবার পরীক্ষা করুন।');
   if(!ac.signal.aborted)setReport(value);
  }catch(e){if(!ac.signal.aborted)setError((e as Error).message)}
  finally{if(!ac.signal.aborted)setBusy(false);}
 }
 return <section className="g17-fiscal-preview" aria-label="Supplier AP GL reconciliation">
  <details>
   <summary>Supplier AP ↔ GL Reconciliation (Read-only)</summary>
   <p className="g17-fiscal-note">Recent Supplier Receipt থেকে বাছাই করুন অথবা Receipt ID দিয়ে posted AP, recorded due,
    Cash/Return/Refund journal এবং bank-অযাচাইকৃত পার্থক্য দেখুন। কোনো posting হবে না।</p>
   <GLSupplierApReceiptChoices key={shopId} shopId={shopId}
    onSelect={id=>{active.current?.abort();setBusy(false);setReceipt(id);setReport(null);setError('')}}/>
   <form onSubmit={e=>{e.preventDefault();void check();}}>
    <label htmlFor="supplier-ap-gl-receipt">Purchase Receipt ID</label>
    <input id="supplier-ap-gl-receipt" aria-label="Supplier AP reconciliation receipt"
     value={receipt} maxLength={36} spellCheck={false} autoComplete="off"
     onChange={e=>{setReceipt(e.target.value);setReport(null);setError('');}}
     placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"/>
    <div className="g17-fiscal-actions">
     <button type="submit" disabled={busy}>{busy?'যাচাই হচ্ছে…':'Reconcile AP / GL'}</button>
    </div>
   </form>
   {error&&<p role="alert">{error}</p>}
   {report&&<div aria-label="supplier ap gl reconciliation result">
    <p role="status">{statuses[report.status]}</p>
    <p>Original AP: {money(report.originalMinor)} ·
     Recorded AP due: {money(report.recordedDueMinor)}</p>
    <p>Posted AP remaining: {money(report.postedApRemainingMinor)} ·
     Operational ↔ GL gap: {money(report.operationalGlGapMinor)}</p>
    <p>Recorded bank/mobile (not independently verified): {money(report.recordedNoncashMinor)} ·
     Supplier refund claim outstanding: {money(report.refundClaimRemainingMinor)}</p>
    <p>Linked journals checked: {report.counts.journals} ·
     Pending cash: {report.counts.missingCash} ·
     Pending returns: {report.counts.missingReturn} ·
     Pending refunds: {report.counts.missingRefund}</p>
    <p className="g17-fiscal-note">Source evidence: {report.sourceConsistent?'MATCH':'NOT VERIFIED'} ·
     Linked journal receipts: {report.linkedJournalEvidenceMatches?'MATCH':'INCOMPLETE / CONFLICT'} ·
     Bank settlement: NOT VERIFIED · Posting: OFF · Financial statements: NOT CERTIFIED।</p>
   </div>}
  </details>
 </section>;
}
