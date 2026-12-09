import React,{useEffect,useRef,useState} from 'react';
import {subscriptionPlanPublish,subscriptionPlanResponse,subscriptionPackageFeatureKeys,subscriptionPackageFeatureLabels,type SubscriptionPackageFeature,type SubscriptionPlanPublish} from '../src/subscription-plan-settings-schema.js';
import './subscription-plan-settings.css';
type Plan=SubscriptionPlanPublish['plans'][number];
type Draft={planId:string;name:string;enabled:boolean;featureKeys?:SubscriptionPackageFeature[];prices:{months:string;amountTaka:string}[]};
const clone=(s:Plan):Draft=>({planId:s.planId,name:s.name,enabled:s.enabled,featureKeys:s.featureKeys===undefined?undefined:[...s.featureKeys],prices:s.prices.map(p=>({months:String(p.months),amountTaka:fromMinor(p.amountMinor)}))});
function fromMinor(v:string){return BigInt(v)/100n+'.'+String(BigInt(v)%100n).padStart(2,'0');}
function toMinor(v:string){
 const m=/^(0|[1-9]\d{0,12})(?:\.(\d{1,2}))?$/.exec(v);
 if(!m)return null;
 const result=(BigInt(m[1])*100n+BigInt((m[2]??'').padEnd(2,'0')||'0')).toString();
 return result.length<=15?result:null;
}
const localTime=(ms:number)=>{const d=new Date(ms);return new Date(ms-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const base='/api/platform/subscription-plan-settings';
async function api(path:string,options:RequestInit={}){
 const r=await fetch(path,{...options,credentials:'same-origin',cache:'no-store',redirect:'error',
 headers:{Accept:'application/json','content-type':'application/json','x-ozzyl-client':'1',...(options.headers??{})}});
 const json:unknown=await r.json().catch(()=>null);
 if(!r.ok)throw Error('Subscription plan settings unavailable ('+r.status+')');
 return json;
}
function validateDrafts(drafts:Draft[]):Plan[]|null{
 const plans=drafts.map(d=>({planId:d.planId.trim(),name:d.name.trim(),enabled:d.enabled,...(d.featureKeys===undefined?{}:{featureKeys:d.featureKeys}),
  prices:d.prices.map(p=>({months:Number(p.months),amountMinor:toMinor(p.amountTaka)}))}));
 const parsed=subscriptionPlanPublish.shape.plans.safeParse(plans);
 return parsed.success?parsed.data:null;
}
export function SubscriptionPlanSettingsCard(){
 const [settings,setSettings]=useState<ReturnType<typeof subscriptionPlanResponse.parse>|null>(null);
 const [drafts,setDrafts]=useState<Draft[]>([]),[effective,setEffective]=useState('');
 const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState<SubscriptionPlanPublish|null>(null);
 const locked=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const patch=(idx:number,change:Partial<Draft>)=>setDrafts(old=>old.map((x,i)=>idx===i?{...x,...change}:x));
 const patchPrice=(idx:number,j:number,change:{months?:string;amountTaka?:string})=>
   setDrafts(old=>old.map((x,i)=>idx!==i?x:{...x,prices:x.prices.map((p,k)=>k===j?{...p,...change}:p)}));
 async function load(){
  if(locked.current||pending)return;
  locked.current=true;setBusy(true);setError('');setNotice('');
  try{
   const result=subscriptionPlanResponse.parse(await api(base));
   if(!alive.current)return;
   setSettings(result);setDrafts((result.head?.plans??[]).map(clone));
   setEffective(localTime(Math.max(Date.now()+300000,(result.head?.effectiveFromMs??0)+60000)));
   setReason('');
  }catch{if(alive.current){setSettings(null);setDrafts([]);setError('Plan Settings লোড হয়নি। Admin authorization ও database যাচাই করুন।');}}
  finally{locked.current=false;if(alive.current)setBusy(false);}
 }
 useEffect(()=>{void load();},[]);
 async function send(input:SubscriptionPlanPublish){
  if(locked.current)return;locked.current=true;setBusy(true);setPending(input);setError('');setNotice('');
  try{
   const response=await api(base,{method:'POST',body:JSON.stringify(input)});
   if(!response||typeof response!=='object'||(response as {version?:unknown}).version!==input.expectedVersion+1||
      (response as {paymentVerified?:unknown}).paymentVerified!==false||
      (response as {entitlementsChanged?:unknown}).entitlementsChanged!==false||
      (response as {renewalApplied?:unknown}).renewalApplied!==false||
      (response as {effectiveFromMs?:unknown}).effectiveFromMs!==input.effectiveFromMs)throw Error('INVALID_PLAN_READBACK');
   if(alive.current){setPending(null);setSettings(null);setDrafts([]);setNotice('Price Version প্রকাশিত। নতুন Version যাচাইয়ের জন্য Reload করুন।');}
  }catch{if(alive.current)setError('প্রকাশ নিশ্চিত হয়নি। একই Request ID দিয়ে Retry করুন অথবা পুনরায় Load করে Version যাচাই করুন।');}
  finally{locked.current=false;if(alive.current)setBusy(false);}
 }
 function submit(e:React.FormEvent){
  e.preventDefault();if(!settings||busy||pending)return;
  const plans=validateDrafts(drafts);
  if(!plans){setError('Plan ID, মূল্য ও Billing Period যাচাই করুন। ১–৩৬ মাস, টাকা সর্বোচ্চ ২ দশমিক।');return;}
  const candidate=subscriptionPlanPublish.safeParse({expectedVersion:settings.head?.version??0,
   effectiveFromMs:new Date(effective).getTime(),requestKey:crypto.randomUUID().replaceAll('-',''),reason,plans});
  if(!candidate.success||candidate.data.effectiveFromMs<=Date.now()){setError('ভবিষ্যতের কার্যকর সময়, কারণ ও বৈধ পরিকল্পনা দিন।');return;}
  void send(candidate.data);
 }
 return <section className="platform-settings panel com01-plan-settings" aria-label="SaaS plan price settings">
  <div className="platform-settings-head"><div><h2>Subscription Plan Pricing</h2>
   <p>Super Admin — BDT, ভবিষ্যৎ মূল্য ও Billing Period Settings। বর্তমান দোকানের মেয়াদ, access বা billing পরিবর্তন হবে না।</p></div>
   <button type="button" className="secondary" onClick={()=>void load()} disabled={busy||!!pending}>Reload</button>
  </div>
  {error&&<p role="alert" className="alert error">{error}</p>}
  {notice&&<p role="status" className="platform-success">{notice}</p>}
  {pending&&<div role="status"><button type="button" className="primary" disabled={busy} onClick={()=>void send(pending)}>একই Request Retry</button>
   <button type="button" className="secondary" disabled={busy} onClick={()=>{setPending(null);setSettings(null);setDrafts([]);setError('প্রকাশিত Version পুনরায় Reload করে যাচাই করুন।');}}>Reload করতে Reset</button></div>}
  {settings&&<form className="com01-plan-form" onSubmit={submit}>
   <p>Active Version: <strong>{settings.active?.version??'নেই'}</strong> · Latest Version: <strong>{settings.head?.version??'নেই'}</strong></p>
   <p>উদাহরণ Starter ১৯৯ / Business ৩৯৯ / Professional ৬৯৯ / Enterprise ১৪৯৯ টাকা; প্রকাশের আগে প্রকৃত মূল্য যাচাই করুন। কোনো Plan না থাকলে unconfigured।</p>
   <fieldset disabled={busy||!!pending}>
    {drafts.map((d,i)=><fieldset className="com01-plan-row" key={i}>
      <legend>Plan {i+1}</legend>
      <label>Plan Key<input required maxLength={48} value={d.planId} onChange={e=>patch(i,{planId:e.target.value})} placeholder="starter"/></label>
      <label>Plan Name<input required maxLength={80} value={d.name} onChange={e=>patch(i,{name:e.target.value})} placeholder="Starter"/></label>
      <label className="com01-plan-toggle"><input type="checkbox" checked={d.enabled} onChange={e=>patch(i,{enabled:e.target.checked})}/> New pricing catalog-এ Enable</label>
      <div className="com01-actions"><label className="com01-plan-toggle"><input type="checkbox" checked={d.featureKeys!==undefined} onChange={e=>patch(i,{featureKeys:e.target.checked?[]:undefined})}/> Package feature policy নির্ধারণ</label></div>
      {d.featureKeys!==undefined&&<div>
       <p>পরবর্তী Package-এর প্রস্তাবিত সুবিধা; এটি বর্তমান access বা live feature availability পরিবর্তন করে না।</p>
       {subscriptionPackageFeatureKeys.map(key=><label key={key} className="com01-plan-toggle"><input type="checkbox" checked={d.featureKeys?.includes(key)??false} onChange={e=>patch(i,{featureKeys:subscriptionPackageFeatureKeys.filter(k=>k===key?e.target.checked:d.featureKeys?.includes(k))})}/>{subscriptionPackageFeatureLabels[key]}</label>)}
      </div>}
      {d.prices.map((p,j)=><div className="com01-price-row" key={j}>
        <label>মেয়াদ (মাস)<input type="number" min={1} max={36} step={1} required value={p.months} onChange={e=>patchPrice(i,j,{months:e.target.value})}/></label>
        <label>মূল্য (৳)<input type="number" min={0} step=".01" required value={p.amountTaka} onChange={e=>patchPrice(i,j,{amountTaka:e.target.value})}/></label>
        <button type="button" className="secondary" disabled={d.prices.length<=1} onClick={()=>patch(i,{prices:d.prices.filter((_,k)=>j!==k)})}>Remove</button>
      </div>)}
      <div className="com01-actions">
       <button type="button" className="secondary" disabled={d.prices.length>=12} onClick={()=>patch(i,{prices:[...d.prices,{months:'12',amountTaka:'0.00'}]})}>+ Billing Period</button>
       <button type="button" className="secondary" onClick={()=>setDrafts(x=>x.filter((_,k)=>i!==k))}>Remove Plan</button>
      </div>
    </fieldset>)}
    <button type="button" className="secondary" disabled={drafts.length>=30} onClick={()=>setDrafts(x=>[...x,{planId:'',name:'',enabled:false,prices:[{months:'1',amountTaka:'0.00'}]}])}>+ Add Plan</button>
    <label>কার্যকর তারিখ ও সময়<input type="datetime-local" required value={effective} onChange={e=>setEffective(e.target.value)}/></label>
    <label>পরিবর্তনের কারণ<textarea required minLength={8} maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/></label>
    <button type="submit" className="primary">Price Version Publish</button>
   </fieldset>
  </form>}
  <small>এটি কেবল Pricing ও prospective Package Feature Policy। Payment Verified: No · Renewal Applied: No · Entitlement Changed: No। Existing ১৫ দিনের Trial Settings আলাদা, আগের মতো কার্যকর।</small>
 </section>;
}
