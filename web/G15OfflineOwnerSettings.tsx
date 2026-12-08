import React,{useEffect,useRef,useState}from'react';
import{g15OfflineDraftSetting,type G15OfflineDraftSetting}from'../src/g15-shop-setting-schema.js';
import './g15-offline-owner-settings.css';
type Request={requestKey:string;expectedVersion:number;enabled:boolean};
async function getJson(url:string,options:RequestInit={}):Promise<unknown>{
 const response=await fetch(url,{...options,cache:'no-store',credentials:'same-origin',redirect:'error',
  headers:{Accept:'application/json','x-ozzyl-client':'1',...options.headers}});
 const json:unknown=await response.json().catch(()=>null);
 if(!response.ok)throw Error('G15_HTTP_'+response.status);
 return json;
}
export function G15OfflineOwnerSettings({shopId}:{shopId:string}){
 const [setting,setSetting]=useState<G15OfflineDraftSetting|null>(null);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [message,setMessage]=useState(''),[error,setError]=useState('');
 const [pending,setPending]=useState<Request|null>(null);
 const live=useRef(true);
 const endpoint='/api/shops/'+encodeURIComponent(shopId)+'/g15-offline-draft-setting';
 useEffect(()=>{live.current=true;return()=>{live.current=false};},[]);
 useEffect(()=>{
  let active=true;setLoading(true);setError('');setMessage('');setSetting(null);setPending(null);
  void getJson(endpoint).then(data=>{
   if(active)setSetting(g15OfflineDraftSetting.parse(data));
  }).catch(()=>{if(active)setError('Offline Draft সেটিং যাচাই করা যায়নি। Reload করুন।')})
   .finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[shopId]);
 async function submit(request:Request){
  if(busy)return;
  setBusy(true);setPending(request);setError('');setMessage('');
  try{
   const result=g15OfflineDraftSetting.parse(await getJson(endpoint,{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify(request)}));
   if(!result.deploymentReady||result.enabled!==request.enabled||
      result.version!==request.expectedVersion+1)
    throw Error('G15_UNTRUSTED_RESULT');
   if(live.current){setSetting(result);setPending(null);
    setMessage(result.enabled?'শুধু Offline Draft চালু হয়েছে; কোনো Offline Sale বা Payment হবে না।':
      'Offline Draft বন্ধ হয়েছে। আগে সংরক্ষিত লোকাল খসড়া নিজে থেকে বিল হবে না।');}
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
 return <section id="settings-offline-draft" className="panel account-settings-section g15-owner-setting" aria-label="Offline Draft Settings">
  <div className="account-settings-section-head"><div>
   <h2>Offline Draft (শুধু খসড়া)</h2>
   <p>ইন্টারনেট না থাকলে পণ্য ও পরিমাণের খসড়া রাখুন। এটি বিক্রয়, টাকা গ্রহণ, স্টক কাটানো বা রসিদ নয়।</p>
  </div></div>
  {loading&&<p role="status">সেটিং যাচাই হচ্ছে…</p>}
  {!loading&&setting&&<>
   <label className="g15-owner-toggle">
    <input type="checkbox" checked={setting.enabled&&setting.deploymentReady}
     disabled={busy||Boolean(pending)||!setting.deploymentReady}
     onChange={e=>choose(e.target.checked)}/>
    <span>এই দোকানে Offline Draft ব্যবহার করব</span>
   </label>
   {!setting.deploymentReady&&<p role="status">
    Server-side G12/G15 Release অনুমোদিত হয়নি। চালু করার অপশন বন্ধ আছে।
   </p>}
   <p className="g15-owner-note">সিঙ্ক স্বয়ংক্রিয় নয়। Online লগইন ও বর্তমান দাম/স্টক যাচাইয়ের পরে শুধু Hold তৈরি হবে; Billing আলাদা।</p>
  </>}
  {error&&<p role="alert" className="g15-owner-error">{error}</p>}
  {message&&<p role="status" className="g15-owner-success">{message}</p>}
  {pending&&<div className="g15-owner-actions">
   <button type="button" disabled={busy} onClick={()=>void submit(pending)}>একই Request Retry</button>
   <button type="button" disabled={busy} onClick={()=>{
    setPending(null);setError('আগের পরিবর্তন সংরক্ষিত হয়েছিল কি না নিশ্চিত করতে পৃষ্ঠাটি Refresh করুন।');
   }}>Cancel / Refresh</button>
  </div>}
 </section>;
}
