import React,{useEffect,useRef,useState} from 'react';
import {platformUnpaidPlanRow,type PlatformUnpaidPlanRow} from '../src/platform-unpaid-plan-schema.js';
import {useLanguage} from './i18n.js';
import './PlatformUnpaidPlanQueue.css';
type Cursor={beforeAt:string;beforeId:string};
const money=(minor:string)=>'৳'+(BigInt(minor)/100n).toString()+'.'+(BigInt(minor)%100n).toString().padStart(2,'0');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const obj=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function PlatformUnpaidPlanQueue(){
 const {language,number}=useLanguage(),bn=language==='bn';
 const [rows,setRows]=useState<PlatformUnpaidPlanRow[]>([]);
 const [next,setNext]=useState<Cursor|null>(null);
 const [loading,setLoading]=useState(false),[error,setError]=useState('');
 const serial=useRef(0),live=useRef(true);
 useEffect(()=>{live.current=true;return()=>{live.current=false;serial.current++;};},[]);
 async function load(cursor:Cursor|null=null){
  const seq=++serial.current;
  setLoading(true);setError('');
  try{
   const params=new URLSearchParams({limit:'20'});
   if(cursor){params.set('beforeAt',cursor.beforeAt);params.set('beforeId',cursor.beforeId);}
   const response=await fetch('/api/platform/subscription-plan-requests?'+params,{
    credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json','x-ozzyl-client':'1'}});
   if(!response.ok)throw Error('UNAVAILABLE_'+response.status);
   const data:unknown=await response.json();
   if(!obj(data)||!Array.isArray(data.items)||data.items.length>20||
    data.paymentVerified!==false||data.subscriptionChanged!==false||
    data.commissionAccrued!==false||typeof data.hasNext!=='boolean')throw Error('INVALID_ADMIN_QUEUE');
   const received=data.items.map(v=>platformUnpaidPlanRow.parse(v));
   const raw=data.nextCursor;
   let cursorNext:Cursor|null=null;
   if(data.hasNext){
    if(!obj(raw)||typeof raw.beforeAt!=='string'||typeof raw.beforeId!=='string'||
       !uuid.test(raw.beforeId)||!Number.isFinite(Date.parse(raw.beforeAt))||
       received.length===0||raw.beforeId!==received.at(-1)?.requestId||
       raw.beforeAt!==received.at(-1)?.createdAt)throw Error('INVALID_PAGE_CURSOR');
    cursorNext={beforeAt:raw.beforeAt,beforeId:raw.beforeId};
   }else if(raw!==null)throw Error('INVALID_PAGE_CURSOR');
   if(!live.current||seq!==serial.current)return;
   setRows(old=>cursor?[...old,...received.filter(x=>!old.some(z=>z.requestId===x.requestId))]:received);
   setNext(cursorNext);
  }catch{
   if(live.current&&seq===serial.current){
    setRows([]);setNext(null);setError(bn?
      'অনুরোধের তালিকা যাচাই হয়নি। আবার রিফ্রেশ করুন।':
      'Unable to verify requests. Refresh to retry.');
   }
  }finally{if(live.current&&seq===serial.current)setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 return <section className="panel com01-admin-plan-requests" aria-label={bn?'অপরিশোধিত প্যাকেজ অনুরোধ':'Unpaid subscription plan requests'}>
  <div className="com01-admin-plan-heading">
   <div><h2>{bn?'প্যাকেজ পরিবর্তনের অনুরোধ':'Subscription plan requests'}</h2>
    <p>{bn?'শুধু রেকর্ড দেখার জন্য। এখানে কোনো পেমেন্ট, রিনিউয়াল বা কমিশন অনুমোদিত হয় না।':
      'Read-only review. Requests do not verify payment, renew subscriptions, or accrue commissions.'}</p></div>
   <button type="button" className="secondary" onClick={()=>void load()} disabled={loading}>
    {bn?'রিফ্রেশ':'Refresh'}</button>
  </div>
  {error&&<p role="alert" className="com01-plan-queue-error">{error}</p>}
  {loading&&<p role="status">{bn?'তালিকা যাচাই হচ্ছে…':'Verifying requests…'}</p>}
  {!loading&&!error&&rows.length===0&&<p>{bn?'কোনো প্যাকেজ অনুরোধ পাওয়া যায়নি।':'No plan requests yet.'}</p>}
  {rows.length>0&&<div className="com01-admin-plan-list">{rows.map(row=><article key={row.requestId} className="com01-admin-plan-item">
   <div><strong>{row.shopName}</strong><small>{row.shopId}</small></div>
   <div><b>{row.planId}</b> · {number(row.billingMonths)} {bn?'মাস':'months'} · v{row.planVersion}</div>
   <div><strong>{money(row.amountMinor)}</strong> · {bn?'অপরিশোধিত আবেদন':'Unpaid request'}</div>
   <small>{new Date(row.createdAt).toLocaleString(bn?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</small>
  </article>)}</div>}
  {next&&<button type="button" className="secondary" onClick={()=>void load(next)} disabled={loading}>
   {bn?'আরও দেখুন':'Load more'}</button>}
 </section>;
}
