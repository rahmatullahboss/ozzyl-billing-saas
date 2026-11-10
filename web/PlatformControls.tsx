import React,{useEffect,useRef,useState} from 'react';
import {CalendarDays,CheckCircle2,Clock3,Mail,Settings2,ShieldAlert,ShieldCheck,Save,X} from 'lucide-react';
import './platform-controls.css';
import {useLanguage,getStoredLanguage} from './i18n.js';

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
const date=(value:string)=>new Date(value).toLocaleDateString(getStoredLanguage()==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric'});
const validEmail=(value:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export function PlatformSettingsCard({onSaved}:{onSaved:()=>void}){
  const {t,number}=useLanguage();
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
    if(previous&&JSON.stringify(previous.body)!==JSON.stringify(body)){setError(t('pctl.retrySame'));return;}
    const operation=previous??{key:crypto.randomUUID(),body};
    pending.current=operation;setBusy(true);setError('');setNotice('');
    try{
      const saved=await manageApi<Settings>('/settings',{method:'PUT',headers:{'idempotency-key':operation.key},body:JSON.stringify(operation.body)});
      pending.current=null;setInitial(saved);setDays(String(saved.trialDays));setContact(saved.billingContactEmail);
      setEditing(false);setReason('');setApproved(false);setNotice(t('pctl.saved'));onSaved();
    }catch(e){setError((e as Error).message+' — '+t('pctl.retryNotice'));}
    finally{setBusy(false);}
  }
  return <section className="platform-settings panel" aria-label={t('pctl.settings')}>
    <div className="platform-settings-head">
      <div className="platform-settings-title"><span className="platform-settings-icon"><Settings2 size={19}/></span>
        <div><h2>{t('pctl.settings')}</h2><p>{t('pctl.settingsDesc')}</p></div>
      </div>
      <button className="secondary" type="button" onClick={()=>{setEditing(x=>!x);setError('');}} disabled={busy||!!pending.current}>
        {t(editing?'pctl.close':'pctl.edit')}</button>
    </div>
    <div className="platform-settings-summary">
      <div><Clock3 size={19}/><span>{t('pctl.freeTrial')}</span><strong>{initial?number(initial.trialDays):'…'} {t('pctl.days')}</strong></div>
      <div><Mail size={19}/><span>{t('pctl.support')}</span><strong>{initial?.billingContactEmail??'…'}</strong></div>
    </div>
    {notice&&<p className="platform-success" role="status">{notice}</p>}
    {error&&<p className="alert error" role="alert">{error}</p>}
    {editing&&<form className="platform-settings-form" onSubmit={e=>void save(e)}>
      <label>{t('pctl.trialDays')}
        <input aria-label={t('pctl.trialInput')} type="number" min={1} max={90} step={1} value={days} disabled={busy||!!pending.current} onChange={e=>setDays(e.target.value)}/>
      </label>
      <label>{t('pctl.email')}
        <input aria-label={t('pctl.emailInput')} type="email" maxLength={254} value={contact} disabled={busy||!!pending.current} onChange={e=>setContact(e.target.value)}/>
      </label>
      <label>{t('pctl.reason')}
        <textarea aria-label={t('pctl.reasonInput')} value={reason} rows={2} minLength={8} maxLength={300} disabled={busy||!!pending.current} onChange={e=>setReason(e.target.value)}/>
      </label>
      <label className="platform-approval"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)} disabled={busy}/> {t('pctl.approve')}</label>
      <p className="platform-legal">{t('pctl.noRetroactive')}</p>
      <button type="submit" className="primary" disabled={!valid||busy}><Save size={16}/> {t(busy?'pctl.saving':'pctl.save')}</button>
    </form>}
  </section>;
}

export function ShopAccessDialog({shop,onClose,onSaved}:{shop:AccessShop;onClose:()=>void;onSaved:()=>void}){
  const {t}=useLanguage();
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
    if(prev&&JSON.stringify(prev.body)!==JSON.stringify(body)){setError(t('pctl.retrySame'));return;}
    const operation=prev??{key:crypto.randomUUID(),body};
    pending.current=operation;setBusy(true);setError('');
    try{
      await manageApi('/shops/'+shop.id+'/subscription/policy',{method:'POST',headers:{'idempotency-key':operation.key},body:JSON.stringify(operation.body)});
      pending.current=null;onSaved();onClose();
    }catch(e){setError((e as Error).message+' — '+t('pctl.retryNotice'));}
    finally{setBusy(false);}
  }
  return <div className="modal-wrap" role="dialog" aria-modal="true" aria-label={t('pctl.accessControl')}>
    <div className="modal platform-dialog">
      <div className="modalhead"><h2>{t('pctl.accessTitle')}</h2><button className="icon-btn" aria-label={t('pctl.close')} onClick={onClose} disabled={busy||!!pending.current}><X size={21}/></button></div>
      <div className="platform-dialog-shop"><ShieldCheck size={23}/><div><strong>{shop.name}</strong><small>{shop.ownerEmail}</small></div></div>
      <form className="platform-renew-form" onSubmit={e=>void save(e)}>
        <fieldset className="platform-mode-choices"><legend>{t('pctl.mode')}</legend>
          <label className={mode==='FIXED'?'selected':''}><input type="radio" name="subscription-mode" checked={mode==='FIXED'} disabled={busy||!!pending.current} onChange={()=>setMode('FIXED')}/>
            <span><CalendarDays size={19}/><strong>{t('pctl.fixed')}</strong><small>{t('pctl.fixedDesc')}</small></span></label>
          <label className={mode==='ONGOING'?'selected':''}><input type="radio" name="subscription-mode" checked={mode==='ONGOING'} disabled={busy||!!pending.current} onChange={()=>setMode('ONGOING')}/>
            <span><CheckCircle2 size={19}/><strong>{t('pctl.ongoing')}</strong><small>{t('pctl.ongoingDesc')}</small></span></label>
        </fieldset>
        <label className="platform-toggle-line"><input aria-label={t('pctl.disable')} type="checkbox" checked={disabled} disabled={busy||!!pending.current} onChange={e=>setDisabled(e.target.checked)}/>
          <span><strong>{t(disabled?'pctl.off':'pctl.on')}</strong><small>{t('pctl.disableDesc')}</small></span></label>
        {mode==='FIXED'&&expired&&!disabled&&<p role="note" className="platform-warning"><ShieldAlert size={16}/> {t('pctl.accessTitle')}: {date(shop.activeUntil)}. {t('pctl.expired')}</p>}
        <label>{t('pctl.accessReason')}
          <textarea aria-label={t('pctl.accessReasonInput')} value={reason} rows={3} minLength={8} maxLength={300} disabled={busy||!!pending.current} onChange={e=>setReason(e.target.value)}/>
        </label>
        <label className="platform-approval"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> {t('pctl.accessApprove')}</label>
        {error&&<p role="alert" className="alert error">{error}</p>}
        <div className="modal-actions"><button type="button" className="secondary" disabled={busy||!!pending.current} onClick={onClose}>{t('pctl.cancel')}</button>
          <button type="submit" className="primary" disabled={busy||!confirmed||reason.trim().length<8}><Save size={16}/> {t(busy?'pctl.saving':'pctl.confirm')}</button></div>
      </form>
    </div>
  </div>;
}
