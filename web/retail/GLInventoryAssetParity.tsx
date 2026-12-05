import React,{useState} from 'react';
import './gl-fiscal-calendar.css';
type Status='SOURCE_SCAN_INCOMPLETE'|'ACCOUNT_MAPPING_MISSING'|'ACCOUNT_MAPPING_STALE'|
 'BOOKED_JOURNAL_SCAN_OVERFLOW'|'NO_BOOKED_INVENTORY_ASSET'|
 'POSTED_JOURNAL_AUDIT_MISSING'|'COGS_POSTED_IN_OTHER_INVENTORY_ACCOUNTS'|
 'NUMERIC_DIFFERENCE'|'NUMERIC_PARITY_ONLY_UNCERTIFIED';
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
 canPostJournal:false};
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
    <p className="g17-fiscal-note">Inventory Asset balance certified: NO ·
     Opening GL imported: NO · All source journals covered: NO ·
     Return/Exchange reconciliation: NO · Journal Posting: OFF</p>
   </div>}
  </details>
 </section>;
}
