/** Owner-only REST09 preparation / food-waste surface.
 * Explicit KOT, location, quantity and confirmation. Server+DB default OFF.
 * This component NEVER grants posting authority or changes checkout safety.
 */
import React,{useEffect,useRef,useState} from 'react';
import type {KitchenDispatch} from './kitchen-kot-canvas.js';

type Portion={ticketItemId:string;portions:number};
type Receipt={batchId:string;exactReplay:boolean;verifiedStockPosted:boolean;
 glPosted:boolean;verifiedCostMinor:string;journalReceiptDigest:string;
 checkoutUnlocked:false;};
type Capability={postingAvailable:boolean};
type Progress={ticketId:string;kotIngredientEvidenceSha256:string;
 portions:Array<{ticketItemId:string;menuName:string;originalPortions:number;
 preparedPortions:number;remainingPortions:number}>;
 fullyPrepared:boolean;glSourceReconciled:true;previewOnly:true;};
const BASE='/api/shops/';
async function request<T>(url:string,init:RequestInit={}):Promise<T>{
 const response=await fetch(url,{...init,credentials:'same-origin',cache:'no-store',
  redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1',...init.headers}});
 const body:unknown=await response.json().catch(()=>null);
 if(!response.ok){
  const coded=body as {code?:string;message?:string}|null;
  throw Error(coded?.code??'RESTAURANT_HTTP_'+response.status);
 }
 if(!body||typeof body!=='object')throw Error('UNTRUSTED_RESTAURANT_RECEIPT');
 return body as T;
}
const json=(value:unknown):RequestInit=>({
 method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)
});
const randomKey=()=>globalThis.crypto?.randomUUID?.().replaceAll('-','')??null;
export function RestaurantPreparedControls({shopId,dispatch,sourceLocationId,onUpdated}:{
 shopId:string;dispatch:KitchenDispatch;sourceLocationId:string;onUpdated?:()=>void
}){
 const recipes=dispatch.snapshot.ingredientEvidence?.plan.recipes??[];
 const complete=dispatch.snapshot.ingredientEvidence?.plan.complete===true
  &&dispatch.snapshot.ingredientEvidence.plan.missingItems.length===0;
 const [capability,setCapability]=useState<Capability|null>(null);
 const [progress,setProgress]=useState<Progress|null>(null);
 const [readyError,setReadyError]=useState('');
 const [portions,setPortions]=useState<Record<string,string>>({});
 const [busy,setBusy]=useState(false),[pending,setPending]=useState(false);
 const [result,setResult]=useState<Receipt|null>(null),[status,setStatus]=useState('');
 const [error,setError]=useState('');
 const pendingRequest=useRef<{requestKey:string;sourceLocationId:string;items:Portion[]}|null>(null);
 const pendingWaste=useRef<{requestKey:string;expectedVersion:number;reason:string}|null>(null);
 const url=BASE+encodeURIComponent(shopId)+'/restaurant';
 useEffect(()=>{
  let active=true;const controller=new AbortController();
  setCapability(null);setProgress(null);setReadyError('');setResult(null);setError('');setStatus('');
  setPending(false);pendingRequest.current=null;pendingWaste.current=null;
  setPortions({});
  void Promise.all([
   request<Capability>(url+'/prepared-capability',{signal:controller.signal}),
   request<Progress>(url+'/tickets/'+encodeURIComponent(dispatch.ticketId)+'/prepared-progress',{signal:controller.signal})
  ]).then(([cap,source])=>{
   if(!active)return;
   if(source.ticketId!==dispatch.ticketId||source.previewOnly!==true||
      source.glSourceReconciled!==true||
      source.kotIngredientEvidenceSha256!==dispatch.snapshot.ingredientEvidence?.sha256||
      !Array.isArray(source.portions)||source.portions.length!==recipes.length||
      source.portions.some(p=>{
       const r=recipes.find(v=>v.ticketItemId===p.ticketItemId);
       return !r||!Number.isSafeInteger(p.preparedPortions)||p.preparedPortions<0||
        !Number.isSafeInteger(p.remainingPortions)||p.remainingPortions<0||
        p.originalPortions!==r.portions||
        p.preparedPortions+p.remainingPortions!==p.originalPortions;
      }))throw Error('RESTAURANT_PREPARED_PROGRESS_UNVERIFIED');
   setProgress(source);
   setPortions(Object.fromEntries(source.portions.map(p=>[p.ticketItemId,
    String(p.remainingPortions)])));
   setCapability({postingAvailable:cap.postingAvailable===true});
  }).catch(()=>{if(active){setCapability({postingAvailable:false});
    setReadyError('Original KOT Portion/GL history যাচাই হয়নি। Refresh করুন।')}});
  return()=>{active=false;controller.abort()};
 },[url,dispatch.id,sourceLocationId]);
 const available=capability?.postingAvailable===true&&complete&&
  progress?.fullyPrepared===false&&dispatch.ticketStatus==='SENT_TO_KITCHEN'
  &&Boolean(sourceLocationId);
 const wasteAvailable=capability?.postingAvailable===true&&
  ['SENT_TO_KITCHEN','READY','SERVED','BILL_REQUESTED'].includes(dispatch.ticketStatus??'');
 const runPrepared=async()=>{
  if(!available||busy||result)return;
  let payload=pendingRequest.current;
  if(!payload){
   const remaining=progress!.portions.filter(p=>p.remainingPortions>0);
   const items=remaining.map(p=>({ticketItemId:p.ticketItemId,portions:Number(portions[p.ticketItemId])}));
   if(!items.length||items.some((x,i)=>!Number.isSafeInteger(x.portions)||
      x.portions<1||x.portions>remaining[i].remainingPortions)){
    setError('প্রতিটি খাবারের নতুন রান্না হওয়া Portion ১ থেকে বাকি পরিমাণের মধ্যে দিন।');return;
   }
   if(!window.confirm('এই পরিমাণ খাবার সত্যিই রান্না হয়েছে? Confirm করলে উপকরণ স্থায়ীভাবে Stock থেকে কমবে এবং GL-এ খরচ লেখা হবে। Undo করে কাঁচা উপকরণ ফেরত আসবে না।'))return;
   const key=randomKey();if(!key){setError('নিরাপদ Request ID তৈরি হয়নি।');return;}
   payload={requestKey:key,sourceLocationId,items};
   pendingRequest.current=payload;setPending(true);
  }
  setBusy(true);setError('');setStatus('');
  try{
   const receipt=await request<Receipt>(url+'/tickets/'+encodeURIComponent(dispatch.ticketId)+'/prepared',json(payload));
   if(!receipt.batchId||receipt.verifiedStockPosted!==true||receipt.glPosted!==true||
     receipt.checkoutUnlocked!==false||!receipt.journalReceiptDigest)
    throw Error('PREPARED_RECEIPT_UNVERIFIED');
   setResult(receipt);setPending(false);pendingRequest.current=null;
   setStatus('Stock ও Verified COGS/GL Post সম্পন্ন। Receipt: '+receipt.batchId.slice(0,12)+'…');
   onUpdated?.();
  }catch(e){
   setPending(true);
   setError('Posting-এর নিশ্চিত ফল জানা যায়নি ('+(e as Error).message+'). একই Request ID দিয়ে Retry করুন; নতুন Request তৈরি করবেন না।');
  }finally{setBusy(false)}
 };
 const runWaste=async()=>{
  if(!wasteAvailable||busy||pendingRequest.current)return;
  let draft=pendingWaste.current;
  if(!draft){
   const reason=window.prompt('রান্না করা খাবার কেন বাতিল/নষ্ট হয়েছে? (কমপক্ষে ৫ অক্ষর)')?.trim();
   if(!reason||reason.length<5||reason.length>300){setError('সঠিক Waste Reason প্রয়োজন।');return;}
   if(!window.confirm('এই KOT বাতিল করলে রান্না হওয়া উপকরণের খরচ Waste হিসেবে থাকবে। কাঁচামাল Stock-এ ফেরত যাবে না।'))return;
   const detail=await request<{ticket:{version:number;status:string}}>(
     url+'/tickets/'+encodeURIComponent(dispatch.ticketId));
   if(!['SENT_TO_KITCHEN','READY','SERVED','BILL_REQUESTED'].includes(detail.ticket.status))
    {setError('এই KOT আর Waste হিসেবে বাতিল করা যাবে না।');return;}
   const key=randomKey();if(!key){setError('Waste Request ID তৈরি হয়নি।');return;}
   draft={requestKey:key,expectedVersion:detail.ticket.version,reason};
   pendingWaste.current=draft;
  }
  setBusy(true);setError('');setStatus('');
  try{
   const receipt=await request<{ticketId:string;returnedRawIngredients:false;refundRecorded:false;
    wastedBatches:number;retainedFoodCostMinor:string}>(url+'/tickets/'+encodeURIComponent(dispatch.ticketId)+'/waste',json(draft));
   if(receipt.ticketId!==dispatch.ticketId||receipt.returnedRawIngredients!==false||
      receipt.refundRecorded!==false)throw Error('WASTE_RECEIPT_UNVERIFIED');
   pendingWaste.current=null;setStatus('Prepared Food Waste সংরক্ষিত। কাঁচামাল Stock ফেরত দেওয়া হয়নি।');
   onUpdated?.();
  }catch(e){
   setError('Waste-এর নিশ্চিত ফল জানা যায়নি ('+(e as Error).message+'). একই Request Retry করুন।');
  }finally{setBusy(false)}
 };
 return <section className="restaurant-readiness-results" aria-label="Actual Prepared Ingredient Posting">
  <strong>Actual Ingredient Stock / GL — Owner confirmation</strong>
  {capability===null&&<p role="status">Posting permission যাচাই হচ্ছে…</p>}
  {capability?.postingAvailable===false&&<p role="status">
   Protected Production Release অনুমোদিত না হওয়ায় Stock Posting বন্ধ। Preview ব্যবহার করা যাবে।
  </p>}
  {readyError&&<p role="alert">{readyError}</p>}
  {capability?.postingAvailable&&<>
   {!complete&&<p role="alert">KOT-এ Recipe অসম্পূর্ণ; Stock কাটার অনুমতি নেই।</p>}
   {!sourceLocationId&&<p role="alert">Source Location নির্বাচন করুন।</p>}
   {progress?.fullyPrepared&&<p role="status">এই KOT-এর সব Portion ইতিমধ্যে Verified Stock/GL-এ প্রস্তুত হয়েছে।</p>}
   {progress?.portions.map(p=><label key={p.ticketItemId}>
     {p.menuName} · KOT {p.originalPortions} · Prepared {p.preparedPortions} · Remaining {p.remainingPortions}
     <input aria-label={'Additional prepared portions '+p.menuName} type="number"
      min={p.remainingPortions>0?1:0} max={p.remainingPortions} step={1}
      value={portions[p.ticketItemId]??String(p.remainingPortions)}
      disabled={busy||pending||Boolean(result)||p.remainingPortions===0}
      onChange={e=>setPortions(prev=>({...prev,[p.ticketItemId]:e.target.value}))}/>
    </label>)}
   <div className="restaurant-ticket-actions">
    <button type="button" disabled={!available||busy||Boolean(result)}
     onClick={()=>void runPrepared()}>{busy?'যাচাই হচ্ছে…':pending?'Same Request Retry':'Confirm Actual Prepared & Post GL'}</button>
    {wasteAvailable&&<button type="button" className="btn-secondary" disabled={busy||Boolean(pendingRequest.current)}
     onClick={()=>void runWaste()}>{pendingWaste.current?'Retry Same Food Waste':'Cancel KOT / Cooked Food as Waste'}</button>}
   </div>
   <p>Prepared Food Waste অর্থ ফেরত নয়। Customer Refund/Void আলাদা protected workflow, যা বর্তমানে অবমুক্ত নয়।</p>
  </>}
  {status&&<p role="status">{status}</p>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
