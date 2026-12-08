import React,{useEffect,useState} from 'react';
import{ownerSubscriptionLifecycle,type OwnerSubscriptionLifecycle}
 from'../src/owner-subscription-lifecycle-schema.js';
import{useLanguage}from'./i18n.js';
import './subscription-lifecycle-card.css';
const labels={
 TRIAL_ACTIVE:['ট্রায়াল চালু','Trial active'],
 TRIAL_EXPIRED:['ট্রায়াল শেষ','Trial expired'],
 MANAGED_ACTIVE:['সাবস্ক্রিপশন চালু','Subscription active'],
 MANAGED_EXPIRED:['সাবস্ক্রিপশন মেয়াদোত্তীর্ণ','Subscription expired'],
 ONGOING:['চলমান মেয়াদবিহীন সাবস্ক্রিপশন','Ongoing subscription'],
 DISABLED:['সাবস্ক্রিপশন নিষ্ক্রিয়','Subscription disabled']
}as const;
export function SubscriptionLifecycleCard({shopId}:{shopId:string}){
 const{language,number}=useLanguage(),bn=language==='bn';
 const [data,setData]=useState<OwnerSubscriptionLifecycle|null>(null);
 const[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let active=true;const controller=new AbortController();
  setBusy(true);setData(null);setError('');
  void fetch('/api/shops/'+encodeURIComponent(shopId)+'/subscription-lifecycle',{
   credentials:'same-origin',cache:'no-store',redirect:'error',
   signal:controller.signal,headers:{Accept:'application/json','x-ozzyl-client':'1'}
  }).then(async r=>{
   if(!r.ok)throw Error('SUBSCRIPTION_LIFECYCLE_UNAVAILABLE');
   return ownerSubscriptionLifecycle.parse(await r.json());
  }).then(result=>{if(active)setData(result);})
   .catch(()=>{if(active)setError(bn?
    'বর্তমান সাবস্ক্রিপশন যাচাই করা যায়নি। Reload করে দেখুন।':
    'Subscription status could not be verified. Reload to retry.');})
   .finally(()=>{if(active)setBusy(false);});
  return()=>{active=false;controller.abort();};
 },[shopId,refresh]);
 const format=(date:string)=>new Date(date).toLocaleString(bn?'bn-BD':'en-BD',{
  timeZone:'Asia/Dhaka',year:'numeric',month:'short',day:'numeric'
 });
 return <section className="com01-lifecycle" aria-label={bn?'বর্তমান সাবস্ক্রিপশন অবস্থা':'Current subscription lifecycle'}>
  <div className="com01-lifecycle-head">
   <h3>{bn?'সাবস্ক্রিপশনের বর্তমান অবস্থা':'Current subscription status'}</h3>
   <button type="button" className="secondary" disabled={busy}
     onClick={()=>setRefresh(n=>n+1)}>{bn?'রিফ্রেশ':'Refresh'}</button>
  </div>
  {busy&&<p role="status">{bn?'যাচাই হচ্ছে…':'Verifying…'}</p>}
  {error&&<p role="alert">{error}</p>}
  {data&&<>
   <p><strong>{labels[data.status][bn?0:1]}</strong></p>
   {data.subscriptionMode!=='ONGOING'&&<p>
    {bn?'বর্তমান মেয়াদ':'Current expiry'}: <strong>{format(data.activeUntil)}</strong>
    {' · '}{bn?'অবশিষ্ট':'Remaining'} {number(data.remainingDays)} {bn?'দিন':'days'}
   </p>}
   {data.subscriptionKind==='TRIAL'&&<p>
    {bn?'নিবন্ধনের সময় দেওয়া ট্রায়াল':'Trial days originally granted'}: {number(data.trialDaysGranted)}
   </p>}
   {data.latestApprovedActivation&&<p>
    {bn?'সর্বশেষ রেকর্ডভুক্ত Owner-approved মেয়াদ':'Latest recorded owner-approved activation'}:
    {' '}{format(data.latestApprovedActivation.approvedUntil)}
   </p>}
   <p className="com01-lifecycle-caution">
    {bn?
     'প্যাকেজ নির্বাচনের আবেদন আর অর্থপ্রদান বা রিনিউয়াল এক নয়। আবেদন জমা দিলে মেয়াদ বাড়বে না। Automatic renewal ও PSP payment verification এখানে চালু নয়।':
     'Plan choice is an unpaid request, not a payment or renewal. No expiry is extended by requesting a plan. Automatic renewal and PSP verification are not enabled here.'}
   </p>
  </>}
 </section>;
}
