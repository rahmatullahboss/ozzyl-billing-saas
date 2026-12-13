import React,{useState} from 'react';
import './gl-fiscal-calendar.css';
import {GLGrnApJournalReadback} from './GLGrnApJournalReadback.js';
import {GLSupplierApReconciliation} from './GLSupplierApReconciliation.js';
import {GLSupplierApReadiness} from './GLSupplierApReadiness.js';
type Status='SOURCE_SCAN_INCOMPLETE'|'ACCOUNT_MAPPING_MISSING'|'ACCOUNT_MAPPING_STALE'|
 'BOOKED_JOURNAL_SCAN_OVERFLOW'|'NO_BOOKED_INVENTORY_ASSET'|
 'POSTED_JOURNAL_AUDIT_MISSING'|'COGS_POSTED_IN_OTHER_INVENTORY_ACCOUNTS'|
 'NUMERIC_DIFFERENCE'|'NUMERIC_PARITY_ONLY_UNCERTIFIED';
type PurchaseApStatus='CANDIDATE_NOT_INSTALLED'|'PURCHASE_SOURCE_SCAN_OVERFLOW'|
 'NO_RECORDED_PURCHASE_RECEIPTS'|'PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT'|
 'PURCHASE_RECEIPT_WITHOUT_RECORDED_AP'|
 'PURCHASE_SETTLEMENT_OR_RETURN_UNRECONCILED'|
 'INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED';
type PurchaseAp={
 mode:'PURCHASE_RECEIPT_AP_SOURCE_SCOPE_READONLY';status:PurchaseApStatus;
 receiptCount:string|null;linkedReceiptCount:string|null;
 matchedPayableCount:string|null;missingPayableCount:string|null;
 sourceConflictCount:string|null;settlementOrReturnCount:string|null;
 scanOverflow:boolean;purchaseInventoryJournalsCovered:false;
 supplierApJournalsCovered:false;inventoryAssetReconciled:false;
 canPostJournal:false
};
type SupplierSettlementStatus='NO_RECORDED_SUPPLIER_AP'|
 'RECORDED_AP_SOURCE_CONFLICT'|'RECORDED_AP_NO_ADJUSTMENT_GL_UNCERTIFIED'|
 'RECORDED_AP_ADJUSTMENTS_GL_UNCERTIFIED'|'SOURCE_SCAN_OVERFLOW';
type SupplierSettlement={
 mode:'SUPPLIER_AP_SETTLEMENT_SOURCE_READONLY';status:SupplierSettlementStatus;
 payableCount:string|null;validPayableCount:string|null;conflictPayableCount:string|null;
 paymentCount:string|null;returnCount:string|null;
 originalMinor:string|null;paidMinor:string|null;returnCreditMinor:string|null;
 apOffsetMinor:string|null;refundReceivableAllocationMinor:string|null;
 recordedDueMinor:string|null;scanOverflow:boolean;
 recordedEvidenceOnly:true;cashOrBankDisbursementVerified:false;
 supplierApJournalCovered:false;inventoryAssetJournalCovered:false;
 refundReceiptsReconciled:false;canPostJournal:false
};
type Result={mode:'INVENTORY_ASSET_NUMERIC_PARITY_READONLY';status:Status;
 through:string;scope:'SHOP_GLOBAL_TRACKED_COHORT';sourceScanState:string;
 completeDay:boolean;trackedProducts:string;unknownProducts:number|null;
 verifiedOnlySourceAssetMinor:string|null;
 mappedAccountId:string|null;accountValid:boolean;mappingRevision:string|null;
 postedInventoryJournalCount:string|null;postedAuditedCount:string|null;
 bookedInventoryAssetMinor:string|null;differenceMinor:string|null;
 allSourceProductsVerified:boolean;bookedAmountVsSourceEqual:boolean;
 inventoryAssetBalanceReconciled:false;sourceJournalsFullyCovered:false;
 returnsCovered:false;openingLedgerImported:false;financialStatementsCertified:false;
 canPostJournal:false;purchaseReceiptApSourceScope:PurchaseAp;
 supplierSettlementSourceReview:SupplierSettlement};
const copy:Record<Status,string>={
 SOURCE_SCAN_INCOMPLETE:'Stock valuation-এর সম্পূর্ণ Source Evidence পাওয়া যায়নি',
 ACCOUNT_MAPPING_MISSING:'Inventory Asset account এখনো Settings-এ Map করা হয়নি',
 ACCOUNT_MAPPING_STALE:'Inventory Asset account-এর Revision বা Type পরিবর্তিত হয়েছে',
 BOOKED_JOURNAL_SCAN_OVERFLOW:'Journal-এর নিরাপদ সীমা ছাড়িয়েছে; এই রিপোর্টে হিসাব দেখানো হয়নি',
 NO_BOOKED_INVENTORY_ASSET:'Inventory Asset account-এ কোনো Journal posting পাওয়া যায়নি',
 POSTED_JOURNAL_AUDIT_MISSING:'Inventory Asset Journal-এর Audit evidence অসম্পূর্ণ',
 COGS_POSTED_IN_OTHER_INVENTORY_ACCOUNTS:'COGS-এর কিছু Posting অন্য Inventory Asset account-এ রয়েছে',
 NUMERIC_DIFFERENCE:'Stock valuation ও Booked Inventory Asset-এর টাকার অঙ্কে পার্থক্য রয়েছে',
 NUMERIC_PARITY_ONLY_UNCERTIFIED:'Stock valuation ও Booked Asset-এর অঙ্ক সমান; পূর্ণ Accounting Reconciliation নয়'
};
const purchaseApCopy:Record<PurchaseApStatus,string>={
 CANDIDATE_NOT_INSTALLED:'Purchase Receipt–AP source review চালু হয়নি',
 PURCHASE_SOURCE_SCAN_OVERFLOW:'Purchase Receipt source scan নিরাপদ সীমা ছাড়িয়েছে',
 NO_RECORDED_PURCHASE_RECEIPTS:'এই cutoff পর্যন্ত Recorded Purchase Receipt পাওয়া যায়নি',
 PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT:'Purchase Receipt, valuation বা Payable source-এ অসংগতি',
 PURCHASE_RECEIPT_WITHOUT_RECORDED_AP:'Purchase Receipt-এর matching payable এই দিন পর্যন্ত পাওয়া যায়নি',
 PURCHASE_SETTLEMENT_OR_RETURN_UNRECONCILED:'Supplier payment/return আছে; আলাদা reconciliation প্রয়োজন',
 INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED:'Receipt, physical valuation ও payable internal source মিলেছে; GL posting যাচাই হয়নি'
};
function validPurchaseAp(v:PurchaseAp|undefined){
 if(v===undefined)return false;
 if(v.mode!=='PURCHASE_RECEIPT_AP_SOURCE_SCOPE_READONLY'||
  !Object.prototype.hasOwnProperty.call(purchaseApCopy,v.status)||
  v.purchaseInventoryJournalsCovered!==false||
  v.supplierApJournalsCovered!==false||
  v.inventoryAssetReconciled!==false||v.canPostJournal!==false||
  typeof v.scanOverflow!=='boolean')return false;
 const names=['receiptCount','linkedReceiptCount','matchedPayableCount',
  'missingPayableCount','sourceConflictCount','settlementOrReturnCount'] as const;
 const unavailable=['CANDIDATE_NOT_INSTALLED','PURCHASE_SOURCE_SCAN_OVERFLOW'].includes(v.status);
 if(unavailable!==names.every(k=>v[k]===null)||
  v.scanOverflow!==(v.status==='PURCHASE_SOURCE_SCAN_OVERFLOW'))return false;
 if(unavailable)return v.status==='PURCHASE_SOURCE_SCAN_OVERFLOW';
 if(names.some(k=>v[k]===null||!/^(0|[1-9][0-9]*)$/.test(v[k]!)||
  BigInt(v[k]!)>100n))return false;
 const [total,linked,ap,missing,conflict,paymentOrReturn]=names.map(k=>BigInt(v[k]!));
 if(linked>total||ap>total||missing>total||conflict>total||
  paymentOrReturn>total||ap+missing>total||
  ap+missing+conflict<total)return false;
 if(v.status==='NO_RECORDED_PURCHASE_RECEIPTS')
  return total===0n&&linked===0n&&ap===0n&&missing===0n&&
   conflict===0n&&paymentOrReturn===0n;
 if(v.status==='PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT')
  return conflict>0n;
 if(v.status==='PURCHASE_RECEIPT_WITHOUT_RECORDED_AP')
  return conflict===0n&&missing>0n;
 if(v.status==='PURCHASE_SETTLEMENT_OR_RETURN_UNRECONCILED')
  return conflict===0n&&missing===0n&&paymentOrReturn>0n;
 if(v.status==='INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED')
  return total>0n&&linked===total&&ap===total&&
   missing===0n&&conflict===0n&&paymentOrReturn===0n;
 return false;
}
const supplierSettlementCopy:Record<SupplierSettlementStatus,string>={
 NO_RECORDED_SUPPLIER_AP:'এই cutoff পর্যন্ত কোনো recorded Supplier Payable নেই',
 RECORDED_AP_SOURCE_CONFLICT:'Payment/Return source বা AP balance-এর অমিল রয়েছে',
 RECORDED_AP_NO_ADJUSTMENT_GL_UNCERTIFIED:'Recorded AP আছে; settlement বা GL adjustment নেই',
 RECORDED_AP_ADJUSTMENTS_GL_UNCERTIFIED:'Recorded payment/return allocation মিলেছে; GL posting যাচাইকৃত নয়',
 SOURCE_SCAN_OVERFLOW:'Supplier AP source scan সীমা ছাড়িয়েছে; অঙ্ক দেখানো হয়নি'
};
function validSupplierSettlement(v:SupplierSettlement|undefined){
 if(v===undefined)return false;
 if(v.mode!=='SUPPLIER_AP_SETTLEMENT_SOURCE_READONLY'||
  !Object.prototype.hasOwnProperty.call(supplierSettlementCopy,v.status)||
  v.recordedEvidenceOnly!==true||
  v.cashOrBankDisbursementVerified!==false||
  v.supplierApJournalCovered!==false||
  v.inventoryAssetJournalCovered!==false||
  v.refundReceiptsReconciled!==false||v.canPostJournal!==false||
  typeof v.scanOverflow!=='boolean')return false;
 const counts=[v.payableCount,v.validPayableCount,v.conflictPayableCount,
  v.paymentCount,v.returnCount];
 const amounts=[v.originalMinor,v.paidMinor,v.returnCreditMinor,
  v.apOffsetMinor,v.refundReceivableAllocationMinor,v.recordedDueMinor];
 const overflow=v.status==='SOURCE_SCAN_OVERFLOW';
 if(v.scanOverflow!==overflow)return false;
 if(overflow)return [...counts,...amounts].every(x=>x===null);
 if(!counts.every(x=>typeof x==='string'&&/^(0|[1-9][0-9]*)$/.test(x)&&
  BigInt(x)<=1000n))return false;
 const [total,valid,conflict,payments,returns]=counts.map(x=>BigInt(x!));
 if(total>100n||valid+conflict!==total||payments>1000n||returns>1000n)return false;
 if(v.status==='RECORDED_AP_SOURCE_CONFLICT')
  return conflict>0n&&amounts.every(x=>x===null);
 if(conflict!==0n||!amounts.every(x=>typeof x==='string'&&
  /^(0|[1-9][0-9]*)$/.test(x)&&BigInt(x)<=9223372036854775807n))return false;
 const [original,paid,credit,offset,receivable,due]=amounts.map(x=>BigInt(x!));
 if(credit!==offset+receivable||paid+offset>original||due!==original-paid-offset)return false;
 if(v.status==='NO_RECORDED_SUPPLIER_AP')
  return total===0n&&payments===0n&&returns===0n&&original===0n;
 if(v.status==='RECORDED_AP_NO_ADJUSTMENT_GL_UNCERTIFIED')
  return total>0n&&payments===0n&&returns===0n;
 if(v.status==='RECORDED_AP_ADJUSTMENTS_GL_UNCERTIFIED')
  return total>0n&&(payments>0n||returns>0n);
 return false;
}
const money=/^(0|-?[1-9][0-9]*)$/;
function asTaka(x:string|null){
 if(x===null||!money.test(x))return 'যাচাই হয়নি';
 const n=BigInt(x),a=n<0n?-n:n;
 return (n<0n?'-':'')+'৳'+(a/100n).toString()+
  '.'+(a%100n).toString().padStart(2,'0');
}
function verified(r:Result){
 return r.mode==='INVENTORY_ASSET_NUMERIC_PARITY_READONLY'&&
  Object.hasOwn(copy,r.status)&&r.scope==='SHOP_GLOBAL_TRACKED_COHORT'&&
  /^\d{4}-\d{2}-\d{2}$/.test(r.through)&&
  r.inventoryAssetBalanceReconciled===false&&r.sourceJournalsFullyCovered===false&&
  r.returnsCovered===false&&r.openingLedgerImported===false&&
  r.financialStatementsCertified===false&&r.canPostJournal===false&&
  r.bookedAmountVsSourceEqual===(r.status==='NUMERIC_PARITY_ONLY_UNCERTIFIED')&&
  typeof r.allSourceProductsVerified==='boolean'&&
  typeof r.accountValid==='boolean'&&
  [r.verifiedOnlySourceAssetMinor,r.bookedInventoryAssetMinor,r.differenceMinor]
   .every(v=>v===null||money.test(v))&&
  validPurchaseAp(r.purchaseReceiptApSourceScope)&&
  validSupplierSettlement(r.supplierSettlementSourceReview)&&
  (r.status!=='NUMERIC_PARITY_ONLY_UNCERTIFIED'||
    r.differenceMinor==='0'&&r.allSourceProductsVerified&&r.accountValid);
}
export function GLInventoryAssetParity({shopId}:{shopId:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),
  [data,setData]=useState<Result|null>(null);
 async function check(){
  if(busy)return;
  setBusy(true);setError('');setData(null);
  try{
   const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+
    '/accounting/inventory-asset-parity',{credentials:'same-origin'});
   if(!response.ok)throw Error(response.status===403?'Owner Permission নেই':
    'Inventory Asset যাচাই করা যায়নি (HTTP '+response.status+')');
   const value=await response.json() as Result;
   if(!verified(value))throw Error('Inventory Asset source proof অসম্পূর্ণ বা বদলে গেছে');
   setData(value);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="g17-fiscal-preview" aria-label="inventory asset numeric parity">
  <details><summary>Inventory Asset — Stock বনাম Booked GL (Read-only)</summary>
   <p className="g17-fiscal-note">আগের সম্পূর্ণ দিনের Shop-wide immutable Stock Valuation ও
    Configured Inventory Asset Journal-এর অঙ্ক তুলনা। এটি শুধু সংখ্যা মিলানোর সহায়ক রিপোর্ট,
    পরিপূর্ণ Accounting Verification বা Posting নয়।</p>
   <div className="g17-fiscal-actions">
    <button type="button" disabled={busy} onClick={()=>void check()}>
     {busy?'Source যাচাই হচ্ছে…':'Check Inventory Asset Numbers'}
    </button>
   </div>
   {error&&<p role="alert">{error}</p>}
   {data&&<div aria-label="inventory asset parity result">
    <p role="status">{copy[data.status]}</p>
    <p>Through (Dhaka): {data.through} · Tracked Products: {data.trackedProducts}</p>
    <p>Source Unknown Products: {data.unknownProducts??'যাচাই হয়নি'}</p>
    <p>Verified Stock Asset: {asTaka(data.verifiedOnlySourceAssetMinor)}</p>
    <p>Booked Inventory Asset: {asTaka(data.bookedInventoryAssetMinor)}</p>
    <p>Difference: {asTaka(data.differenceMinor)}</p>
    <p>Mapped Journal Count: {data.postedInventoryJournalCount??'যাচাই হয়নি'} ·
     Audit Count: {data.postedAuditedCount??'যাচাই হয়নি'}</p>
    {data.purchaseReceiptApSourceScope&&
     <section aria-label="purchase receipt supplier payable source review">
      <p><strong>Purchase Receipt → Supplier Payable:</strong>{' '}
       {purchaseApCopy[data.purchaseReceiptApSourceScope.status]}</p>
      {data.purchaseReceiptApSourceScope.receiptCount!==null&&
       <p>Receipts: {data.purchaseReceiptApSourceScope.receiptCount} ·
        Physical source-linked: {data.purchaseReceiptApSourceScope.linkedReceiptCount} ·
        Matching AP: {data.purchaseReceiptApSourceScope.matchedPayableCount} ·
        Missing AP: {data.purchaseReceiptApSourceScope.missingPayableCount} ·
        Source conflicts: {data.purchaseReceiptApSourceScope.sourceConflictCount} ·
        Payment/Return review: {data.purchaseReceiptApSourceScope.settlementOrReturnCount}</p>}
      <p className="g17-fiscal-note">Purchase Inventory Asset journals covered: NO ·
       Supplier AP journals covered: NO · Posting: OFF।
       GRN ও Payable-এর internal source মেলাকে financial journal posting,
       supplier settlement বা সম্পূর্ণ Inventory Asset reconciliation বলা যায় না।</p>
     </section>}
    {data.supplierSettlementSourceReview&&
     <section aria-label="supplier AP payment and return allocation source review">
      <p><strong>Supplier AP — Payment ও Return Allocation:</strong>{' '}
       {supplierSettlementCopy[data.supplierSettlementSourceReview.status]}</p>
      {data.supplierSettlementSourceReview.payableCount!==null&&
       <p>Payables: {data.supplierSettlementSourceReview.payableCount} ·
        Source-valid AP: {data.supplierSettlementSourceReview.validPayableCount} ·
        Conflicts: {data.supplierSettlementSourceReview.conflictPayableCount} ·
        Recorded payments: {data.supplierSettlementSourceReview.paymentCount} ·
        Recorded returns: {data.supplierSettlementSourceReview.returnCount}</p>}
      {data.supplierSettlementSourceReview.recordedDueMinor!==null&&
       <p>Original AP: {asTaka(data.supplierSettlementSourceReview.originalMinor)} ·
        Paid (recorded): {asTaka(data.supplierSettlementSourceReview.paidMinor)} ·
        Return credit: {asTaka(data.supplierSettlementSourceReview.returnCreditMinor)} ·
        AP offset: {asTaka(data.supplierSettlementSourceReview.apOffsetMinor)} ·
        Refund receivable allocation: {asTaka(data.supplierSettlementSourceReview.refundReceivableAllocationMinor)} ·
        Remaining recorded AP: {asTaka(data.supplierSettlementSourceReview.recordedDueMinor)}</p>}
      <p className="g17-fiscal-note">এগুলো শুধু internal recorded evidence।
       Refund receipt বা supplier bank disbursement যাচাই হয়নি।
       Supplier AP journal: NO · Inventory Asset journal: NO · Posting: OFF।</p>
     </section>}
    <p className="g17-fiscal-note">Inventory Asset balance certified: NO ·
     Opening GL imported: NO · All source journals covered: NO ·
     Return/Exchange reconciliation: NO · Journal Posting: OFF</p>
   </div>}
  </details>
  <GLGrnApJournalReadback shopId={shopId}/>
  <GLSupplierApReadiness key={'readiness-'+shopId} shopId={shopId}/>
  <GLSupplierApReconciliation key={shopId} shopId={shopId}/>
 </section>;
}
