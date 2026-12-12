import React,{useEffect,useRef,useState} from 'react';

type Status='PAYMENT_SCAN_OVERFLOW'|'NO_RECORDED_SUPPLIER_PAYMENTS'|
 'RECORDED_PAYMENT_SOURCE_CONFLICT'|'RECORDED_METHODS_NOT_DISBURSEMENT_VERIFIED';
type Evidence={
 mode:'SUPPLIER_AP_PAYMENT_METHOD_EVIDENCE_READONLY';status:Status;
 scanLimit:10000;scanComplete:boolean;
 paymentCount:string|null;cashCount:string|null;bankCount:string|null;
 mobileCount:string|null;invalidSourceCount:string|null;
 cashMinor:string|null;bankMinor:string|null;mobileMinor:string|null;
 canPostJournal:false;bankDisbursementVerified:false;
 cashHandoverVerified:false;mobileDisbursementVerified:false;
 supplierSettlementCertified:false;approvedMappingVerified:false;
};
const isNumber=(x:unknown,max=10000n):x is string=>typeof x==='string'&&
 /^(0|[1-9][0-9]*)$/.test(x)&&BigInt(x)<=max;
const maxTotal=9007199254740991n*10000n;
function proof(v:Evidence):Evidence{
 if(v.mode!=='SUPPLIER_AP_PAYMENT_METHOD_EVIDENCE_READONLY'||
  v.scanLimit!==10000||v.canPostJournal!==false||
  v.bankDisbursementVerified!==false||v.cashHandoverVerified!==false||
  v.mobileDisbursementVerified!==false||v.supplierSettlementCertified!==false||
  v.approvedMappingVerified!==false)throw Error('Payment evidence proof অসম্পূর্ণ।');
 const fields=[v.paymentCount,v.cashCount,v.bankCount,v.mobileCount,v.invalidSourceCount];
 const amounts=[v.cashMinor,v.bankMinor,v.mobileMinor];
 if(v.status==='PAYMENT_SCAN_OVERFLOW'){
  if(v.scanComplete!==false||[...fields,...amounts].some(x=>x!==null))
   throw Error('Incomplete payment scan-এ টাকার অঙ্ক দেখানো যাবে না।');
  return v;
 }
 if(v.scanComplete!==true||fields.some(x=>!isNumber(x)))throw Error('Payment source counts invalid।');
 const [n,cash,bank,mobile,bad]=fields.map(x=>BigInt(x!));
 if(cash+bank+mobile!==n||bad>n)throw Error('Payment source count mismatch।');
 if(v.status==='NO_RECORDED_SUPPLIER_PAYMENTS'&&n===0n){
  if(amounts.some(x=>x!=='0'))throw Error('Missing payment অঙ্ক ভুল।');
  return v;
 }
 if(v.status==='RECORDED_PAYMENT_SOURCE_CONFLICT'&&bad>0n){
  if(amounts.some(x=>x!==null))throw Error('Source conflict হলে অঙ্ক দেখানো যাবে না।');
  return v;
 }
 if(v.status==='RECORDED_METHODS_NOT_DISBURSEMENT_VERIFIED'&&n>0n&&bad===0n&&
  amounts.every(x=>isNumber(x,maxTotal))){
  const [a,b,c]=amounts.map(x=>BigInt(x!));
  if((cash===0n&&a!==0n)||(bank===0n&&b!==0n)||(mobile===0n&&c!==0n)||
    (cash>0n&&a<cash)||(bank>0n&&b<bank)||(mobile>0n&&c<mobile))
   throw Error('Payment totals invalid।');
  return v;
 }
 throw Error('Payment evidence status inconsistent।');
}
function taka(x:string|null){
 if(x===null)return 'Unverified';
 const n=BigInt(x);return '৳'+(n/100n).toString()+'.'+
  (n%100n).toString().padStart(2,'0');
}
export function GLSupplierApPaymentEvidence({shopId}:{shopId:string}){
 const [busy,setBusy]=useState(false),[data,setData]=useState<Evidence|null>(null),
  [error,setError]=useState('');
 const control=useRef<AbortController|null>(null);
 useEffect(()=>{control.current?.abort();setData(null);setError('');setBusy(false);
  return()=>control.current?.abort();},[shopId]);
 async function load(){
  if(busy)return;control.current?.abort();const ac=new AbortController();
  control.current=ac;setBusy(true);setData(null);setError('');
  try{
   const r=await fetch('/api/shops/'+encodeURIComponent(shopId)+
    '/accounting/supplier-ap-payment-evidence',{credentials:'same-origin',
     headers:{Accept:'application/json'},signal:ac.signal});
   if(!r.ok)throw Error(r.status===403?'Owner permission প্রয়োজন।':
    'Supplier Payment audit পাওয়া যায়নি (HTTP '+r.status+')');
   const v=proof(await r.json() as Evidence);
   if(!ac.signal.aborted)setData(v);
  }catch(e){if(!ac.signal.aborted)setError((e as Error).message);}
  finally{if(!ac.signal.aborted)setBusy(false);}
 }
 return <div role="group" aria-label="Supplier AP payment evidence">
  <p className="g17-fiscal-note">Recorded Supplier Payment-এর Cash, Manual Bank ও Manual Mobile
   আলাদা করে দেখুন। এগুলো Bank/Cash হস্তান্তরের স্বাধীন প্রমাণ নয়।</p>
  <button type="button" disabled={busy} onClick={()=>void load()}>
   {busy?'Payment source যাচাই চলছে…':'Review Recorded Payment Evidence'}
  </button>
  {error&&<p role="alert">{error}</p>}
  {data&&<div role="status" aria-label="Supplier AP payment evidence result">
   <p><strong>Payment Evidence:</strong> {data.status==='PAYMENT_SCAN_OVERFLOW'?
    'INCOMPLETE — ১০,০০০টির বেশি Payment':
    data.status==='NO_RECORDED_SUPPLIER_PAYMENTS'?
    'NO RECORDED PAYMENT':
    data.status==='RECORDED_PAYMENT_SOURCE_CONFLICT'?
    'SOURCE CONFLICT — ভুল রেকর্ড, অঙ্ক গোপন':
    'RECORDED ONLY — External disbursement NOT VERIFIED'}</p>
   {data.scanComplete&&<>
    <p>Total payments {data.paymentCount} · Invalid source {data.invalidSourceCount}</p>
    <p>Cash {data.cashCount} ({taka(data.cashMinor)}) ·
     Bank {data.bankCount} ({taka(data.bankMinor)}) ·
     Mobile {data.mobileCount} ({taka(data.mobileMinor)})</p>
   </>}
   <p><strong>Financial Posting: OFF · NO-GO.</strong> Account mapping approval,
    bank/mobile payout, cash handover ও GL audit এখানে যাচাইকৃত নয়।</p>
  </div>}
 </div>;
}
