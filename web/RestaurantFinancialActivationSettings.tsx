/** REST09D: Shop-specific, Owner-only enable/disable controls.
 * These are independent of scaffold Restaurant setting, and NEVER trigger
 * posting by themselves. Every POST is issued with a durable unique key.
 */
import React,{useEffect,useState} from 'react';
import {restaurantFinanceActivationState,type RestaurantFinanceActivationState}
 from '../src/restaurant-finance-activation-schema.js';

type Kind='PREPARED'|'REFUND';
type Pending={requestKey:string;expectedVersion:number;kind:Kind;enabled:boolean};
type Receipt={version:number;preparedEnabled:boolean;refundEnabled:boolean;exactReplay:boolean};
async function callApi(url:string,init:RequestInit={}):Promise<unknown>{
 const response=await fetch(url,{...init,credentials:'same-origin',cache:'no-store',
  redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1',...init.headers}});
 const result:unknown=await response.json().catch(()=>null);
 if(!response.ok)throw Error('RESTAURANT_FINANCE_HTTP_'+response.status);
 if(!result||typeof result!=='object')throw Error('RESTAURANT_FINANCE_RESPONSE_INVALID');
 return result;
}
export function RestaurantFinancialActivationSettings({shopId,refreshRevision=0,onChanged}:{shopId:string;refreshRevision?:number;onChanged?:()=>void}){
 const [state,setState]=useState<RestaurantFinanceActivationState|null>(null);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const [pending,setPending]=useState<Pending|null>(null);
 const [error,setError]=useState(''),[message,setMessage]=useState('');
 const endpoint='/api/shops/'+encodeURIComponent(shopId)+'/restaurant-finance-activation';
 const load=async()=>{
  const response=await callApi(endpoint);
  setState(restaurantFinanceActivationState.parse(response));
 };
 useEffect(()=>{
  let active=true;const controller=new AbortController();
  setLoading(true);setState(null);setError('');setMessage('');
  // An external verified Restaurant refresh must never erase an unresolved
  // idempotent Financial Activation request and its Same-Request retry.
  void callApi(endpoint,{signal:controller.signal})
   .then(data=>{if(active)setState(restaurantFinanceActivationState.parse(data))})
   .catch(()=>{if(active)setError('Financial Activation State যাচাই করা যায়নি। Reload করুন।')})
   .finally(()=>{if(active)setLoading(false)});
  return()=>{active=false;controller.abort()};
 },[endpoint,refreshRevision]);
 async function submit(req:Pending){
  if(busy)return;
  setPending(req);setBusy(true);setError('');setMessage('');
  try{
   const r=await callApi(endpoint,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify(req)}) as Receipt;
   if(!Number.isSafeInteger(r.version)||typeof r.preparedEnabled!=='boolean'||
     typeof r.refundEnabled!=='boolean'||typeof r.exactReplay!=='boolean')
    throw Error('RESTAURANT_FINANCE_RECEIPT_UNVERIFIED');
   // Reload even on an exact replay: another Owner tab could have advanced the
   // version since the original request, so never trust a stale response.
   await load();
   setPending(null);
   onChanged?.();
   setMessage((req.kind==='PREPARED'?'Kitchen ingredient posting':'Recorded-only full Refund')
     +(req.enabled?' এই Shop-এ চালু হয়েছে।':' এই Shop-এ বন্ধ হয়েছে।'));
  }catch{
   setError('ফল নিশ্চিত নয়। নতুন Request তৈরি করবেন না; একই Request Retry করুন অথবা বর্তমান State Reload করুন।');
  }finally{setBusy(false)}
 }
 function choose(kind:Kind,enabled:boolean){
  if(!state||pending||busy||!crypto.randomUUID)return;
  const available=kind==='PREPARED'?state.platformPreparedAvailable:state.platformRefundAvailable;
  const current=kind==='PREPARED'?state.preparedEnabled:state.refundEnabled;
  if(current===enabled||enabled&&(!available||!state.restaurantEnabled||!state.g16Active))return;
  if(enabled&&!window.confirm(kind==='PREPARED'
   ?'শুধু এই Shop-এ Kitchen Ingredient Posting ও Prepared Billing সক্রিয় করবেন? নিশ্চিত KOT ও মূল GL/Stock source ছাড়া কোনো Posting হবে না; রান্না করা কাঁচামাল Stock-এ ফেরত দেওয়া যাবে না।'
   :'শুধু এই Shop-এ FULL Recorded-only Refund সক্রিয় করবেন? এতে প্রকৃত Cash/Bank/Mobile transfer হবে না; Verified original Invoice, Payment ও GL ছাড়া Refund রেকর্ড হবে না।'))return;
  void submit({kind,enabled,expectedVersion:state.version,
   requestKey:crypto.randomUUID().replaceAll('-','')});
 }
 return <section className="panel account-settings-section restaurant-owner-setting"
  aria-label="Owner Restaurant Finance Activation">
  <div className="account-settings-section-head"><div>
   <h2>Restaurant Financial Activation — Owner only</h2>
   <p>প্রতিটি দোকানে আলাদা ON/OFF। সাধারণ Restaurant/Cafe সেটিং এর থেকে এটি পৃথক। কোনো সুইচ নিজে থেকে Bill, Stock বা Refund পোস্ট করে না।</p>
  </div></div>
  {loading&&<p role="status">Financial Authority যাচাই হচ্ছে…</p>}
  {state&&<div className="restaurant-owner-actions" style={{display:'grid',gap:'12px'}}>
   <p role="status">Restaurant: {state.restaurantEnabled?'ON':'OFF'} · G16 Stock Authority: {state.g16Active?'ACTIVE':'NOT ACTIVE'} · Settings Revision: {state.version}</p>
   <label className="restaurant-owner-toggle">
    <input type="checkbox" checked={state.preparedEnabled}
     disabled={busy||!!pending||(!state.preparedEnabled&&(!state.platformPreparedAvailable||!state.restaurantEnabled||!state.g16Active))}
     onChange={e=>choose('PREPARED',e.target.checked)}/>
    <span><strong>Prepared Ingredient Posting + Billing</strong> — KOT থেকে যাচাইকৃত কাঁচামাল কমানো এবং original GL expense / prepared bill</span>
   </label>
   {!state.platformPreparedAvailable&&<p role="note">Server-এর Prepared Writer/Billing release এখনো OFF; এই Shop-এ নতুন Posting চালু করা যাচ্ছে না।</p>}
   <label className="restaurant-owner-toggle">
    <input type="checkbox" checked={state.refundEnabled}
     disabled={busy||!!pending||(!state.refundEnabled&&(!state.platformRefundAvailable||!state.restaurantEnabled||!state.g16Active))}
     onChange={e=>choose('REFUND',e.target.checked)}/>
    <span><strong>Full Recorded-only Refund</strong> — মূল Payment/GL যাচাই করে Refund হিসাবভুক্ত, প্রকৃত টাকা পাঠানো নয়</span>
   </label>
   {!state.platformRefundAvailable&&<p role="note">Server-এর Restricted Refund release এখনো OFF; এই Shop-এ Refund চালু করা যাচ্ছে না।</p>}
   <p className="restaurant-owner-note">দুটো সুইচের যেকোনোটি বন্ধ করা যায়। চালু করলেও মূল Kitchen Stock, Fiscal Period, Invoice, Payment ও GL Security যাচাই অপরিবর্তিত থাকবে।</p>
  </div>}
  {pending&&<div className="restaurant-owner-actions">
   <button type="button" disabled={busy} onClick={()=>void submit(pending)}>একই Request Retry</button>
   <button type="button" disabled={busy} onClick={()=>{setPending(null);setError('');
    setLoading(true);void load().catch(()=>setError('State Reload ব্যর্থ')).finally(()=>setLoading(false));
   }}>বর্তমান State Reload</button>
  </div>}
  {error&&<p role="alert" className="restaurant-owner-error">{error}</p>}
  {message&&<p role="status" className="restaurant-owner-success">{message}</p>}
 </section>;
}
