import React,{useEffect,useRef,useState} from 'react';
import './gl-fiscal-calendar.css';
import {GLSupplierApSourceIntegrity} from './GLSupplierApSourceIntegrity.js';
import {GLSupplierApPaymentEvidence} from './GLSupplierApPaymentEvidence.js';
type Account={accountId:string;accountRevision:string};
type MappingReply={mode:'PAYMENT_MAPPING_CONFIG_ONLY';mapping:{
 revision:string;slots:Record<string,Account|null>}|null;
 staleSlots:string[];canPostJournal:false;settlementVerified:false;
 supplierAdjustmentMappingSupported?:boolean};
type ReceiptReply={mode:'SUPPLIER_AP_RECEIPT_CHOICES_READONLY';
 items:{receiptId:string;originalMinor:string;receivedAt:string}[];
 nextCursor:{beforeAt:string;beforeId:string}|null;
 bankSettlementVerified:false;journalPostingEnabled:false;canPostJournal:false};
type Evidence={mappingRevision:string|null;valid:string[];missing:string[];
 hasRecordedPurchase:boolean;moreReceipts:boolean;};
const requiredBase=['INVENTORY_ASSET','SUPPLIER_AP_PAYABLE','CASH_RECORDED_CLEARING'];
const adjustments=['SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const minor=/^(0|[1-9][0-9]*)$/;
function verify(map:MappingReply,receipts:ReceiptReply):Evidence{
 if(map.mode!=='PAYMENT_MAPPING_CONFIG_ONLY'||map.canPostJournal!==false||
   map.settlementVerified!==false||!Array.isArray(map.staleSlots)||
   map.mapping!==null&&(!/^[1-9][0-9]*$/.test(map.mapping.revision)||
     !map.mapping.slots||typeof map.mapping.slots!=='object')||
   receipts.mode!=='SUPPLIER_AP_RECEIPT_CHOICES_READONLY'||
   receipts.canPostJournal!==false||receipts.journalPostingEnabled!==false||
   receipts.bankSettlementVerified!==false||
   !Array.isArray(receipts.items)||receipts.items.length>20)
  throw Error('Readiness source proof অসম্পূর্ণ।');
 const ids=new Set<string>();
 for(const item of receipts.items){
  if(!uuid.test(item.receiptId)||ids.has(item.receiptId)||
    !minor.test(item.originalMinor)||!Number.isFinite(Date.parse(item.receivedAt)))
   throw Error('Receipt source proof অসম্পূর্ণ।');
  ids.add(item.receiptId);
 }
 if(receipts.nextCursor!==null&&(!receipts.nextCursor||
   receipts.items.length!==20||
   receipts.nextCursor.beforeId!==receipts.items[19]?.receiptId||
   receipts.nextCursor.beforeAt!==receipts.items[19]?.receivedAt))
  throw Error('Receipt pagination proof অসম্পূর্ণ।');
 const required=[...requiredBase,...(map.supplierAdjustmentMappingSupported===true?adjustments:[])];
 const valid=required.filter(key=>{
  const row=map.mapping?.slots[key];
  return row&&uuid.test(row.accountId)&&/^[1-9][0-9]*$/.test(row.accountRevision)&&
   !map.staleSlots.includes(key);
 });
 return {mappingRevision:map.mapping?.revision??null,
  valid,missing:required.filter(key=>!valid.includes(key)),
  hasRecordedPurchase:receipts.items.length>0,
  moreReceipts:receipts.nextCursor!==null};
}
export function GLSupplierApReadiness({shopId}:{shopId:string}){
 const [busy,setBusy]=useState(false);
 const [data,setData]=useState<Evidence|null>(null);
 const [error,setError]=useState('');
 const current=useRef<AbortController|null>(null);
 useEffect(()=>{setBusy(false);setData(null);setError('');
  return()=>current.current?.abort();},[shopId]);
 async function review(){
  if(busy)return;
  current.current?.abort();
  const ac=new AbortController();current.current=ac;
  setBusy(true);setData(null);setError('');
  try{
   const base='/api/shops/'+encodeURIComponent(shopId)+'/accounting/';
   const [mr,rr]=await Promise.all([
    fetch(base+'all-account-mapping',{credentials:'same-origin',signal:ac.signal,
      headers:{Accept:'application/json'}}),
    fetch(base+'supplier-ap-receipts',{credentials:'same-origin',signal:ac.signal,
      headers:{Accept:'application/json'}})
   ]);
   if(!mr.ok||!rr.ok)throw Error(mr.status===403||rr.status===403?
    'Owner permission প্রয়োজন।':'Readiness data পাওয়া যায়নি।');
   const evidence=verify(await mr.json() as MappingReply,await rr.json() as ReceiptReply);
   if(!ac.signal.aborted)setData(evidence);
  }catch(e){if(!ac.signal.aborted)setError((e as Error).message)}
  finally{if(!ac.signal.aborted)setBusy(false);}
 }
 return <section className="gl05bp-readiness g17-fiscal-preview" aria-label="Supplier AP admission readiness">
  <details>
   <summary>Supplier AP — Go-Live প্রমাণ ও বাকি কাজ (Read-only)</summary>
   <p className="g17-fiscal-note">এই যাচাই একটি current mapping snapshot এবং সর্বশেষ সর্বোচ্চ ২০টি
    recorded purchase source দেখে। এটি পূর্ণ receipt coverage বা আর্থিক অনুমোদন নয়।</p>
   <button type="button" disabled={busy} onClick={()=>void review()}>
    {busy?'যাচাই চলছে…':'Review Supplier AP Readiness'}
   </button>
   {error&&<p role="alert">{error}</p>}
   {data&&<div aria-label="Supplier AP evidence checklist">
    <p role="status"><strong>Financial Journal Posting: OFF · GO-LIVE: NO-GO</strong></p>
    <p><strong>Saved Account Mapping:</strong> {data.valid.length}/
     {data.valid.length+data.missing.length} current slot · Revision {data.mappingRevision??'নেই'}</p>
    {data.missing.length>0&&<p>Mapping বাকি/পুরোনো: {data.missing.join(', ')}।
     উপরের Payment Mapping settings-এ অ্যাকাউন্ট নির্বাচন ও Save করতে হবে।</p>}
    <p><strong>Recorded Purchase Source:</strong> {data.hasRecordedPurchase?
     'অন্তত একটি recorded receipt পাওয়া গেছে (পূর্ণ source coverage নয়)':
     'কোনো linked Supplier Purchase Receipt–Payable source পাওয়া যায়নি'}</p>
    {data.moreReceipts&&<p>আরও receipt আছে; নিচের Receipt Picker দিয়ে পরের পৃষ্ঠা দেখুন।</p>}
    <p><strong>Independent Mapping Approval:</strong> NOT VERIFIED —
     শুধু saved mapping অনুমোদনের সমান নয়।</p>
    <p><strong>Source-linked AP Journal and Audit:</strong> NOT CERTIFIED —
     নিচের Receipt Picker-এ প্রতিটি relevant receipt আলাদাভাবে reconcile করুন।</p>
    <p><strong>Bank / Mobile / Cash Payout:</strong> NOT VERIFIED —
     কেবল POS-এ recorded payment থাকলে external settlement নিশ্চিত হয় না।</p>
    <p><strong>Financial Posting Admission:</strong> OFF —
     স্বাধীন review ও প্রমাণ ছাড়া কোনো Journal তৈরি হবে না।</p>
   </div>}
   <GLSupplierApSourceIntegrity key={shopId} shopId={shopId}/>
   <GLSupplierApPaymentEvidence key={shopId} shopId={shopId}/>
  </details>
 </section>;
}
