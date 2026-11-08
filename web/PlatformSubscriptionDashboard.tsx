import React,{useEffect,useMemo,useRef,useState} from 'react';
import {CalendarClock,CheckCircle2,ChevronLeft,ChevronRight,Clock3,History,
  Search,ShieldCheck,Store,RefreshCw,AlertTriangle,X,Save,ArrowRight,Users} from 'lucide-react';
import './platform.css';
import {PlatformSettingsCard,ShopAccessDialog} from './PlatformControls.js';
import {PlatformGoogleConfig} from './PlatformGoogleConfig.js';

type ShopStatus='TRIAL'|'ACTIVE'|'EXPIRING'|'EXPIRED'|'ONGOING'|'DISABLED';
type Shop={id:string;slug:string;name:string;ownerEmail:string;activeUntil:string;createdAt:string;status:ShopStatus;
  trialDaysGranted:number;subscriptionMode:'FIXED'|'ONGOING';subscriptionKind:'TRIAL'|'MANAGED';
  subscriptionDisabledAt:string|null;lastLoginAt:string|null};
type Overview={total:number;active:number;expiringSoon:number;expired:number;newLast30Days:number;trial:number;ongoing:number;disabled:number};
type ShopListing={shops:Shop[];total:number;page:number;limit:number;pages:number;hasNext:boolean;nextCursor:string|null};
type Event={id:string;old_until:string;new_until:string;days_added:number;reason:string;created_at:string;actor_name:string};
type Filter='ALL'|'TRIAL'|'ACTIVE'|'EXPIRING'|'EXPIRED'|'ONGOING'|'DISABLED';
const defaultSummary:Overview={total:0,active:0,expiringSoon:0,expired:0,newLast30Days:0,trial:0,ongoing:0,disabled:0};
const banglaDate=(v:string)=>new Date(v).toLocaleDateString('bn-BD',
  {timeZone:'Asia/Dhaka',year:'numeric',month:'short',day:'numeric'});
const daysLeft=(v:string)=>Math.ceil((new Date(v).getTime()-Date.now())/86400000);
const plural=(n:number)=>new Intl.NumberFormat('bn-BD').format(n);
async function platformApi<T>(path:string,init:RequestInit={}):Promise<T>{
  const response=await fetch('/api/platform'+path,{
    ...init,credentials:'same-origin',cache:'no-store',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',...(init.headers??{})}
  });
  const data=await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!response.ok)throw new Error(data.message||'সার্ভারে সমস্যা হয়েছে');
  return data as T;
}
function Status({shop}:{shop:Shop}){
  return <span className={'platform-status platform-'+shop.status.toLowerCase()}>
    {shop.status==='EXPIRED'?'মেয়াদ শেষ':shop.status==='EXPIRING'?'শিগগির শেষ':
      shop.status==='ONGOING'?'চলমান':shop.status==='DISABLED'?'বন্ধ':shop.status==='TRIAL'?'ফ্রি ট্রায়াল':'সক্রিয়'}
  </span>;
}
function Metric({label,value,description,icon,accent}:{label:string;value:number;description:string;icon:React.ReactNode;accent?:string}){
  return <div className={'platform-metric '+(accent??'')}>
    <div><small>{label}</small><span>{icon}</span></div>
    <strong>{plural(value)}</strong><p>{description}</p>
  </div>;
}
export function PlatformSubscriptionDashboard(){
  const [overview,setOverview]=useState<Overview>(defaultSummary);
  const [shops,setShops]=useState<Shop[]>([]);
  const [query,setQuery]=useState('');
  const [submitted,setSubmitted]=useState('');
  const [filter,setFilter]=useState<Filter>('ALL');
  const [page,setPage]=useState(1);
  const [pageCursors,setPageCursors]=useState<Record<number,string>>({});
  const [hasNext,setHasNext]=useState(false);
  const [total,setTotal]=useState(0);
  const [pages,setPages]=useState(1);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [renewShop,setRenewShop]=useState<Shop|null>(null);
  const [historyShop,setHistoryShop]=useState<Shop|null>(null);
  const [manageShop,setManageShop]=useState<Shop|null>(null);
  const [events,setEvents]=useState<Event[]>([]);
  const [policyEvents,setPolicyEvents]=useState<{id:string;old_mode:string;new_mode:string;old_disabled:boolean;new_disabled:boolean;reason:string;created_at:string;actor_name:string}[]>([]);
  const [historyLoading,setHistoryLoading]=useState(false);
  const [days,setDays]=useState('30');
  const [reason,setReason]=useState('');
  const [acknowledged,setAcknowledged]=useState(false);
  const [busy,setBusy]=useState(false);
  const requestNumber=useRef(0);
  const pending=useRef<{shopId:string;key:string;body:{days:number;reason:string}}|null>(null);
  const daysNumber=Number(days);
  const validDays=Number.isInteger(daysNumber)&&daysNumber>=1&&daysNumber<=365;
  const validReason=reason.trim().length>=8&&reason.trim().length<=300;
  const estimatedExpiry=useMemo(()=>{
    if(!renewShop||!validDays)return null;
    return new Date(Math.max(Date.now(),new Date(renewShop.activeUntil).getTime())+daysNumber*86400000);
  },[renewShop,days,validDays]);
  async function loadOverview(){
    try{setOverview(await platformApi<Overview>('/overview'));}catch(e){setError((e as Error).message);}
  }
  async function loadShops(){
    const seq=++requestNumber.current;
    setLoading(true);setError('');
    const params=new URLSearchParams({search:submitted,status:filter,page:String(page),limit:'20'});
    if(page>1&&pageCursors[page])params.set('cursor',pageCursors[page]);
    try{
      const result=await platformApi<ShopListing>('/shops?'+params);
      if(seq===requestNumber.current){
        setShops(result.shops);setTotal(result.total);setPages(result.pages);setHasNext(result.hasNext);
        if(result.nextCursor)setPageCursors(current=>({...current,[page+1]:result.nextCursor!}));
      }
    }catch(e){if(seq===requestNumber.current)setError((e as Error).message);}
    finally{if(seq===requestNumber.current)setLoading(false);}
  }
  useEffect(()=>{void loadOverview();},[]);
  useEffect(()=>{void loadShops();},[submitted,filter,page]);
  function refresh(){void Promise.all([loadOverview(),loadShops()]);}
  function applyFilter(value:Filter){setPage(1);setPageCursors({});setFilter(value);}
  async function openHistory(shop:Shop){
    setHistoryShop(shop);setHistoryLoading(true);setEvents([]);setPolicyEvents([]);setError('');
    try{
      const result=await platformApi<{events:Event[];policyEvents:typeof policyEvents}>('/shops/'+shop.id+'/subscription/history');
      setEvents(result.events);setPolicyEvents(result.policyEvents);
    }catch(e){setError((e as Error).message);}
    finally{setHistoryLoading(false);}
  }
  function openRenew(shop:Shop){
    setRenewShop(shop);setDays('30');setReason('');setAcknowledged(false);
    setSuccess('');setError('');pending.current=null;
  }
  function closeRenew(){
    if(busy)return;
    if(pending.current){
      setError('আগের অনুরোধের ফল নিশ্চিত নয়। একই তথ্য দিয়ে আবার চেষ্টা করুন।');
      return;
    }
    setRenewShop(null);
  }
  async function submitRenew(e:React.FormEvent){
    e.preventDefault();
    if(!renewShop||!validDays||!validReason||!acknowledged||busy)return;
    const body={days:daysNumber,reason:reason.trim()};
    const prev=pending.current;
    if(prev&&(prev.shopId!==renewShop.id||JSON.stringify(prev.body)!==JSON.stringify(body))){
      setError('আগের অনুরোধটি আগে যাচাই করুন।');return;
    }
    const operation=prev??{shopId:renewShop.id,key:crypto.randomUUID(),body};
    pending.current=operation;setBusy(true);setError('');setSuccess('');
    try{
      const result=await platformApi<{shopId:string;activeUntil:string;replayed:boolean}>(
        '/shops/'+renewShop.id+'/subscription/extend',{
          method:'POST',headers:{'idempotency-key':operation.key},body:JSON.stringify(operation.body)
        });
      pending.current=null;
      setRenewShop(null);
      setSuccess((result.replayed?'আগের অনুরোধ নিশ্চিত হয়েছে। ':'মেয়াদ বাড়ানো হয়েছে। ')+
        'নতুন মেয়াদ: '+banglaDate(result.activeUntil));
      await Promise.all([loadOverview(),loadShops()]);
    }catch(err){setError((err as Error).message+' — একই অনুরোধ পুনরায় চেষ্টা করতে পারবেন।');}
    finally{setBusy(false);}
  }
  const label=(status:Filter)=>({
    ALL:'সব',TRIAL:'ট্রায়াল',ACTIVE:'সক্রিয়',EXPIRING:'শেষের পথে',
    EXPIRED:'মেয়াদ শেষ',ONGOING:'চলমান',DISABLED:'বন্ধ'
  })[status];
  const usedDays=(value:string)=>Math.max(0,Math.floor((Date.now()-new Date(value).getTime())/86400000));
  return <section className="platform-workspace">
    <div className="platform-heading">
      <div>
        <div className="platform-eyebrow"><ShieldCheck size={16}/> PLATFORM MANAGEMENT</div>
        <h1>প্ল্যাটফর্ম অ্যাডমিন</h1>
        <p>সকল দোকান, ট্রায়াল, চলমান অ্যাক্সেস, মেয়াদ ও পেমেন্ট-পরবর্তী অনুমোদন—এক জায়গায়।</p>
      </div>
      <button className="secondary" onClick={refresh} disabled={loading}><RefreshCw size={16}/> রিফ্রেশ</button>
    </div>
    {error&&<div role="alert" className="alert error">{error}
      {!pending.current&&<button type="button" onClick={()=>setError('')}>বন্ধ</button>}</div>}
    {success&&<div className="alert success" role="status">{success}<button type="button" onClick={()=>setSuccess('')}>বন্ধ</button></div>}
    <div className="platform-metric-grid">
      <Metric label="মোট দোকান" value={overview.total} description="নিবন্ধিত সকল দোকান" icon={<Store size={19}/>}/>
      <Metric label="ফ্রি ট্রায়াল" value={overview.trial} description="এখনও ট্রায়ালে আছে" icon={<CalendarClock size={19}/>}/>
      <Metric label="চলমান" value={overview.ongoing} description="Admin বন্ধ না করা পর্যন্ত" icon={<CheckCircle2 size={19}/>} accent="platform-metric-active"/>
      <Metric label="৭ দিনের মধ্যে শেষ" value={overview.expiringSoon} description="যোগাযোগের অগ্রাধিকার" icon={<Clock3 size={19}/>} accent="platform-metric-soon"/>
      <Metric label="মেয়াদ শেষ" value={overview.expired} description="নতুন বিল বন্ধ" icon={<AlertTriangle size={19}/>} accent="platform-metric-expired"/>
      <Metric label="Admin বন্ধ করেছেন" value={overview.disabled} description="ম্যানুয়ালি বন্ধ" icon={<ShieldCheck size={19}/>} accent="platform-metric-expired"/>
    </div>
    <PlatformSettingsCard onSaved={refresh}/>
    <PlatformGoogleConfig/>
    <div className="platform-content-head">
      <div><h2>দোকানের সাবস্ক্রিপশন</h2><p>গত ৩০ দিনে নতুন দোকান: {plural(overview.newLast30Days)}টি</p></div>
      <span className="platform-count">{plural(total)}টি দোকান</span>
    </div>
    <div className="platform-toolbar">
      <form onSubmit={e=>{e.preventDefault();setPage(1);setPageCursors({});setSubmitted(query.trim());}} className="platform-search">
        <Search size={18}/>
        <input aria-label="দোকান খুঁজুন" maxLength={100} placeholder="দোকানের নাম, স্লাগ বা মালিকের ইমেইল" value={query} onChange={e=>setQuery(e.target.value)}/>
        <button className="primary" type="submit">খুঁজুন</button>
      </form>
      <div className="platform-filter" role="group" aria-label="সাবস্ক্রিপশন ফিল্টার">
        {(['ALL','TRIAL','ACTIVE','EXPIRING','EXPIRED','ONGOING','DISABLED'] as const).map(s=>
          <button key={s} className={filter===s?'selected':''} onClick={()=>applyFilter(s)} aria-pressed={filter===s}>{label(s)}</button>)}
      </div>
    </div>
    <section className="panel platform-list" aria-label="দোকানের সাবস্ক্রিপশন তালিকা">
      <div className="platform-table-scroll"><table className="platform-table">
        <thead><tr><th>দোকান</th><th>মালিক / সর্বশেষ লগইন</th><th>ব্যবহারের সময়</th><th>অবস্থা</th><th>মেয়াদ / নির্দেশনা</th><th>ব্যবস্থা</th></tr></thead>
        <tbody>
          {shops.map(s=><tr key={s.id}>
            <td><strong>{s.name}</strong><small>{s.slug}</small></td>
            <td className="platform-email">{s.ownerEmail}<small>সর্বশেষ লগইন: {s.lastLoginAt?banglaDate(s.lastLoginAt):'নেই'}</small></td>
             <td><strong>{plural(usedDays(s.createdAt))} দিন</strong><small>শুরু: {banglaDate(s.createdAt)}</small><small>ট্রায়াল: {plural(s.trialDaysGranted)} দিন</small></td>
            <td><Status shop={s}/></td>
            <td><b>{s.subscriptionMode==='ONGOING'&&!s.subscriptionDisabledAt?'চলমান':banglaDate(s.activeUntil)}</b>
               <small>{s.subscriptionDisabledAt?'Admin বন্ধ করেছেন':s.subscriptionMode==='ONGOING'?'ম্যানুয়ালি বন্ধ না করা পর্যন্ত':
               daysLeft(s.activeUntil)>0?plural(daysLeft(s.activeUntil))+' দিন বাকি':'মেয়াদ শেষ'}</small></td>
            <td><div className="platform-row-actions">
              <button className="platform-action" onClick={()=>openHistory(s)} aria-label={s.name+' হিস্টরি'}><History size={15}/> হিস্টরি</button>
              <button className="platform-action platform-action-primary" disabled={s.subscriptionMode==='ONGOING'} onClick={()=>openRenew(s)} aria-label={s.name+' মেয়াদ বাড়ান'}><CalendarClock size={15}/> মেয়াদ বাড়ান</button>
               <button className="platform-action" onClick={()=>setManageShop(s)} aria-label={s.name+' অ্যাক্সেস সেটিংস'}><ShieldCheck size={15}/> অ্যাক্সেস</button>
            </div></td>
          </tr>)}
          {!loading&&!shops.length&&<tr><td colSpan={6} className="nothing">এই ফিল্টারে কোনো দোকান পাওয়া যায়নি।</td></tr>}
          {loading&&<tr><td colSpan={6} className="nothing">দোকানের তথ্য লোড হচ্ছে…</td></tr>}
        </tbody>
      </table></div>
      <div className="platform-mobile-cards">
        {shops.map(s=><article key={s.id} className="platform-shop-card">
          <div className="platform-shop-card-top"><div><strong>{s.name}</strong><small>{s.ownerEmail}</small></div><Status shop={s}/></div>
          <div className="platform-shop-facts"><span>ব্যবহার করছেন <b>{plural(usedDays(s.createdAt))} দিন</b></span>
            <span>ট্রায়াল <b>{plural(s.trialDaysGranted)} দিন</b></span>
            <span>{s.subscriptionMode==='ONGOING'?'চলমান':daysLeft(s.activeUntil)>0?plural(daysLeft(s.activeUntil))+' দিন বাকি':'মেয়াদ শেষ'}</span></div>
          <div className="platform-row-actions">
            <button className="platform-action platform-action-primary" disabled={s.subscriptionMode==='ONGOING'} onClick={()=>openRenew(s)}><CalendarClock size={15}/> মেয়াদ বাড়ান</button>
            <button className="platform-action" onClick={()=>setManageShop(s)}><ShieldCheck size={15}/> অ্যাক্সেস</button>
            <button className="platform-action" onClick={()=>openHistory(s)}><History size={15}/> হিস্টরি</button>
          </div>
        </article>)}
        {!loading&&!shops.length&&<p className="platform-empty-history">এই ফিল্টারে কোনো দোকান নেই।</p>}
      </div>
      <div className="platform-list-footer">
        <span>পৃষ্ঠা {plural(page)} / {plural(pages)} · মোট {plural(total)}টি</span>
        <div><button className="secondary" disabled={page===1||loading} onClick={()=>setPage(p=>Math.max(1,p-1))}><ChevronLeft size={16}/> আগের</button>
          <button className="secondary" disabled={!hasNext||!pageCursors[page+1]||loading} onClick={()=>setPage(p=>p+1)}>পরের <ChevronRight size={16}/></button></div>
      </div>
    </section>
    <p className="platform-legal">মেয়াদ বাড়ানো মানে পেমেন্ট স্বয়ংক্রিয়ভাবে যাচাই হওয়া নয়। শুধুমাত্র অনুমোদিত এবং যাচাইকৃত অনুরোধেই Renewal করুন। এই স্ক্রিনে দোকানের বিক্রির তথ্য প্রদর্শন করা হয় না।</p>
    {renewShop&&<div className="modal-wrap" role="dialog" aria-modal="true" aria-label="সাবস্ক্রিপশন মেয়াদ বাড়ান"><div className="modal platform-dialog">
      <div className="modalhead"><h2>সাবস্ক্রিপশন মেয়াদ বাড়ান</h2><button className="icon-btn" disabled={busy} onClick={closeRenew} aria-label="বন্ধ"><X/></button></div>
      <div className="platform-dialog-shop"><Store size={21}/><div><strong>{renewShop.name}</strong><small>{renewShop.ownerEmail}</small></div></div>
      <form onSubmit={e=>void submitRenew(e)} className="platform-renew-form">
        {error&&<div className="alert error" role="alert">{error}</div>}
        <label>বর্তমান মেয়াদ<div className="platform-value">{banglaDate(renewShop.activeUntil)}</div></label>
        <label>কত দিন বাড়াবেন?<input aria-label="Renewal দিন" type="number" min={1} max={365} step={1} required value={days} disabled={busy||!!pending.current} onChange={e=>setDays(e.target.value)}/></label>
        <label>অনুমোদনের কারণ / পেমেন্ট রেফারেন্স<textarea aria-label="Renewal কারণ" rows={3} minLength={8} maxLength={300} required placeholder="যেমন: ম্যানুয়ালি নিশ্চিত করা পেমেন্ট রেফারেন্স" value={reason} disabled={busy||!!pending.current} onChange={e=>setReason(e.target.value)}/></label>
        <div className="platform-renew-preview"><span>নতুন সম্ভাব্য মেয়াদ</span><strong>{estimatedExpiry?banglaDate(estimatedExpiry.toISOString()):'দিন নির্বাচন করুন'}</strong></div>
        <label className="platform-approval"><input type="checkbox" checked={acknowledged} disabled={busy||!!pending.current} onChange={e=>setAcknowledged(e.target.checked)}/> এই Renewal অনুমোদিত এবং প্রয়োজনীয় তথ্য যাচাই করেছি।</label>
        <p className="platform-legal">সাবমিট করলে স্থায়ী Audit Record তৈরি হবে। একই অনুরোধ Retry করলে মেয়াদ আবার বাড়বে না।</p>
        <div className="modal-actions"><button type="button" className="secondary" disabled={busy||!!pending.current} onClick={closeRenew}>বাতিল</button>
          <button type="submit" className="primary" disabled={busy||!validDays||!validReason||!acknowledged}>
            <Save size={17}/>{busy?'সংরক্ষণ হচ্ছে…':pending.current?'আগের অনুরোধ আবার চেষ্টা করুন':'মেয়াদ নিশ্চিত করুন'}</button></div>
      </form>
    </div></div>}
    {historyShop&&<div className="modal-wrap" role="dialog" aria-modal="true" aria-label="সাবস্ক্রিপশন হিস্টরি"><div className="modal platform-dialog platform-history-dialog">
      <div className="modalhead"><h2>Renewal History</h2><button className="icon-btn" onClick={()=>setHistoryShop(null)} aria-label="বন্ধ"><X/></button></div>
      <div className="platform-dialog-shop"><History size={20}/><div><strong>{historyShop.name}</strong><small>সর্বশেষ ১০০টি মেয়াদ পরিবর্তন</small></div></div>
      {historyLoading?<p>হিস্টরি লোড হচ্ছে…</p>:events.length===0?<p className="platform-empty-history">এখনো Renewal History নেই।</p>:
      <div className="platform-history-list">{events.map(ev=><article key={ev.id} className="platform-history-event">
        <div><strong>+{plural(ev.days_added)} দিন</strong><small>{banglaDate(ev.created_at)}</small></div>
        <p>{ev.reason}</p><small>আগে {banglaDate(ev.old_until)} → পরে {banglaDate(ev.new_until)}</small>
        <small>অনুমোদন করেছেন: {ev.actor_name}</small>
      </article>)}</div>}
      {!historyLoading&&policyEvents.length>0&&<div className="platform-policy-history">
        <h3>অ্যাক্সেস পরিবর্তনের ইতিহাস</h3>
        <div className="platform-history-list">{policyEvents.map(ev=><article key={ev.id} className="platform-history-event">
          <div><strong>{ev.new_disabled?'বন্ধ করা হয়েছে':ev.new_mode==='ONGOING'?'চলমান অ্যাক্সেস':'নির্দিষ্ট মেয়াদ'}</strong><small>{banglaDate(ev.created_at)}</small></div>
          <p>{ev.reason}</p><small>{ev.old_mode} → {ev.new_mode} · Admin: {ev.actor_name}</small>
        </article>)}</div>
      </div>}
    </div></div>}
    {manageShop&&<ShopAccessDialog shop={manageShop} onClose={()=>setManageShop(null)}
      onSaved={()=>{setSuccess(manageShop.name+'-এর অ্যাক্সেস আপডেট হয়েছে।');refresh();}}/>}
  </section>;
}
