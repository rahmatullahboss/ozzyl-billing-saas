import React,{useEffect,useState} from 'react';
import {PasswordField} from './PasswordField.js';
import {GoogleIdentityButton} from './GoogleIdentityButton.js';
import {CheckCircle2} from 'lucide-react';
import {useLanguage,getStoredLanguage,translate} from './i18n.js';
import {LanguageSwitcher} from './LanguageSwitcher.js';
import {businessFocuses,businessFocusSchema,type BusinessFocus} from '../shared/business-focus-contract.js';
import {businessFocusNames} from './retail/business-focus-names.js';

type Mode='login'|'register'|'google-shop'|'forgot'|'pending'|'invite'|'reset'|'verifying';
async function call(endpoint:string,body:unknown){
  const r=await fetch('/api/auth/'+endpoint,{method:'POST',credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(body)});
  const response=await r.json().catch(()=>({message:translate('auth.noServer',getStoredLanguage())}));
  if(!r.ok){const err=new Error(response.message||translate('auth.failed',getStoredLanguage())) as Error & {code?:string};err.code=response.code;throw err;}
  return response;
}
export function SecureAuth({done}:{done:()=>Promise<void>}){
  const {t,language,number}=useLanguage();
  const [mode,setMode]=useState<Mode>(()=>window.location.pathname==='/signup'?'register':'login');
  const [canSignup,setCanSignup]=useState(false),[trialDays,setTrialDays]=useState(15);
  const [googleClientId,setGoogleClientId]=useState('');
  const [googleAssertion,setGoogleAssertion]=useState('');
  const [pendingKind,setPendingKind]=useState<'verify'|'reset'>('verify');
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[repeat,setRepeat]=useState('');
  const [displayName,setName]=useState(''),[shopName,setShopName]=useState('');
  const [businessFocus,setBusinessFocus]=useState<BusinessFocus>('GENERAL');
  const [token,setToken]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true;
    void fetch('/api/public-config').then(r=>r.json()).then(data=>{if(active){setCanSignup(data.signupAvailable===true);if(Number.isInteger(data.trialDays)&&data.trialDays>=1&&data.trialDays<=90)setTrialDays(data.trialDays);if(typeof data.googleClientId==='string')setGoogleClientId(data.googleClientId);}}).catch(()=>undefined);
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    const onHash=()=>{
      const hash=window.location.hash.slice(1);
      if(hash==='signup'){
        window.history.replaceState(null,'',window.location.pathname+window.location.search);
        setMode('register');
        return;
      }
      const match=/^(verify|invite|reset)=([A-Za-z0-9_-]{43})$/.exec(hash);
      if(!match)return;
      window.history.replaceState(null,'',window.location.pathname+window.location.search);
      const action=match[1];
      setToken(match[2]);
      if(action==='verify'){
        setMode('verifying');
        void call('verify-email',{token:match[2]}).then(()=>done())
          .catch((e:Error)=>{setMode('login');setError(e.message)});
      }else setMode(action as Mode);
    };
    window.addEventListener('hashchange',onHash);
    onHash();
    return ()=>window.removeEventListener('hashchange',onHash);
  },[done]);
  const go=(next:Mode)=>{setMode(next);setError('');setPassword('');setRepeat('');setGoogleAssertion('');};
  async function onGoogle(assertion:string){
    if(busy)return;
    setError('');setNotice('');setBusy(true);
    try{
      const body={credential:assertion,...(mode==='register'&&shopName.trim()?{shopName:shopName.trim(),businessFocus}: {})};
      const result=await call('google',body);
      if(result.requiresVerification){setEmail(result.email);setPendingKind('verify');go('pending');}
      else await done();
    }catch(e){
      const issue=e as Error & {code?:string};
      if(issue.code==='SHOP_NAME_REQUIRED'){
        setGoogleAssertion(assertion);
        setMode('google-shop');
        setError('');
        setNotice('');
      }else setError(issue.message);
    }finally{setBusy(false);}
  }
  async function submit(e:React.FormEvent){
    e.preventDefault();setError('');setNotice('');setBusy(true);
    try{
      if((mode==='invite'||mode==='reset')&&password!==repeat)throw new Error(t('auth.mismatch'));
      if(mode==='login'){await call('login',{email,password});await done();}
      if(mode==='google-shop'){
        if(!googleAssertion)throw new Error(t('auth.noGoogle'));
        const result=await call('google',{credential:googleAssertion,shopName,businessFocus});
        if(result.requiresVerification){setEmail(result.email);setPendingKind('verify');go('pending');}
        else await done();
      }
      if(mode==='register'){await call('register',{email,password,displayName,shopName,businessFocus});setPendingKind('verify');go('pending');}
      if(mode==='forgot'){await call('password-reset/request',{email});setPendingKind('reset');go('pending');}
      if(mode==='invite'){await call('invitation/accept',{token,password});await done();}
      if(mode==='reset'){await call('password-reset/confirm',{token,password});go('login');setNotice(t('auth.passwordChanged'));}
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function resend(){
    setBusy(true);setError('');
    try{await call('resend-verification',{email});setNotice(t('auth.emailIfExists'));}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  const pending=mode==='pending'||mode==='verifying';
  const tokenMode=mode==='invite'||mode==='reset';
  const title=t(mode==='login'?'app.authLogin':mode==='register'?'app.authSignup':mode==='google-shop'?'auth.googleShop':mode==='forgot'?'auth.forgot':mode==='pending'?'auth.pending':mode==='invite'?'auth.invite':mode==='reset'?'auth.reset':'auth.verifying');
  return <div className="auth-page">
    <aside className="auth-side"><div className="auth-brand"><img className="ozzyl-wordmark" src="/branding/ozzyl-wordmark.svg" width="180" height="45" alt="Ozzyl Billing" /></div>
      <div><div className="eyebrow">SIMPLE · SMART · SECURE</div><h1>{t('app.authHero')}<br/><em>{t('app.authEasy')}</em></h1>
        <p>{t('app.authDescription')}</p><p>{number(trialDays)} {t('auth.trialDays')} · {t('auth.separate')}</p></div>
      <div className="auth-footer">© Ozzyl Billing</div></aside>
    <main className="auth-main"><div className="auth-box">
      <div className="auth-mobile-brand"><img src="/branding/ozzyl-wordmark.svg" width="200" height="50" alt="Ozzyl Billing" /></div><div className="eyebrow">{t('auth.secure')}</div><LanguageSwitcher compact/>
      <h2>{title}</h2>
      <p>{t(pending?'auth.pendingHelp':tokenMode?'auth.tokenHelp':mode==='google-shop'?'auth.googleHelp':'auth.verifyHelp')}</p>
      {error&&<div role="alert" className="alert error">{error}</div>}
      {notice&&<div role="status" className="alert success">{notice}</div>}
      {mode==='google-shop'&&<div className="google-signup-confirmation" role="status">
        <CheckCircle2 size={22} aria-hidden="true"/>
        <div><strong>{t('auth.googleVerified')}</strong><p>{t('auth.googleNext')}</p></div>
      </div>}
      {!pending&&<form onSubmit={submit}>
        {mode==='google-shop'&&<label>{t('app.authShopName')}<input required minLength={2} maxLength={100} value={shopName} onChange={e=>setShopName(e.target.value)}/></label>}
        {mode==='register'&&<><label>{t('common.name')}<input required value={displayName} onChange={e=>setName(e.target.value)}/></label>
          <label>{t('app.authShopName')}<input required value={shopName} onChange={e=>setShopName(e.target.value)}/></label></>}
        {(mode==='register'||mode==='google-shop')&&<div className="auth-business-focus">
          <label htmlFor="auth-business-focus">{language==='bn'?'দোকানের ধরন':'Business type'}</label>
          <select id="auth-business-focus" name="businessFocus" value={businessFocus}
            onChange={e=>setBusinessFocus(businessFocusSchema.parse(e.currentTarget.value))}
            aria-describedby="auth-business-focus-help">
            {businessFocuses.map(f=><option key={f} value={f}>{businessFocusNames[f][language==='bn'?0:1]}</option>)}
          </select>
          <small id="auth-business-focus-help">{language==='bn'
            ?'মেনু ও সেটআপ গাইড সাজাতে ব্যবহৃত হবে। নতুন বিলিং, স্টক, ফার্মেসি বা কিচেনের অনুমতি চালু করবে না।'
            :'Organizes menus and setup guidance only. It does not enable billing, stock, pharmacy or kitchen permissions.'}</small>
        </div>}
        {!tokenMode&&mode!=='google-shop'&&<label>{t('common.email')}<input required type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>}
        {mode!=='forgot'&&mode!=='google-shop'&&<PasswordField key={'password-'+mode} id="account-password" label={t(tokenMode?'auth.newPassword':'auth.password')}
          minLength={tokenMode?10:8} value={password} onChange={setPassword}/>}
        {tokenMode&&<PasswordField key={'confirm-'+mode} id="confirm-password" label={t('auth.confirmPassword')}  minLength={10}
          value={repeat} onChange={setRepeat}/>}
        <button className="primary auth-submit" disabled={busy}>{t(busy?'app.authWait':mode==='register'||mode==='google-shop'?'app.authSignupAction':mode==='login'?'app.authLoginAction':mode==='forgot'?'auth.sendInstructions':mode==='invite'?'auth.acceptInvite':'auth.changePassword')}</button>
      </form>}
      {(mode==='login'||mode==='register')&&googleClientId&&<GoogleIdentityButton key={mode} clientId={googleClientId} onCredential={value=>{void onGoogle(value);}}/>}
      {mode==='pending'&&pendingKind==='verify'&&<button className="secondary" onClick={resend} disabled={busy}>{t('auth.resendVerification')}</button>}
      <div className="auth-followups">{mode==='login'&&<>{canSignup&&<button className="auth-toggle" onClick={()=>go('register')}>{t('auth.openShop')}</button>}
        <button className="auth-toggle" onClick={()=>go('forgot')}>{t('auth.forgotPrompt')}</button>
        <button className="auth-toggle" onClick={resend} disabled={busy||!email}>{t('auth.resendVerification')}</button></>}
      {mode!=='login'&&<button className="auth-toggle" onClick={()=>go('login')}>{t('auth.backToLogin')}</button>}</div>
      <div className="auth-disclaimer">Ozzyl Billing · {t('auth.tagline')} · <a href="/">{t('auth.home')}</a></div>
    </div></main>
  </div>;
}
