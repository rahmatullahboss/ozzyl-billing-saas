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
   <div className="com01-lifecycle-caution" data-testid="com01-package-evidence">
    <strong>{bn?'প্যাকেজ সুবিধার প্রমাণ':'Package feature evidence'}</strong>
    {data.packageEvidence.state==='LEGACY_UNCHANGED'&&<p>{bn?
     'বিদ্যমান সুবিধা অপরিবর্তিত। কোনো যাচাইকৃত নতুন Package entitlement প্রয়োগ করা হয়নি।':
     'Existing rights unchanged. No new package entitlement has been applied.'}</p>}
    {data.packageEvidence.state==='UNPAID_REQUEST_ONLY'&&<p>{bn?
     'শুধু অবৈতনিক Package আবেদন আছে; কোনো নতুন সুবিধা অনুমোদিত নয়।':
     'Only an unpaid plan request exists; no package features are granted.'}</p>}
    {data.packageEvidence.state==='BOUND_NOT_ACTIVATED'&&<p>{bn?
     'Receipt-এর সঙ্গে আবেদন মিলেছে, কিন্তু subscription activation হয়নি।':
     'The original receipt is linked, but no subscription activation exists.'}</p>}
    {data.packageEvidence.state==='UNLINKED_LATEST_ACTIVATION'&&<p>{bn?
     'সর্বশেষ subscription activation-এর সঙ্গে এই Package-এর যাচাইকৃত সংযোগ নেই। পুরোনো Package বর্তমান সুবিধা হিসেবে দেখানো হচ্ছে না।':
     'The newest subscription activation has no matching package source link. An older package is not treated as current.'}</p>}
    {data.packageEvidence.state==='REFUND_REVIEW_REQUIRED'&&<p>{bn?
     'রিফান্ড পাওয়া গেছে; স্বতন্ত্র Finance review প্রয়োজন। বর্তমান access স্বয়ংক্রিয়ভাবে বদলানো হয়নি।':
     'Refund detected; independent Finance review required. Access remains unchanged.'}</p>}
    {data.packageEvidence.state==='HISTORICAL_SOURCE_ONLY'&&<p>{bn?
     'পুরোনো activation record আছে; বর্তমান Package অনুমতির প্রমাণ নয়।':
     'A historical activation exists but does not prove current package access.'}</p>}
    {data.packageEvidence.state==='POLICY_UNCONFIGURED'&&<p>{bn?
     'Activation record আছে, তবে সেই Package Version-এ feature policy নির্ধারিত ছিল না।':
     'An activation exists, but its package version has no feature policy.'}</p>}
    {data.packageEvidence.state==='LINKED_ACTIVATION_REVIEW_ONLY'&&<>
     <p>{bn?'প্যাকেজের মূল রেকর্ড':'Source-linked package'}: <strong>{data.packageEvidence.planId}</strong>
      {' · '}Version {data.packageEvidence.planVersion}</p>
     <p>{bn?'রিভিউয়ের জন্য নির্ধারিত সুবিধা':'Declared features for review'}: {data.packageEvidence.featureKeys?.join(', ')||'—'}</p>
     <p>{bn?'এটি Owner-reviewed evidence, স্বয়ংক্রিয় access অনুমতি নয়।':
      'This is owner-reviewed evidence, not an active permission grant.'}</p>
    </>}
   </div>
   <p className="com01-lifecycle-caution">
    {bn?
     'প্যাকেজ নির্বাচনের আবেদন আর অর্থপ্রদান বা রিনিউয়াল এক নয়। আবেদন জমা দিলে মেয়াদ বাড়বে না। Automatic renewal ও PSP payment verification এখানে চালু নয়।':
     'Plan choice is an unpaid request, not a payment or renewal. No expiry is extended by requesting a plan. Automatic renewal and PSP verification are not enabled here.'}
   </p>
  </>}
 </section>;
}
