import React,{useEffect,useRef,useState} from 'react';
import {ShieldCheck,Settings2,Save,ExternalLink} from 'lucide-react';
import './google-auth.css';
import {useLanguage} from './i18n.js';

type GoogleConfig={clientId:string;enabled:boolean};
export function PlatformGoogleConfig(){
  const {t}=useLanguage();
  const [current,setCurrent]=useState<GoogleConfig|null>(null);
  const [editing,setEditing]=useState(false);
  const [value,setValue]=useState('');
  const [reason,setReason]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState(''),[error,setError]=useState('');
  const pending=useRef<{key:string;body:{clientId:string;reason:string}}|null>(null);
  useEffect(()=>{
    let active=true;
    void fetch('/api/platform/google-config',{credentials:'same-origin',cache:'no-store'})
      .then(async response=>{if(!response.ok)throw Error(t('gcfg.loadingError'));return response.json() as Promise<GoogleConfig>;})
      .then(result=>{if(active){setCurrent(result);setValue(result.clientId);}})
      .catch(err=>{if(active)setError((err as Error).message)});
    return ()=>{active=false;};
  },[]);
  const formatOk=value.length===0||(
    value.endsWith('.apps.googleusercontent.com')&&value.length<=255&&
    /^[0-9]+-[a-zA-Z0-9_-]+[.]apps[.]googleusercontent[.]com$/.test(value)
  );
  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(!formatOk||reason.trim().length<8||!confirmed||busy)return;
    const body={clientId:value.trim(),reason:reason.trim()};
    const prior=pending.current;
    if(prior&&JSON.stringify(prior.body)!==JSON.stringify(body)){setError(t('gcfg.retry'));return;}
    const action=prior??{key:crypto.randomUUID(),body};
    pending.current=action;setBusy(true);setError('');setNotice('');
    try{
      const response=await fetch('/api/platform/google-config',{method:'PUT',credentials:'same-origin',headers:{
        'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':action.key},body:JSON.stringify(body)});
      const result=await response.json();
      if(!response.ok)throw Error(result.message||t('gcfg.saveFailed'));
      pending.current=null;
      setCurrent(result);setValue(result.clientId);setEditing(false);setReason('');setConfirmed(false);
      setNotice(t(result.enabled?'gcfg.savedOn':'gcfg.savedOff'));
    }catch(e){setError((e as Error).message+' — '+t('gcfg.retry'));}
    finally{setBusy(false);}
  }
  return <section className="platform-google-config panel" aria-label={t('gcfg.settings')}>
    <div className="platform-settings-head"><div className="platform-settings-title">
      <span className="platform-settings-icon"><ShieldCheck size={19}/></span>
      <div><h2>{t('gcfg.title')}</h2><p>{t('gcfg.desc')}</p></div>
    </div>
      <button type="button" className="secondary" disabled={busy||!!pending.current} onClick={()=>{setEditing(x=>!x);setError('');}}>
        {t(editing?'gcfg.close':'gcfg.configure')}</button>
    </div>
    <div className="platform-google-config-state">
      <span className={'platform-google-pill '+(current?.enabled?'google-on':'google-off')}>{t(current?.enabled?'gcfg.active':'gcfg.inactive')}</span>
      <span>{t(current?.enabled?'gcfg.configured':'gcfg.configureHelp')}</span>
    </div>
    {notice&&<p className="platform-success" role="status">{notice}</p>}
    {error&&<p className="alert error" role="alert">{error}</p>}
    {editing&&<form className="platform-google-form" onSubmit={e=>void submit(e)}>
      <label>Google OAuth Web Client ID
        <input aria-label="Google Web Client ID" value={value} maxLength={255} placeholder={t('gcfg.placeholder')}
          disabled={busy||!!pending.current} onChange={e=>setValue(e.target.value.trim())}/>
      </label>
      {!formatOk&&<p className="google-auth-error">{t('gcfg.validation')}</p>}
      <p>{t('gcfg.originHelp')} <code>https://billing.ozzyl.com</code></p>
      <p><a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener noreferrer">{t('gcfg.console')} <ExternalLink size={13}/></a></p>
      <label>{t('gcfg.reason')}
        <textarea aria-label={t('gcfg.reasonInput')} minLength={8} maxLength={300} rows={2} value={reason} disabled={busy||!!pending.current}
          onChange={e=>setReason(e.target.value)}/>
      </label>
      <label className="platform-approval"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> {t('gcfg.approve')}</label>
      <button type="submit" className="primary" disabled={busy||!formatOk||reason.trim().length<8||!confirmed}>
        <Save size={16}/> {t(busy?'pctl.saving':'gcfg.saveLogin')}</button>
      <p className="platform-legal">{t('gcfg.legal')}</p>
    </form>}
  </section>;
}
