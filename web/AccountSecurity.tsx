import React,{useEffect,useState} from 'react';
import {ShieldCheck,KeyRound,Mail,CheckCircle2} from 'lucide-react';
import {GoogleIdentityButton} from './GoogleIdentityButton.js';
import './google-auth.css';
import {useLanguage} from './i18n.js';

export type SecurityUser={id:string;name:string;email:string;hasPassword:boolean;googleConnected:boolean};
export function AccountSecurity({user,onChanged}:{user:SecurityUser;onChanged:()=>Promise<void>}){
  const {t}=useLanguage();
  const [googleClientId,setGoogleClientId]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState(''),[error,setError]=useState('');
  useEffect(()=>{
    let alive=true;
    void fetch('/api/public-config',{cache:'no-store'}).then(r=>r.json()).then(data=>{
      if(alive&&typeof data.googleClientId==='string')setGoogleClientId(data.googleClientId);
    }).catch(()=>undefined);
    return ()=>{alive=false};
  },[]);
  async function requestPassword(){
    if(busy)return;
    setBusy(true);setError('');setMessage('');
    try{
      const response=await fetch('/api/auth/password-reset/request',{
        method:'POST',credentials:'same-origin',
        headers:{'content-type':'application/json','x-ozzyl-client':'1'},
        body:JSON.stringify({email:user.email})
      });
      const result=await response.json();
      if(!response.ok)throw Error(result.message||t('security.emailFailed'));
      setMessage(t('security.resetRequested'));
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function linkGoogle(assertion:string){
    if(busy)return;
    setBusy(true);setError('');setMessage('');
    try{
      const response=await fetch('/api/auth/google/link',{method:'POST',credentials:'same-origin',
        headers:{'content-type':'application/json','x-ozzyl-client':'1'},
        body:JSON.stringify({credential:assertion})});
      const result=await response.json();
      if(!response.ok)throw Error(result.message||t('security.linkFailed'));
      setMessage(t('security.connected'));
      await onChanged();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <section className="account-security account-security-settings" aria-label={t('security.title')}>
    <h3 className="account-security-heading"><ShieldCheck size={18}/> {t('security.title')}</h3>
    <div className="account-security-body">
      <p className="account-security-email">{user.email}</p>
      <div className="account-security-methods">
        <span><KeyRound size={16}/>{t(user.hasPassword?'security.passwordYes':'security.passwordNo')}</span>
        <span><CheckCircle2 size={16}/>{t(user.googleConnected?'security.googleYes':'security.googleNo')}</span>
      </div>
      {!user.hasPassword&&user.googleConnected&&<div className="account-security-action">
        <p>{t('security.googleHelp')}</p>
        <button type="button" className="secondary" disabled={busy} onClick={()=>void requestPassword()}><Mail size={16}/> {t('security.addPassword')}</button>
      </div>}
      {!user.googleConnected&&googleClientId&&<div className="account-security-action">
        <p>{t('security.connectHelp')}</p>
        <GoogleIdentityButton clientId={googleClientId} onCredential={value=>{void linkGoogle(value)}}/>
      </div>}
      {user.hasPassword&&<p className="account-security-help">{t('security.passwordHelp')}</p>}
      {message&&<p className="platform-success" role="status">{message}</p>}
      {error&&<p className="alert error" role="alert">{error}</p>}
    </div>
  </section>;
}
