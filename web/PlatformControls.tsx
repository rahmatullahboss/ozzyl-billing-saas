import React,{useEffect,useRef,useState} from 'react';
import {CalendarDays,CheckCircle2,Clock3,Mail,Settings2,ShieldAlert,ShieldCheck,Save,X} from 'lucide-react';
import './platform-controls.css';

export type AccessShop={
  id:string;name:string;ownerEmail:string;activeUntil:string;
  subscriptionMode:'FIXED'|'ONGOING';subscriptionDisabledAt:string|null;
};
type Settings={trialDays:number;billingContactEmail:string;updatedAt?:string};
async function manageApi<T>(path:string,options:RequestInit={}):Promise<T>{
  const response=await fetch('/api/platform'+path,{...options,credentials:'same-origin',cache:'no-store',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',...(options.headers||{})}});
  const result=await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!response.ok)throw new Error(result.message||'অনুরোধ সফল হয়নি');
  return result as T;
}
const date=(value:string)=>new Date(value).toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric'});
const validEmail=(value:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export function PlatformSettingsCard({onSaved}:{onSaved:()=>void}){
  const [initial,setInitial]=useState<Settings|null>(null);
  const [days,setDays]=useState('15');
  const [contact,setContact]=useState('contact@ozzyl.com');
  const [reason,setReason]=useState('');
  const [approved,setApproved]=useState(false);
  const [editing,setEditing]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const pending=useRef<{key:string;body:{trialDays:number;billingContactEmail:string;reason:string}}|null>(null);
  useEffect(()=>{
    let alive=true;
    void manageApi<Settings>('/settings').then(x=>{if(alive){setInitial(x);setDays(String(x.trialDays));setContact(x.billingContactEmail);}})
      .catch(e=>{if(alive)setError((e as Error).message)});
    return ()=>{alive=false};
  },[]);
  const n=Number(days),valid=Number.isInteger(n)&&n>=1&&n<=90&&validEmail(contact)&&reason.trim().length>=8&&approved;
  async function save(e:React.FormEvent){
    e.preventDefault();if(!valid||busy)return;
    const body={trialDays:n,billingContactEmail:contact.trim().toLowerCase(),reason:reason.trim()};
    const previous=pending.current;
    if(previous&&JSON.stringify(previous.body)!==JSON.stringify(body)){setError('আগের অনুরোধের ফল নিশ্চিত করতে একই তথ্য দিয়ে আবার চেষ্টা করুন।');return;}
    const operation=previous??{key:crypto.randomUUID(),body};
    pending.current=operation;setBusy(true);setError('');setNotice('');
    try{
      const saved=await manageApi<Settings>('/settings',{method:'PUT',headers:{'idempotency-key':operation.key},body:JSON.stringify(operation.body)});
      pending.current=null;setInitial(saved);setDays(String(saved.trialDays));setContact(saved.billingContactEmail);
      setEditing(false);setReason('');setApproved(false);setNotice('সেটিংস সেভ হয়েছে। নতুন সাইনআপ ও Landing Page-এ এখন এই ট্রায়াল দেখা যাবে।');onSaved();
    }catch(e){setError((e as Error).message+' — একই তথ্য দিয়ে পুনরায় চেষ্টা করুন।');}
    finally{setBusy(false);}
  }
  return <section className="platform-settings panel" aria-label="ট্রায়াল ও যোগাযোগ সেটিংস">
    <div className="platform-settings-head">
      <div className="platform-settings-title"><span className="platform-settings-icon"><Settings2 size={19}/></span>
        <div><h2>ট্রায়াল ও যোগাযোগ সেটিংস</h2><p>এখানে পরিবর্তন করলে শুধুমাত্র নতুন দোকানের ট্রায়াল বদলাবে।</p></div>
      </div>
      <button className="secondary" type="button" onClick={()=>{setEditing(x=>!x);setError('');}} disabled={busy||!!pending.current}>
        {editing?'বন্ধ করুন':'সেটিংস বদলান'}</button>
    </div>
    <div className="platform-settings-summary">
      <div><Clock3 size={19}/><span>নতুন দোকানের ফ্রি ট্রায়াল</span><strong>{initial?new Intl.NumberFormat('bn-BD').format(initial.trialDays):'…'} দিন</strong></div>
      <div><Mail size={19}/><span>Payment / Support</span><strong>{initial?.billingContactEmail??'…'}</strong></div>
    </div>
    {notice&&<p className="platform-success" role="status">{notice}</p>}
    {error&&<p className="alert error" role="alert">{error}</p>}
    {editing&&<form className="platform-settings-form" onSubmit={e=>void save(e)}>
      <label>নতুন সাইনআপের ট্রায়াল (১–৯০ দিন)
        <input aria-label="ডিফল্ট ট্রায়াল দিন" type="number" min={1} max={90} step={1} value={days} disabled={busy||!!pending.current} onChange={e=>setDays(e.target.value)}/>
      </label>
      <label>পেমেন্ট ও সাপোর্ট ইমেইল
        <input aria-label="পেমেন্ট যোগাযোগ ইমেইল" type="email" maxLength={254} value={contact} disabled={busy||!!pending.current} onChange={e=>setContact(e.target.value)}/>
      </label>
      <label>পরিবর্তনের কারণ
        <textarea aria-label="সেটিংস পরিবর্তনের কারণ" value={reason} rows={2} minLength={8} maxLength={300} disabled={busy||!!pending.current} onChange={e=>setReason(e.target.value)}/>
      </label>
      <label className="platform-approval"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)} disabled={busy}/> আমি এই পরিবর্তন অনুমোদন করছি।</label>
      <p className="platform-legal">প্রথমবার সাইনআপের পর দোকানের নির্ধারিত মেয়াদ আর এই Global Setting বদলানোর কারণে কমবে না।</p>
      <button type="submit" className="primary" disabled={!valid||busy}><Save size={16}/> {busy?'সেভ হচ্ছে…':'সেটিংস সেভ করুন'}</button>
    </form>}
  </section>;
}

export function ShopAccessDialog({shop,onClose,onSaved}:{shop:AccessShop;onClose:()=>void;onSaved:()=>void}){
  const [mode,setMode]=useState<'FIXED'|'ONGOING'>(shop.subscriptionMode);
  const [disabled,setDisabled]=useState(!!shop.subscriptionDisabledAt);
  const [reason,setReason]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef<{key:string;body:{mode:'FIXED'|'ONGOING';disabled:boolean;reason:string}}|null>(null);
  const expired=new Date(shop.activeUntil).getTime()<=Date.now();
  async function save(e:React.FormEvent){
    e.preventDefault();if(reason.trim().length<8||!confirmed||busy)return;
    const body={mode,disabled,reason:reason.trim()};
    const prev=pending.current;
    if(prev&&JSON.stringify(prev.body)!==JSON.stringify(body)){setError('আগের অনুরোধের ফল নিশ্চিত করতে একই তথ্য ব্যবহার করুন।');return;}
    const operation=prev??{key:crypto.randomUUID(),body};
    pending.current=operation;setBusy(true);setError('');
    try{
      await manageApi('/shops/'+shop.id+'/subscription/policy',{method:'POST',headers:{'idempotency-key':operation.key},body:JSON.stringify(operation.body)});
      pending.current=null;onSaved();onClose();
    }catch(e){setError((e as Error).message+' — একই তথ্য দিয়ে Retry করতে পারবেন।');}
    finally{setBusy(false);}
  }
  return <div className="modal-wrap" role="dialog" aria-modal="true" aria-label="দোকানের অ্যাক্সেস নিয়ন্ত্রণ">
    <div className="modal platform-dialog">
      <div className="modalhead"><h2>দোকানের অ্যাক্সেস</h2><button className="icon-btn" aria-label="বন্ধ" onClick={onClose} disabled={busy||!!pending.current}><X size={21}/></button></div>
      <div className="platform-dialog-shop"><ShieldCheck size={23}/><div><strong>{shop.name}</strong><small>{shop.ownerEmail}</small></div></div>
      <form className="platform-renew-form" onSubmit={e=>void save(e)}>
        <fieldset className="platform-mode-choices"><legend>কীভাবে সাবস্ক্রিপশন চলবে?</legend>
          <label className={mode==='FIXED'?'selected':''}><input type="radio" name="subscription-mode" checked={mode==='FIXED'} disabled={busy||!!pending.current} onChange={()=>setMode('FIXED')}/>
            <span><CalendarDays size={19}/><strong>নির্দিষ্ট মেয়াদ</strong><small>মেয়াদ শেষ হলে নতুন বিল বন্ধ হবে।</small></span></label>
          <label className={mode==='ONGOING'?'selected':''}><input type="radio" name="subscription-mode" checked={mode==='ONGOING'} disabled={busy||!!pending.current} onChange={()=>setMode('ONGOING')}/>
            <span><CheckCircle2 size={19}/><strong>চলমান (Ongoing)</strong><small>Admin বন্ধ না করা পর্যন্ত চলবে। স্বয়ংক্রিয় টাকা কাটবে না।</small></span></label>
        </fieldset>
        <label className="platform-toggle-line"><input aria-label="দোকান সাময়িক বন্ধ" type="checkbox" checked={disabled} disabled={busy||!!pending.current} onChange={e=>setDisabled(e.target.checked)}/>
          <span><strong>{disabled?'অ্যাক্সেস বন্ধ থাকবে':'অ্যাক্সেস চালু থাকবে'}</strong><small>বন্ধ করলে বিল তৈরি ও সেটিংস পরিবর্তন করা যাবে না। পুরোনো রিপোর্ট সংরক্ষিত থাকবে।</small></span></label>
        {mode==='FIXED'&&expired&&!disabled&&<p role="note" className="platform-warning"><ShieldAlert size={16}/> বর্তমান মেয়াদ {date(shop.activeUntil)} শেষ হয়েছে। চালু রাখতে আলাদাভাবে মেয়াদ বাড়াতে হবে।</p>}
        <label>অনুমোদনের কারণ / পেমেন্ট যাচাইয়ের রেফারেন্স
          <textarea aria-label="অ্যাক্সেস পরিবর্তনের কারণ" value={reason} rows={3} minLength={8} maxLength={300} disabled={busy||!!pending.current} onChange={e=>setReason(e.target.value)}/>
        </label>
        <label className="platform-approval"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> আমি এই পরিবর্তন অনুমোদন করছি; পেমেন্ট হলে তা আলাদাভাবে যাচাই করেছি।</label>
        {error&&<p role="alert" className="alert error">{error}</p>}
        <div className="modal-actions"><button type="button" className="secondary" disabled={busy||!!pending.current} onClick={onClose}>বাতিল</button>
          <button type="submit" className="primary" disabled={busy||!confirmed||reason.trim().length<8}><Save size={16}/> {busy?'সেভ হচ্ছে…':'পরিবর্তন নিশ্চিত করুন'}</button></div>
      </form>
    </div>
  </div>;
}
