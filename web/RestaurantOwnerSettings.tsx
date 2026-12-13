import React,{useEffect,useRef,useState}from'react';
import{restaurantSetting,type RestaurantSetting}from'../src/restaurant-setting-schema.js';
import './restaurant-owner-settings.css';
type Request={requestKey:string;expectedVersion:number;enabled:boolean};
async function getJson(url:string,options:RequestInit={}):Promise<unknown>{
 const response=await fetch(url,{...options,cache:'no-store',credentials:'same-origin',redirect:'error',
  headers:{Accept:'application/json','x-ozzyl-client':'1',...options.headers}});
 const json:unknown=await response.json().catch(()=>null);
 if(!response.ok)throw Error('RESTAURANT_HTTP_'+response.status);
 return json;
}
export function RestaurantOwnerSettings({shopId,onChanged}:{shopId:string;onChanged?:()=>void}){
 const [setting,setSetting]=useState<RestaurantSetting|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [message,setMessage]=useState(''),[error,setError]=useState('');
 const [pending,setPending]=useState<Request|null>(null);
 const live=useRef(true);
 const endpoint='/api/shops/'+encodeURIComponent(shopId)+'/restaurant-setting';
 useEffect(()=>{live.current=true;return()=>{live.current=false};},[]);
 useEffect(()=>{
  let active=true;setLoading(true);setError('');setMessage('');setSetting(null);setPending(null);
  void getJson(endpoint).then(data=>{
   if(active)setSetting(restaurantSetting.parse(data));
  }).catch(()=>{if(active)setError('Restaurant সেটিং যাচাই করা যায়নি। Reload করুন।')})
   .finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[shopId]);
 async function submit(request:Request){
  if(busy)return;
  setBusy(true);setPending(request);setError('');setMessage('');
  try{
   const result=restaurantSetting.parse(await getJson(endpoint,{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify(request)}));
   if(!result.deploymentReady||result.enabled!==request.enabled||
      result.version!==request.expectedVersion+1)
    throw Error('RESTAURANT_UNTRUSTED_RESULT');
   if(live.current){setSetting(result);setPending(null);onChanged?.();
    setMessage(result.enabled?'Restaurant/Cafe সেটিং চালু হয়েছে (শুধু সেটিং scaffold; KOT/অর্ডার/পেমেন্ট/স্টক posting এখনো চালু নয়)।':
      'Restaurant/Cafe সেটিং বন্ধ হয়েছে।');}
  }catch{
   if(live.current)setError('নিশ্চিত উত্তর পাওয়া যায়নি। একই Request আবার পাঠান, অথবা Reload করে যাচাই করুন।');
  }finally{if(live.current)setBusy(false);}
 }
 function choose(enabled:boolean){
  if(!setting?.deploymentReady||setting.enabled===enabled||pending||busy||
     !globalThis.crypto?.randomUUID)return;
  void submit({enabled,expectedVersion:setting.version,
   requestKey:crypto.randomUUID().replaceAll('-','')});
 }
 return <section id="settings-restaurant" className="panel account-settings-section restaurant-owner-setting" aria-label="Restaurant Settings">
  <div className="account-settings-section-head"><div>
   <h2>Restaurant / Cafe (Settings)</h2>
   <p>Restaurant/Cafe মডিউলের ভবিষ্যৎ সেটিং। এই সুইচ শুধু ডিফল্ট-অফ ফিচার ফ্ল্যাগ; এটি KOT, অর্ডার, পেমেন্ট, স্টক বা বিল পোস্ট করবে না।</p>
  </div></div>
  {loading&&<p role="status">সেটিং যাচাই হচ্ছে…</p>}
  {!loading&&setting&&<>
   <label className="restaurant-owner-toggle">
    <input type="checkbox" checked={setting.enabled&&setting.deploymentReady}
     disabled={busy||Boolean(pending)||!setting.deploymentReady}
     onChange={e=>choose(e.target.checked)}/>
    <span>এই দোকানে Restaurant/Cafe মডিউল চালু করব</span>
   </label>
   {!setting.deploymentReady&&<p role="status">
    Server-side Restaurant Release অনুমোদিত হয়নি। চালু করার অপশন বন্ধ আছে।
   </p>}
   <p className="restaurant-owner-note">চালু থাকলেও এখন শুধু সেটিং সংরক্ষিত হয়; কোনো বিক্রয়/স্টক/পেমেন্ট/KOT অটোমেটিক হবে না।</p>
  </>}
  {error&&<p role="alert" className="restaurant-owner-error">{error}</p>}
  {message&&<p role="status" className="restaurant-owner-success">{message}</p>}
  {pending&&<div className="restaurant-owner-actions">
   <button type="button" disabled={busy} onClick={()=>void submit(pending)}>একই Request Retry</button>
   <button type="button" disabled={busy} onClick={()=>{
    setPending(null);setError('আগের পরিবর্তন সংরক্ষিত হয়েছিল কি না নিশ্চিত করতে পৃষ্ঠাটি Refresh করুন।');
   }}>Cancel / Refresh</button>
  </div>}
 </section>;
}
