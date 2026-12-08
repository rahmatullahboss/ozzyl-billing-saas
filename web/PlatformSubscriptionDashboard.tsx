import React,{useEffect,useMemo,useRef,useState} from 'react';
import {CalendarClock,CheckCircle2,ChevronLeft,ChevronRight,Clock3,History,
  Search,ShieldCheck,Store,RefreshCw,AlertTriangle,X,Save,ArrowRight,Users} from 'lucide-react';
import './platform.css';
import {PlatformSettingsCard,ShopAccessDialog} from './PlatformControls.js';
import {SubscriptionPlanSettingsCard} from './SubscriptionPlanSettingsCard.js';
import {PlatformUnpaidPlanQueue} from './PlatformUnpaidPlanQueue.js';
import {PlatformRenewalEvidencePanel} from './PlatformRenewalEvidencePanel.js';
import {PlatformManualReceiptLinkPanel} from './PlatformManualReceiptLinkPanel.js';
import {PlatformGoogleConfig} from './PlatformGoogleConfig.js';
import {useLanguage,getStoredLanguage,translate} from './i18n.js';

type ShopStatus='TRIAL'|'ACTIVE'|'EXPIRING'|'EXPIRED'|'ONGOING'|'DISABLED';
type Shop={id:string;slug:string;name:string;ownerEmail:string;activeUntil:string;createdAt:string;status:ShopStatus;
  trialDaysGranted:number;subscriptionMode:'FIXED'|'ONGOING';subscriptionKind:'TRIAL'|'MANAGED';
  subscriptionDisabledAt:string|null;lastLoginAt:string|null};
type Overview={total:number;active:number;expiringSoon:number;expired:number;newLast30Days:number;trial:number;ongoing:number;disabled:number};
type ShopListing={shops:Shop[];total:number;page:number;limit:number;pages:number;hasNext:boolean;nextCursor:string|null};
type Event={id:string;old_until:string;new_until:string;days_added:number;reason:string;created_at:string;actor_name:string};
type Filter='ALL'|'TRIAL'|'ACTIVE'|'EXPIRING'|'EXPIRED'|'ONGOING'|'DISABLED';
const defaultSummary:Overview={total:0,active:0,expiringSoon:0,expired:0,newLast30Days:0,trial:0,ongoing:0,disabled:0};
const banglaDate=(v:string)=>new Date(v).toLocaleDateString(getStoredLanguage()==='bn'?'bn-BD':'en-BD',
  {timeZone:'Asia/Dhaka',year:'numeric',month:'short',day:'numeric'});
const daysLeft=(v:string)=>Math.ceil((new Date(v).getTime()-Date.now())/86400000);
const plural=(n:number)=>new Intl.NumberFormat(getStoredLanguage()==='bn'?'bn-BD':'en-BD').format(n);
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
  const {t}=useLanguage();
  return <span className={'platform-status platform-'+shop.status.toLowerCase()}>
    {t(shop.status==='EXPIRED'?'platform.expired':shop.status==='EXPIRING'?'platform.expiringSoon':shop.status==='ONGOING'?'platform.ongoing':shop.status==='DISABLED'?'platform.disabled':shop.status==='TRIAL'?'platform.freeTrial':'platform.active')}
  </span>;
}
function Metric({label,value,description,icon,accent}:{label:string;value:number;description:string;icon:React.ReactNode;accent?:string}){
  return <div className={'platform-metric '+(accent??'')}>
    <div><small>{label}</small><span>{icon}</span></div>
    <strong>{plural(value)}</strong><p>{description}</p>
  </div>;
}
export function PlatformSubscriptionDashboard(){
  const {t,number}=useLanguage();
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
      setError(t('platform.uncertain'));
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
      setError(t('platform.checkPrevious'));return;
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
      setSuccess(t(result.replayed?'platform.replayed':'platform.renewSaved')+' '+t('platform.newUntil')+': '+banglaDate(result.activeUntil));
      await Promise.all([loadOverview(),loadShops()]);
    }catch(err){setError((err as Error).message+' — '+t('platform.retryNotice'));}
    finally{setBusy(false);}
  }
  const label=(status:Filter)=>t(({ALL:'platform.all',TRIAL:'platform.trial',ACTIVE:'platform.active',EXPIRING:'platform.expiring',EXPIRED:'platform.expired',ONGOING:'platform.ongoing',DISABLED:'platform.disabled'} as const)[status]);
  const usedDays=(value:string)=>Math.max(0,Math.floor((Date.now()-new Date(value).getTime())/86400000));
  return <section className="platform-workspace">
    <div className="platform-heading">
      <div>
        <div className="platform-eyebrow"><ShieldCheck size={16}/> {t('platform.eyebrow')}</div>
        <h1>{t('platform.title')}</h1>
        <p>{t('platform.desc')}</p>
      </div>
      <button className="secondary" onClick={refresh} disabled={loading}><RefreshCw size={16}/> {t('common.refresh')}</button>
    </div>
    {error&&<div role="alert" className="alert error">{error}
      {!pending.current&&<button type="button" onClick={()=>setError('')}>{t('platform.close')}</button>}</div>}
    {success&&<div className="alert success" role="status">{success}<button type="button" onClick={()=>setSuccess('')}>{t('platform.close')}</button></div>}
    <div className="platform-metric-grid">
      <Metric label={t('platform.totalShops')} value={overview.total} description={t('platform.registered')} icon={<Store size={19}/>}/>
      <Metric label={t('platform.freeTrial')} value={overview.trial} description={t('platform.inTrial')} icon={<CalendarClock size={19}/>}/>
      <Metric label={t('platform.ongoing')} value={overview.ongoing} description={t('platform.untilAdmin')} icon={<CheckCircle2 size={19}/>} accent="platform-metric-active"/>
      <Metric label={t('platform.expiring7')} value={overview.expiringSoon} description={t('platform.contactPriority')} icon={<Clock3 size={19}/>} accent="platform-metric-soon"/>
      <Metric label={t('platform.expired')} value={overview.expired} description={t('platform.noBills')} icon={<AlertTriangle size={19}/>} accent="platform-metric-expired"/>
      <Metric label={t('platform.adminDisabled')} value={overview.disabled} description={t('platform.manually')} icon={<ShieldCheck size={19}/>} accent="platform-metric-expired"/>
    </div>
    <PlatformSettingsCard onSaved={refresh}/>
    <SubscriptionPlanSettingsCard/>
    <PlatformUnpaidPlanQueue/>
    <PlatformRenewalEvidencePanel/>
    <PlatformManualReceiptLinkPanel/>
    <PlatformGoogleConfig/>
    <div className="platform-content-head">
      <div><h2>{t('platform.shopSubscriptions')}</h2><p>{t('platform.newLast30')}: {plural(overview.newLast30Days)}</p></div>
      <span className="platform-count">{plural(total)} {t('platform.shops')}</span>
    </div>
    <div className="platform-toolbar">
      <form onSubmit={e=>{e.preventDefault();setPage(1);setPageCursors({});setSubmitted(query.trim());}} className="platform-search">
        <Search size={18}/>
        <input aria-label={t('platform.search')} maxLength={100} placeholder={t('platform.searchHint')} value={query} onChange={e=>setQuery(e.target.value)}/>
        <button className="primary" type="submit">{t('platform.searchButton')}</button>
      </form>
      <div className="platform-filter" role="group" aria-label={t('platform.filters')}>
        {(['ALL','TRIAL','ACTIVE','EXPIRING','EXPIRED','ONGOING','DISABLED'] as const).map(s=>
          <button key={s} className={filter===s?'selected':''} onClick={()=>applyFilter(s)} aria-pressed={filter===s}>{label(s)}</button>)}
      </div>
    </div>
    <section className="panel platform-list" aria-label={t('platform.list')}>
      <div className="platform-table-scroll"><table className="platform-table">
        <thead><tr><th>{t('platform.shop')}</th><th>{t('platform.ownerLogin')}</th><th>{t('platform.usage')}</th><th>{t('platform.status')}</th><th>{t('platform.term')}</th><th>{t('platform.actions')}</th></tr></thead>
        <tbody>
          {shops.map(s=><tr key={s.id}>
            <td><strong>{s.name}</strong><small>{s.slug}</small></td>
            <td className="platform-email">{s.ownerEmail}<small>{t('platform.lastLogin')}: {s.lastLoginAt?banglaDate(s.lastLoginAt):t('platform.none')}</small></td>
             <td><strong>{plural(usedDays(s.createdAt))} {t('platform.days')}</strong><small>{t('platform.started')}: {banglaDate(s.createdAt)}</small><small>{t('platform.trialLabel')}: {plural(s.trialDaysGranted)} {t('platform.days')}</small></td>
            <td><Status shop={s}/></td>
            <td><b>{s.subscriptionMode==='ONGOING'&&!s.subscriptionDisabledAt?t('platform.ongoing'):banglaDate(s.activeUntil)}</b>
               <small>{s.subscriptionDisabledAt?t('platform.adminDisabled'):s.subscriptionMode==='ONGOING'?t('platform.manualUntil'):
               daysLeft(s.activeUntil)>0?plural(daysLeft(s.activeUntil))+' '+t('platform.daysLeft'):t('platform.expired')}</small></td>
            <td><div className="platform-row-actions">
              <button className="platform-action" onClick={()=>openHistory(s)} aria-label={s.name+' '+t('platform.history')}><History size={15}/> {t('platform.history')}</button>
              <button className="platform-action platform-action-primary" disabled={s.subscriptionMode==='ONGOING'} onClick={()=>openRenew(s)} aria-label={s.name+' '+t('platform.renew')}><CalendarClock size={15}/> {t('platform.renew')}</button>
               <button className="platform-action" onClick={()=>setManageShop(s)} aria-label={s.name+' '+t('platform.accessSettings')}><ShieldCheck size={15}/> {t('platform.access')}</button>
            </div></td>
          </tr>)}
          {!loading&&!shops.length&&<tr><td colSpan={6} className="nothing">{t('platform.noShops')}</td></tr>}
          {loading&&<tr><td colSpan={6} className="nothing">{t('platform.loading')}</td></tr>}
        </tbody>
      </table></div>
      <div className="platform-mobile-cards">
        {shops.map(s=><article key={s.id} className="platform-shop-card">
          <div className="platform-shop-card-top"><div><strong>{s.name}</strong><small>{s.ownerEmail}</small></div><Status shop={s}/></div>
          <div className="platform-shop-facts"><span>{t('platform.usage')} <b>{plural(usedDays(s.createdAt))} {t('platform.days')}</b></span>
            <span>{t('platform.trialLabel')} <b>{plural(s.trialDaysGranted)} {t('platform.days')}</b></span>
            <span>{s.subscriptionMode==='ONGOING'?t('platform.ongoing'):daysLeft(s.activeUntil)>0?plural(daysLeft(s.activeUntil))+' '+t('platform.daysLeft'):t('platform.expired')}</span></div>
          <div className="platform-row-actions">
            <button className="platform-action platform-action-primary" disabled={s.subscriptionMode==='ONGOING'} onClick={()=>openRenew(s)}><CalendarClock size={15}/> {t('platform.renew')}</button>
            <button className="platform-action" onClick={()=>setManageShop(s)}><ShieldCheck size={15}/> {t('platform.access')}</button>
            <button className="platform-action" onClick={()=>openHistory(s)}><History size={15}/> {t('platform.history')}</button>
          </div>
        </article>)}
        {!loading&&!shops.length&&<p className="platform-empty-history">{t('platform.noShops')}</p>}
      </div>
      <div className="platform-list-footer">
        <span>{t('platform.page')} {plural(page)} / {plural(pages)} · {t('platform.total')} {plural(total)}</span>
        <div><button className="secondary" disabled={page===1||loading} onClick={()=>setPage(p=>Math.max(1,p-1))}><ChevronLeft size={16}/> {t('platform.prev')}</button>
          <button className="secondary" disabled={!hasNext||!pageCursors[page+1]||loading} onClick={()=>setPage(p=>p+1)}>{t('platform.next')} <ChevronRight size={16}/></button></div>
      </div>
    </section>
    <p className="platform-legal">{t('platform.legal')}</p>
    {renewShop&&<div className="modal-wrap" role="dialog" aria-modal="true" aria-label={t('platform.renewTitle')}><div className="modal platform-dialog">
      <div className="modalhead"><h2>{t('platform.renewTitle')}</h2><button className="icon-btn" disabled={busy} onClick={closeRenew} aria-label={t('platform.close')}><X/></button></div>
      <div className="platform-dialog-shop"><Store size={21}/><div><strong>{renewShop.name}</strong><small>{renewShop.ownerEmail}</small></div></div>
      <form onSubmit={e=>void submitRenew(e)} className="platform-renew-form">
        {error&&<div className="alert error" role="alert">{error}</div>}
        <label>{t('platform.currentUntil')}<div className="platform-value">{banglaDate(renewShop.activeUntil)}</div></label>
        <label>{t('platform.howMany')}<input aria-label={t('platform.howMany')} type="number" min={1} max={365} step={1} required value={days} disabled={busy||!!pending.current} onChange={e=>setDays(e.target.value)}/></label>
        <label>{t('platform.reason')}<textarea aria-label={t('platform.reason')} rows={3} minLength={8} maxLength={300} required placeholder={t('platform.reasonHint')} value={reason} disabled={busy||!!pending.current} onChange={e=>setReason(e.target.value)}/></label>
        <div className="platform-renew-preview"><span>{t('platform.estimated')}</span><strong>{estimatedExpiry?banglaDate(estimatedExpiry.toISOString()):t('platform.selectDays')}</strong></div>
        <label className="platform-approval"><input type="checkbox" checked={acknowledged} disabled={busy||!!pending.current} onChange={e=>setAcknowledged(e.target.checked)}/> {t('platform.ack')}</label>
        <p className="platform-legal">{t('platform.renewAudit')}</p>
        <div className="modal-actions"><button type="button" className="secondary" disabled={busy||!!pending.current} onClick={closeRenew}>{t('platform.cancel')}</button>
          <button type="submit" className="primary" disabled={busy||!validDays||!validReason||!acknowledged}>
            <Save size={17}/>{t(busy?'platform.saving':pending.current?'platform.retry':'platform.confirm')}</button></div>
      </form>
    </div></div>}
    {historyShop&&<div className="modal-wrap" role="dialog" aria-modal="true" aria-label={t('platform.historyTitle')}><div className="modal platform-dialog platform-history-dialog">
      <div className="modalhead"><h2>{t('platform.historyTitle')}</h2><button className="icon-btn" onClick={()=>setHistoryShop(null)} aria-label={t('platform.close')}><X/></button></div>
      <div className="platform-dialog-shop"><History size={20}/><div><strong>{historyShop.name}</strong><small>{t('platform.last100')}</small></div></div>
      {historyLoading?<p>{t('platform.historyLoading')}</p>:events.length===0?<p className="platform-empty-history">{t('platform.historyEmpty')}</p>:
      <div className="platform-history-list">{events.map(ev=><article key={ev.id} className="platform-history-event">
        <div><strong>+{plural(ev.days_added)} {t('platform.days')}</strong><small>{banglaDate(ev.created_at)}</small></div>
        <p>{ev.reason}</p><small>{t('platform.before')} {banglaDate(ev.old_until)} → {t('platform.after')} {banglaDate(ev.new_until)}</small>
        <small>{t('platform.approvedBy')}: {ev.actor_name}</small>
      </article>)}</div>}
      {!historyLoading&&policyEvents.length>0&&<div className="platform-policy-history">
        <h3>{t('platform.accessHistory')}</h3>
        <div className="platform-history-list">{policyEvents.map(ev=><article key={ev.id} className="platform-history-event">
          <div><strong>{t(ev.new_disabled?'platform.disabledEvent':ev.new_mode==='ONGOING'?'platform.ongoingEvent':'platform.fixedEvent')}</strong><small>{banglaDate(ev.created_at)}</small></div>
          <p>{ev.reason}</p><small>{ev.old_mode} → {ev.new_mode} · Admin: {ev.actor_name}</small>
        </article>)}</div>
      </div>}
    </div></div>}
    {manageShop&&<ShopAccessDialog shop={manageShop} onClose={()=>setManageShop(null)}
      onSaved={()=>{setSuccess(manageShop.name+' — '+t('platform.accessSaved'));refresh();}}/>}
  </section>;
}
