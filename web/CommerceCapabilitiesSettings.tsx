import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {useLanguage} from './i18n.js';
import './commerce-capabilities-settings.css';

type Capability={
 id:'INSTALLMENTS'|'SERIAL_TRACKING'|'WARRANTY'|'DIGITAL_INVOICE'|'TRANSACTIONAL_SMS';
 name:string;enabled:boolean;version:number;available:boolean;
 deploymentEnabled:boolean;providerRequiresIndependentApproval:boolean;
};
type Snapshot={schemaReady:boolean;capabilities:Capability[]};
type Event={capability:string;enabled:boolean;version:string;actor_id:string;reason:string;recorded_at:string};
type Pending={id:Capability['id'];enabled:boolean;expectedVersion:number;reason:string;key:string};
const labels:Record<Capability['id'],[string,string]>={
 INSTALLMENTS:['কিস্তিতে বিক্রয়','Installment sales'],
 SERIAL_TRACKING:['Serial / IMEI স্টক','Serial / IMEI inventory'],
 WARRANTY:['ওয়ারেন্টি ও সার্ভিস','Warranty and service'],
 DIGITAL_INVOICE:['গ্রাহকের ডিজিটাল ইনভয়েস','Customer digital invoices'],
 TRANSACTIONAL_SMS:['লেনদেনের SMS','Transactional SMS']
};
const base=(shopId:string)=>'/api/shops/'+encodeURIComponent(shopId)+'/commerce/capabilities';
async function request<T>(url:string,method:'GET'|'PUT'='GET',payload?:object,key?:string):Promise<T>{
 const r=await fetch(url,{method,credentials:'same-origin',cache:'no-store',headers:{
   'x-ozzyl-client':'1',...(method==='PUT'?{'content-type':'application/json'}:{}),
   ...(key?{'idempotency-key':key}:{})
 },...(payload?{body:JSON.stringify(payload)}:{})});
 const data=await r.json().catch(()=>({code:'NETWORK_RESPONSE_INVALID'}));
 if(!r.ok)throw Error(String((data as {code?:string}).code??'CAPABILITY_REQUEST_FAILED'));
 return data as T;
}
export function CommerceCapabilitiesSettings({shopId}:{shopId:string}){
 const {language}=useLanguage(),bn=language==='bn';
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [events,setEvents]=useState<Event[]>([]);
 const [loading,setLoading]=useState(true),[pending,setPending]=useState<Pending|null>(null);
 const [busy,setBusy]=useState(false);
 const [reason,setReason]=useState('');
 const [message,setMessage]=useState(''),[error,setError]=useState('');
 const tr=(a:string,b:string)=>bn?a:b;
 const reload=useCallback(async()=>{
   const [settings,history]=await Promise.all([
     request<Snapshot>(base(shopId)),request<{events:Event[]}>(base(shopId)+'/history')
   ]);
   setSnapshot(settings);setEvents(history.events);
 },[shopId]);
 useEffect(()=>{let alive=true;setLoading(true);setError('');
   Promise.all([request<Snapshot>(base(shopId)),request<{events:Event[]}>(base(shopId)+'/history')])
     .then(([a,b])=>{if(alive){setSnapshot(a);setEvents(b.events);}})
     .catch(e=>{if(alive)setError(String(e.message??e));})
     .finally(()=>{if(alive)setLoading(false);});
   return()=>{alive=false;};
 },[shopId]);
 const capable=useMemo(()=>snapshot?.capabilities??[],[snapshot]);
 async function change(cap:Capability,enabled:boolean){
   setError('');setMessage('');
   if(!snapshot?.schemaReady){setError('COMMERCE_CAPABILITY_SCHEMA_NOT_READY');return;}
   if(enabled&&(!cap.deploymentEnabled||cap.providerRequiresIndependentApproval)){
     setError('FEATURE_REQUIRES_SEPARATE_RELEASE_APPROVAL');return;
   }
   const value=reason.trim();
   if(value.length<8){setError(tr('কারণ অন্তত ৮ অক্ষরে লিখুন','Enter a reason (minimum 8 characters)'));return;}
   const cmd:Pending=pending&&pending.id===cap.id&&pending.enabled===enabled&&
     pending.expectedVersion===cap.version&&pending.reason===value?pending:{
       id:cap.id,enabled,expectedVersion:cap.version,reason:value,key:crypto.randomUUID()
     };
   setPending(cmd);setBusy(true);
   try{
     const result=await request<{replayed:boolean}>(
       base(shopId)+'/'+encodeURIComponent(cap.id),'PUT',{
         enabled:cmd.enabled,expectedVersion:cmd.expectedVersion,reason:cmd.reason
       },cmd.key);
     await reload();setReason('');setPending(null);
     setMessage(result.replayed?tr('আগের পরিবর্তন নিশ্চিত হয়েছে','Previous change confirmed'):
       tr('পরিবর্তন অডিটসহ সংরক্ষিত হয়েছে','Saved with an audit record'));
   }catch(e){
     setError(String((e as Error).message??e));
     // Keep EXACT key and body available for safe acknowledgment retry.
   }finally{setBusy(false);}
 }
 return <section className="panel commerce-cap-settings" aria-label={tr('দোকানের ফিচার সেটিংস','Shop module settings')}>
   <header>
     <h2>{tr('দোকানের ফিচার চালু/বন্ধ','Shop feature activation')}</h2>
     <p>{tr('শুধু মালিক পরিবর্তন করতে পারবেন। ফিচার চালু করলেই live SMS বা নতুন আর্থিক অনুমতি তৈরি হয় না।',
       'Owner-only, audited settings. Enabling a preference never authorizes live SMS or new financial privileges.')}</p>
   </header>
   {loading&&<p role="status">{tr('লোড হচ্ছে…','Loading…')}</p>}
   {error&&<p role="alert">{error}</p>}
   {pending&&!busy&&<div className="commerce-cap-retry">
     <button type="button" onClick={()=>{
       const cap=snapshot?.capabilities.find(c=>c.id===pending.id);
       if(cap)void change(cap,pending.enabled);
     }}>{tr('একই অনুরোধ আবার যাচাই করুন','Retry identical request')}</button>
     <button type="button" className="secondary" onClick={()=>{
       setPending(null);setError('');void reload().catch(e=>setError(String(e.message??e)));
     }}>{tr('বাতিল করে বর্তমান অবস্থা দেখুন','Discard and reload current state')}</button>
   </div>}
   {message&&<p role="status">{message}</p>}
   {snapshot&&!snapshot.schemaReady&&<p role="status">
     {tr('নতুন ডাটাবেস মাইগ্রেশন অনুমোদিত না হওয়ায় সব ফিচার বন্ধ রয়েছে।',
       'All optional modules remain off until the reviewed database migration is installed.')}
   </p>}
   {snapshot&&<><label className="commerce-cap-reason">
     <span>{tr('পরিবর্তনের কারণ (অডিটে সংরক্ষিত হবে)','Reason for change (saved in audit history)')}</span>
     <input value={reason} maxLength={300} disabled={busy}
       placeholder={tr('যেমন: মালিকের অনুমোদিত পরীক্ষামূলক ব্যবহার','Example: Owner-approved pilot')}
       onChange={e=>setReason(e.target.value)}/>
   </label><div className="commerce-cap-grid">
     {capable.map(cap=><div className="commerce-cap-item" key={cap.id}>
       <div><strong>{tr(...labels[cap.id])}</strong>
         <small>{cap.available?tr('সক্রিয়','Active'):cap.enabled?
           tr('সংরক্ষিত, কিন্তু এখনো সক্রিয় নয়','Saved, activation pending'):
           tr('বন্ধ','Off')} · v{cap.version}</small>
       </div>
       <label className="commerce-cap-switch">
         <input type="checkbox" checked={cap.enabled}
           disabled={!snapshot.schemaReady||busy||!!pending||
             (!cap.enabled&&(!cap.deploymentEnabled||cap.providerRequiresIndependentApproval))}
           onChange={e=>void change(cap,e.target.checked)}/>
         <span>{cap.enabled?tr('চালু পছন্দ','Opted in'):tr('বন্ধ','Off')}</span>
       </label>
       {!cap.deploymentEnabled&&<small>{tr('Deployment অনুমোদনের অপেক্ষায়','Deployment approval required')}</small>}
       {cap.providerRequiresIndependentApproval&&<small>
         {tr('Provider, sender ও customer consent যাচাই ছাড়া live SMS বন্ধ থাকবে',
           'Live SMS stays blocked without verified provider, sender and consent')}
       </small>}
     </div>)}
   </div><details className="commerce-cap-history">
     <summary>{tr('পরিবর্তনের অডিট ইতিহাস','Audit history')} ({events.length})</summary>
     {events.length===0?<p>{tr('কোনো পরিবর্তন নেই','No changes yet')}</p>:
       <ul>{events.slice(0,25).map((event,i)=><li key={event.capability+'-'+event.version+'-'+i}>
         <strong>{event.capability}</strong> · {event.enabled?'ON':'OFF'} · v{event.version}
         <small>{new Date(event.recorded_at).toLocaleString(bn?'bn-BD':'en-GB')}</small>
         <p>{event.reason}</p>
       </li>)}</ul>}
   </details></>}
 </section>;
}
