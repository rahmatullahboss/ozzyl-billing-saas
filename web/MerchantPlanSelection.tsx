import React,{useEffect,useRef,useState} from 'react';
import {subscriptionPlanSet,type SubscriptionPlan} from '../src/subscription-plan-settings-schema.js';
import {shopPlanHistoryItem,type ShopPlanHistoryItem} from '../src/merchant-subscription-plan-schema.js';
import {useLanguage} from './i18n.js';
import './merchant-plan-selection.css';

type Catalogue={version:number;plans:SubscriptionPlan[]};
type RequestBody={expectedVersion:number;planId:string;billingMonths:number;requestKey:string};
const formatMoney=(minor:string)=>'৳'+(BigInt(minor)/100n).toString()+'.'+(BigInt(minor)%100n).toString().padStart(2,'0');
async function requestJson(url:string,options:RequestInit={}):Promise<unknown>{
 const response=await fetch(url,{...options,credentials:'same-origin',cache:'no-store',redirect:'error',
  headers:{Accept:'application/json','x-ozzyl-client':'1',...(options.headers??{})}});
 const result:unknown=await response.json().catch(()=>null);
 if(!response.ok)throw Error('HTTP_'+response.status);
 return result;
}
const isRecord=(x:unknown):x is Record<string,unknown>=>Boolean(x)&&typeof x==='object'&&!Array.isArray(x);
const key=/^[a-z][a-z0-9_-]{1,47}$/;
export function MerchantPlanSelection({shopId}:{shopId:string}){
 const {language,number}=useLanguage(),bn=language==='bn';
 const [catalogue,setCatalogue]=useState<Catalogue|null>(null);
 const [selected,setSelected]=useState(''),[months,setMonths]=useState(1);
 const [history,setHistory]=useState<ShopPlanHistoryItem[]>([]);
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState<RequestBody|null>(null);
 const busy=useRef(false),current=useRef(true);
 const endpoint='/api/shops/'+encodeURIComponent(shopId)+'/subscription-plan-requests';
 useEffect(()=>{current.current=true;return()=>{current.current=false;};},[]);
 async function load(){
  if(busy.current||pending)return;
  busy.current=true;setLoading(true);setError('');setNotice('');
  try{
   const [policy,records]=await Promise.all([requestJson('/api/public/subscription-plans'),requestJson(endpoint)]);
   if(!current.current)return;
   if(!isRecord(records)||!Array.isArray(records.requests)||records.paymentVerified!==false||
     records.subscriptionChanged!==false||records.commissionAccrued!==false)throw Error('INVALID_REQUESTS');
   const parsedHistory=records.requests.map(v=>shopPlanHistoryItem.parse(v));
   if(parsedHistory.length>20)throw Error('INVALID_REQUESTS');
   setHistory(parsedHistory);
   if(!isRecord(policy)||policy.status!=='PUBLISHED'){
    setCatalogue(null);setSelected('');return;
   }
   const plans=subscriptionPlanSet.parse(policy.plans);
   if(policy.paymentVerified!==false||policy.autoRenewalEnabled!==false||
    !Number.isSafeInteger(policy.version)||Number(policy.version)<1||
    plans.some(p=>!p.enabled))throw Error('INVALID_POLICY');
   setCatalogue({version:policy.version as number,plans});
   setSelected(plans[0]?.planId??'');setMonths(plans[0]?.prices[0]?.months??1);
  }catch{
   if(current.current){setCatalogue(null);setHistory([]);setError(bn?
      'প্যাকেজ বা আগের আবেদন যাচাই করা যায়নি। আবার Reload করুন।':
      'Could not verify plans or existing requests. Reload to retry.');}
  }finally{busy.current=false;if(current.current)setLoading(false);}
 }
 useEffect(()=>{void load();},[shopId]);
 const plan=catalogue?.plans.find(p=>p.planId===selected);
 const price=plan?.prices.find(p=>p.months===months);
 function choosePlan(id:string){
  setSelected(id);
  setMonths(catalogue?.plans.find(p=>p.planId===id)?.prices[0]?.months??1);
  setError('');setNotice('');
 }
 async function send(input:RequestBody){
  if(busy.current)return;
  busy.current=true;setSaving(true);setPending(input);setError('');setNotice('');
  try{
   const data=await requestJson(endpoint,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify(input)});
   if(!isRecord(data)||data.paymentVerified!==false||data.subscriptionChanged!==false||
     data.commissionAccrued!==false)throw Error('INVALID_RESULT');
   const result=shopPlanHistoryItem.parse(data.request);
   if(result.planId!==input.planId||result.billingMonths!==input.billingMonths||
    result.planVersion!==input.expectedVersion)throw Error('INVALID_RESULT');
   if(current.current){
    setHistory(list=>[result,...list.filter(x=>x.requestId!==result.requestId)].slice(0,20));
    setPending(null);
    setNotice(bn?'প্যাকেজ পছন্দ নথিভুক্ত হয়েছে। টাকা গ্রহণ বা মেয়াদ বাড়ানো হয়নি।':
      'Plan choice recorded. No payment or renewal occurred.');
   }
  }catch{
   if(current.current)setError(bn?
    'আবেদন নিশ্চিত হয়নি। একই Request Retry করুন; মূল্য বদলালে Cancel করে Reload করুন।':
    'Request not confirmed. Retry the same ID or cancel and reload if pricing changed.');
  }finally{busy.current=false;if(current.current)setSaving(false);}
 }
 function submit(event:React.FormEvent){
  event.preventDefault();
  if(!catalogue||!price||!plan||loading||saving||pending||!key.test(plan.planId))return;
  const input={expectedVersion:catalogue.version,planId:plan.planId,billingMonths:months,
    requestKey:crypto.randomUUID().replaceAll('-','')};
  void send(input);
 }
 return <div className="merchant-plan-selection" aria-label={bn?'প্যাকেজ নির্বাচন':'Select a subscription plan'}>
  <div className="merchant-plan-heading">
   <h3>{bn?'সাবস্ক্রিপশন প্যাকেজ নির্বাচন':'Subscription plan selection'}</h3>
   <button type="button" className="secondary" onClick={()=>void load()} disabled={loading||saving||Boolean(pending)}>
    {bn?'রিলোড':'Reload'}</button>
  </div>
  <p>{bn?'এখানে শুধু একটি প্যাকেজের অনুরোধ জমা হবে। স্বয়ংক্রিয় পেমেন্ট বা সাবস্ক্রিপশন চালু হবে না।':
   'This records your choice only. It does not process a payment or renew your subscription.'}</p>
  {error&&<p role="alert" className="merchant-plan-error">{error}</p>}
  {notice&&<p role="status" className="merchant-plan-success">{notice}</p>}
  {loading?<p role="status">{bn?'যাচাই হচ্ছে…':'Verifying…'}</p>:
   !catalogue?<p>{bn?'এখনো কোনো অনুমোদিত প্যাকেজ প্রকাশিত হয়নি। সাহায্যের জন্য সাপোর্টে যোগাযোগ করুন।':
      'No owner-published plans are currently available. Contact support.'}</p>:
   <form onSubmit={submit} className="merchant-plan-form">
    <small>{bn?'প্রকাশিত মূল্যতালিকা':'Published pricing version'} #{catalogue.version}</small>
    <label>{bn?'প্যাকেজ':'Plan'}
      <select value={selected} onChange={e=>choosePlan(e.target.value)} disabled={saving||!!pending}>
       {catalogue.plans.map(p=><option key={p.planId} value={p.planId}>{p.name}</option>)}
      </select>
    </label>
    {plan&&<label>{bn?'মেয়াদ':'Billing period'}
      <select value={months} onChange={e=>setMonths(Number(e.target.value))} disabled={saving||!!pending}>
       {plan.prices.map(p=><option key={p.months} value={p.months}>{number(p.months)} {bn?'মাস':'months'}</option>)}
      </select>
    </label>}
    {price&&<p className="merchant-plan-amount"><strong>{formatMoney(price.amountMinor)}</strong>
      <span> / {number(months)} {bn?'মাস':'months'}</span></p>}
    <button type="submit" className="primary" disabled={!price||saving||!!pending}>
     {bn?'পছন্দ নথিভুক্ত করুন (পেমেন্ট নয়)':'Record choice (not a payment)'}</button>
   </form>}
  {pending&&<div className="merchant-plan-actions">
   <button type="button" className="primary" disabled={saving} onClick={()=>void send(pending)}>
    {bn?'একই Request Retry':'Retry same request'}</button>
   <button type="button" className="secondary" disabled={saving} onClick={()=>{
    setPending(null);setCatalogue(null);setSelected('');
    setError(bn?'প্রকাশিত মূল্য ও আগের আবেদন যাচাই করতে Reload করুন।':'Reload to verify pricing and existing requests.');
   }}>{bn?'Cancel / Reload':'Cancel / Reload'}</button>
  </div>}
  {history.length>0&&<div className="merchant-plan-history">
   <h4>{bn?'আগের প্যাকেজ অনুরোধ':'Previous plan requests'}</h4>
   <ul>{history.map(item=><li key={item.requestId}>
     <strong>{item.planId}</strong> · {number(item.billingMonths)} {bn?'মাস':'months'} · {formatMoney(item.amountMinor)}
     <small> · {bn?'অপরিশোধিত অনুরোধ':'Unpaid request'} · v{item.planVersion}</small>
    </li>)}</ul>
  </div>}
 </div>;
}
