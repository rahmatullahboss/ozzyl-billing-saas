import React,{useEffect,useState} from 'react';
import {CalendarClock,CheckCircle2,ChevronRight,Clock3,Mail,ShieldAlert} from 'lucide-react';
import './subscription-notice.css';
import {useLanguage} from './i18n.js';

export type SubscribedShop={
  name:string;activeUntil:string;createdAt:string;trialDaysGranted:number;
  subscriptionMode:'FIXED'|'ONGOING';subscriptionKind:'TRIAL'|'MANAGED';
  subscriptionDisabledAt:string|null;
};

export function subscriptionCanBill(shop:SubscribedShop){
  return !shop.subscriptionDisabledAt&&(shop.subscriptionMode==='ONGOING'||new Date(shop.activeUntil).getTime()>Date.now());
}
/** A single-line dashboard shortcut; full details/actions live on the Settings screen. */
export function SubscriptionStatusChip({shop,onOpenSettings}:{shop:SubscribedShop;onOpenSettings:()=>void}){
  const {t,number}=useLanguage();
  const [clock,setClock]=useState(Date.now());
  useEffect(()=>{
    const timer=window.setInterval(()=>setClock(Date.now()),60000);
    const refresh=()=>{if(document.visibilityState==='visible')setClock(Date.now());};
    document.addEventListener('visibilitychange',refresh);
    return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[]);
  const disabled=Boolean(shop.subscriptionDisabledAt);
  const ongoing=shop.subscriptionMode==='ONGOING';
  const remaining=Math.max(0,Math.ceil((new Date(shop.activeUntil).getTime()-clock)/86400000));
  const expired=!ongoing&&remaining===0;
  const warning=!disabled&&!expired&&!ongoing&&remaining<=7;
  const tone=disabled||expired?'expired':warning?'warning':'active';
  const label=disabled?t('subscription.disabled'):expired?t('subscription.expired'):ongoing?t('subscription.ongoing'):
    t(shop.subscriptionKind==='TRIAL'?'subscription.trialRemaining':'subscription.termRemaining')+' '+number(remaining)+' '+t('subscription.daysLeft');
  const Icon=disabled||expired?ShieldAlert:warning?Clock3:CheckCircle2;
  return <button type="button" className={'dashboard-subscription-chip subscription-chip-'+tone}
    aria-label={t('subscription.status')+': '+label+'. '+t('subscription.showDetails')} onClick={onOpenSettings}>
    <Icon size={16} aria-hidden="true"/><span>{label}</span><ChevronRight size={15} aria-hidden="true"/>
  </button>;
}
export function SubscriptionNotice({shop}:{shop:SubscribedShop}){
  const {t,number,language}=useLanguage();
  const formatDate=(value:string)=>new Date(value).toLocaleDateString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'long',year:'numeric'});
  const [clock,setClock]=useState(Date.now());
  const [contact,setContact]=useState('contact@ozzyl.com');
  useEffect(()=>{
    const timer=window.setInterval(()=>setClock(Date.now()),60000);
    const refresh=()=>{if(document.visibilityState==='visible')setClock(Date.now());};
    document.addEventListener('visibilitychange',refresh);
    return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[]);
  useEffect(()=>{
    let alive=true;
    void fetch('/api/public-config',{cache:'no-store'}).then(r=>r.json()).then(x=>{
      if(alive&&typeof x.billingContactEmail==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.billingContactEmail))setContact(x.billingContactEmail);
    }).catch(()=>undefined);
    return ()=>{alive=false;};
  },[]);
  const until=new Date(shop.activeUntil).getTime();
  const remaining=Math.max(0,Math.ceil((until-clock)/86400000));
  const used=Math.max(0,Math.floor((clock-new Date(shop.createdAt).getTime())/86400000));
  const disabled=!!shop.subscriptionDisabledAt,ongoing=shop.subscriptionMode==='ONGOING';
  const expired=!ongoing&&until<=clock;
  const urgent=!disabled&&!ongoing&&!expired&&remaining<=7;
  const tone=(disabled||expired)?'expired':urgent?'warning':ongoing?'ongoing':'trial';
  const title=t(disabled?'subscription.titleDisabled':ongoing?'subscription.titleOngoing':expired?(shop.subscriptionKind==='TRIAL'?'subscription.titleTrialExpired':'subscription.titleExpired'):urgent?(shop.subscriptionKind==='TRIAL'?'subscription.titleTrialEnding':'subscription.titleEnding'):shop.subscriptionKind==='TRIAL'?'subscription.titleTrialActive':'subscription.titleActive');
  const details=disabled?t('subscription.descDisabled'):ongoing?t('subscription.descOngoing'):expired?t('subscription.descExpired'):
    `${number(remaining)} ${t('subscription.daysLeft')} · ${t('subscription.ends')} ${formatDate(shop.activeUntil)} · ${t('subscription.used')} ${number(used)} ${t('subscription.days')}`;
  const Icon=disabled||expired?ShieldAlert:ongoing?CheckCircle2:urgent?Clock3:CalendarClock;
  return <section className={'subscription-notice subscription-'+tone} role={disabled||expired||urgent?'alert':'status'} aria-label={t('subscription.status')}>
    <span className="subscription-icon"><Icon size={23}/></span>
    <div className="subscription-copy"><strong>{title}</strong><p>{details}</p>
      {!disabled&&!ongoing&&!expired&&shop.subscriptionKind==='TRIAL'&&
        <span className="subscription-progress" role="progressbar" aria-label={t('subscription.trialProgress')} aria-valuenow={Math.min(100,Math.round((used/Math.max(1,shop.trialDaysGranted))*100))} aria-valuemin={0} aria-valuemax={100}>
          <i style={{width:Math.min(100,Math.round((used/Math.max(1,shop.trialDaysGranted))*100))+'%'}}/>
        </span>}
    </div>
    {(disabled||expired||urgent)&&<a className="subscription-contact" href={'mailto:'+contact+'?subject='+encodeURIComponent('Ozzyl Billing subscription — '+shop.name)}>
      <Mail size={17}/> {t('subscription.contact')}
    </a>}
  </section>;
}
