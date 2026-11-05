import React,{useEffect,useState} from 'react';
import {CalendarClock,CheckCircle2,Clock3,Mail,ShieldAlert} from 'lucide-react';
import './subscription-notice.css';

export type SubscribedShop={
  name:string;activeUntil:string;createdAt:string;trialDaysGranted:number;
  subscriptionMode:'FIXED'|'ONGOING';subscriptionKind:'TRIAL'|'MANAGED';
  subscriptionDisabledAt:string|null;
};
const bn=(n:number)=>new Intl.NumberFormat('bn-BD').format(n);
const formatDate=(value:string)=>new Date(value).toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'long',year:'numeric'});
export function subscriptionCanBill(shop:SubscribedShop){
  return !shop.subscriptionDisabledAt&&(shop.subscriptionMode==='ONGOING'||new Date(shop.activeUntil).getTime()>Date.now());
}
export function SubscriptionNotice({shop}:{shop:SubscribedShop}){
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
  const title=disabled?'দোকানের অ্যাক্সেস সাময়িক বন্ধ':
    ongoing?'আপনার সাবস্ক্রিপশন চলমান':
    expired?(shop.subscriptionKind==='TRIAL'?'আপনার ফ্রি ট্রায়াল শেষ হয়েছে':'আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হয়েছে'):
    urgent?(shop.subscriptionKind==='TRIAL'?'ট্রায়াল শেষ হতে যাচ্ছে':'সাবস্ক্রিপশন শেষ হতে যাচ্ছে'):
    shop.subscriptionKind==='TRIAL'?'ফ্রি ট্রায়াল চলছে':'সাবস্ক্রিপশন সক্রিয়';
  const details=disabled?'Admin আবার চালু না করা পর্যন্ত নতুন বিল তৈরি করা যাবে না। পুরোনো তথ্য নিরাপদ আছে।':
    ongoing?'Admin বন্ধ না করা পর্যন্ত বিলিং চালু থাকবে। এটি স্বয়ংক্রিয় পেমেন্ট কাটার ব্যবস্থা নয়।':
    expired?'নতুন বিল তৈরি বন্ধ আছে। সাবস্ক্রিপশন চালু করতে পেমেন্ট/অনুমোদনের জন্য Admin-এর সঙ্গে যোগাযোগ করুন।':
    `${bn(remaining)} দিন বাকি · শেষ হবে ${formatDate(shop.activeUntil)} · ব্যবহার করছেন ${bn(used)} দিন`;
  const Icon=disabled||expired?ShieldAlert:ongoing?CheckCircle2:urgent?Clock3:CalendarClock;
  return <section className={'subscription-notice subscription-'+tone} role={disabled||expired||urgent?'alert':'status'} aria-label="সাবস্ক্রিপশন অবস্থা">
    <span className="subscription-icon"><Icon size={23}/></span>
    <div className="subscription-copy"><strong>{title}</strong><p>{details}</p>
      {!disabled&&!ongoing&&!expired&&shop.subscriptionKind==='TRIAL'&&
        <span className="subscription-progress" role="progressbar" aria-label="ট্রায়ালের ব্যবহৃত সময়" aria-valuenow={Math.min(100,Math.round((used/Math.max(1,shop.trialDaysGranted))*100))} aria-valuemin={0} aria-valuemax={100}>
          <i style={{width:Math.min(100,Math.round((used/Math.max(1,shop.trialDaysGranted))*100))+'%'}}/>
        </span>}
    </div>
    {(disabled||expired||urgent)&&<a className="subscription-contact" href={'mailto:'+contact+'?subject='+encodeURIComponent('Ozzyl Billing subscription — '+shop.name)}>
      <Mail size={17}/> Admin-এর সঙ্গে যোগাযোগ
    </a>}
  </section>;
}
