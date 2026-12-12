import React,{useEffect,useRef,useState} from 'react';
type ScanStatus='SOURCE_SCAN_OVERFLOW'|'NO_RECORDED_AP_SOURCE'|
 'RECORDED_SOURCE_LINKS_MATCH'|'RECORDED_SOURCE_CONFLICT';
type Result={
 mode:'SUPPLIER_AP_SOURCE_INTEGRITY_READONLY';status:ScanStatus;
 scanLimit:10000;scanComplete:boolean;receiptCount:string|null;payableCount:string|null;
 missingPayableCount:string|null;amountMismatchCount:string|null;
 unlinkedPayableCount:string|null;
 financialPostingStatus:'NO_GO';canPostJournal:false;
 bankSettlementVerified:false;mappingApprovalVerified:false;journalAuditVerified:false
};
const validNum=(x:string|null)=>typeof x==='string'&&/^(0|[1-9][0-9]*)$/.test(x)&&BigInt(x)<=10000n;
function proof(v:Result):Result{
 if(v.mode!=='SUPPLIER_AP_SOURCE_INTEGRITY_READONLY'||v.scanLimit!==10000||
  v.financialPostingStatus!=='NO_GO'||v.canPostJournal!==false||
  v.bankSettlementVerified!==false||v.mappingApprovalVerified!==false||
  v.journalAuditVerified!==false||typeof v.scanComplete!=='boolean')
  throw Error('Supplier AP Source Integrity proof অসম্পূর্ণ।');
 const nums=[v.receiptCount,v.payableCount,v.missingPayableCount,
  v.amountMismatchCount,v.unlinkedPayableCount];
 if(v.status==='SOURCE_SCAN_OVERFLOW'){
  if(v.scanComplete||nums.some(n=>n!==null))throw Error('অসম্পূর্ণ scan-কে সম্পূর্ণ বলা যায় না।');
 }else{
  if(!v.scanComplete||nums.some(n=>!validNum(n)))
   throw Error('Source count verification ব্যর্থ।');
  const [r,p,missing,mismatch,unlinked]=nums.map(x=>BigInt(x!));
  if(missing>r||mismatch>r||unlinked>p||r-missing+unlinked!==p)
   throw Error('Receipt–Payable count mismatch।');
  const empty=r===0n&&p===0n;
  const match=!empty&&missing===0n&&mismatch===0n&&unlinked===0n;
  if(!(['NO_RECORDED_AP_SOURCE','RECORDED_SOURCE_LINKS_MATCH','RECORDED_SOURCE_CONFLICT'].includes(v.status))||
   (v.status==='NO_RECORDED_AP_SOURCE')!==empty||
   (v.status==='RECORDED_SOURCE_LINKS_MATCH')!==match||
   (v.status==='RECORDED_SOURCE_CONFLICT')!==( !empty&&!match))
   throw Error('Source status conflict।');
 }
 return v;
}
export function GLSupplierApSourceIntegrity({shopId}:{shopId:string}){
 const [data,setData]=useState<Result|null>(null),[error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const running=useRef<AbortController|null>(null);
 useEffect(()=>{running.current?.abort();setData(null);setError('');setBusy(false);
  return()=>running.current?.abort();},[shopId]);
 async function scan(){
  if(busy)return;
  running.current?.abort();
  const ac=new AbortController();running.current=ac;
  setData(null);setBusy(true);setError('');
  try{
   const r=await fetch('/api/shops/'+encodeURIComponent(shopId)+
    '/accounting/supplier-ap-source-integrity',{
     credentials:'same-origin',headers:{Accept:'application/json'},signal:ac.signal});
   if(!r.ok)throw Error(r.status===403?'Owner permission প্রয়োজন।':
    'Source Integrity পরীক্ষা সম্ভব হয়নি (HTTP '+r.status+')');
   const verified=proof(await r.json() as Result);
   if(!ac.signal.aborted)setData(verified);
  }catch(e){if(!ac.signal.aborted)setError((e as Error).message)}
  finally{if(!ac.signal.aborted)setBusy(false);}
 }
 return <div role="group" aria-label="Supplier AP source integrity">
  <p className="g17-fiscal-note">Receipt ও Payable-এর সম্পূর্ণ shop-local cohort (সর্বোচ্চ ১০,০০০টি) মিলিয়ে
   দেখুন। বেশি হলে incomplete scan দেখাবে; কোনো ব্যাংক বা Journal অনুমোদন দেয় না।</p>
  <button type="button" disabled={busy} onClick={()=>void scan()}>
   {busy?'Source scan চলছে…':'Check Receipt–Payable Integrity'}
  </button>
  {error&&<p role="alert">{error}</p>}
  {data&&<div role="status" aria-label="Supplier AP source integrity result">
   <p><strong>Source Integrity:</strong> {data.status==='SOURCE_SCAN_OVERFLOW'?
    'INCOMPLETE — ১০,০০০টির বেশি Record; পূর্ণ যাচাই নয়':
    data.status==='NO_RECORDED_AP_SOURCE'?'NO SOURCE — রেকর্ডকৃত receipt/payable নেই':
    data.status==='RECORDED_SOURCE_CONFLICT'?'SOURCE CONFLICT — ভুল বা অনুপস্থিত লিংক':
    'SOURCE LINK MATCH — Recorded only; financial reconciliation নয়'}</p>
   {data.scanComplete&&<p>Receipts {data.receiptCount} · Payables {data.payableCount} ·
    Missing payable {data.missingPayableCount} · Amount mismatches {data.amountMismatchCount} ·
    Unlinked payables {data.unlinkedPayableCount}</p>}
   <p><strong>Journal Posting: OFF · NO-GO.</strong> Bank settlement, account mapping approval
    ও independent journal audit এখানে যাচাইকৃত নয়।</p>
  </div>}
 </div>;
}
