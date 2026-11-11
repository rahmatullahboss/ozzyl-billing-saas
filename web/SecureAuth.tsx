import React,{useEffect,useState} from 'react';
import {PasswordField} from './PasswordField.js';
import {GoogleIdentityButton} from './GoogleIdentityButton.js';
import {CheckCircle2} from 'lucide-react';

type Mode='login'|'register'|'google-shop'|'forgot'|'pending'|'invite'|'reset'|'verifying';
async function call(endpoint:string,body:unknown){
  const r=await fetch('/api/auth/'+endpoint,{method:'POST',credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(body)});
  const response=await r.json().catch(()=>({message:'সার্ভার পাওয়া যায়নি'}));
  if(!r.ok){const err=new Error(response.message||'অনুরোধ ব্যর্থ') as Error & {code?:string};err.code=response.code;throw err;}
  return response;
}
export function SecureAuth({done}:{done:()=>Promise<void>}){
  const [mode,setMode]=useState<Mode>(()=>window.location.pathname==='/signup'?'register':'login');
  const [canSignup,setCanSignup]=useState(false),[trialDays,setTrialDays]=useState(15);
  const [googleClientId,setGoogleClientId]=useState('');
  const [googleAssertion,setGoogleAssertion]=useState('');
  const [pendingKind,setPendingKind]=useState<'verify'|'reset'>('verify');
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[repeat,setRepeat]=useState('');
  const [displayName,setName]=useState(''),[shopName,setShopName]=useState('');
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
      const body={credential:assertion,...(mode==='register'&&shopName.trim()?{shopName:shopName.trim()}: {})};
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
      if((mode==='invite'||mode==='reset')&&password!==repeat)throw new Error('পাসওয়ার্ড দুটি মেলেনি');
      if(mode==='login'){await call('login',{email,password});await done();}
      if(mode==='google-shop'){
        if(!googleAssertion)throw new Error('Google verification সেশন নেই। আবার Google দিয়ে শুরু করুন');
        const result=await call('google',{credential:googleAssertion,shopName});
        if(result.requiresVerification){setEmail(result.email);setPendingKind('verify');go('pending');}
        else await done();
      }
      if(mode==='register'){await call('register',{email,password,displayName,shopName});setPendingKind('verify');go('pending');}
      if(mode==='forgot'){await call('password-reset/request',{email});setPendingKind('reset');go('pending');}
      if(mode==='invite'){await call('invitation/accept',{token,password});await done();}
      if(mode==='reset'){await call('password-reset/confirm',{token,password});go('login');setNotice('পাসওয়ার্ড পরিবর্তন হয়েছে। নতুন পাসওয়ার্ড দিয়ে লগইন করুন।');}
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function resend(){
    setBusy(true);setError('');
    try{await call('resend-verification',{email});setNotice('অ্যাকাউন্ট থাকলে ইমেইল পাঠানো হবে।');}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  const pending=mode==='pending'||mode==='verifying';
  const tokenMode=mode==='invite'||mode==='reset';
  const title=mode==='login'?'লগইন করুন':mode==='register'?'নতুন দোকান তৈরি করুন':
    mode==='google-shop'?'Google দিয়ে দোকান তৈরি':
    mode==='forgot'?'পাসওয়ার্ড পুনরুদ্ধার':mode==='pending'?'ইমেইল দেখুন':
    mode==='invite'?'কর্মচারীর আমন্ত্রণ':mode==='reset'?'পাসওয়ার্ড পরিবর্তন':'যাচাই হচ্ছে';
  return <div className="auth-page">
    <aside className="auth-side"><div className="auth-brand"><img className="ozzyl-brand-icon" src="/branding/ozzyl-icon.svg" width="42" height="42" alt="" /> OZZYL BILLING</div>
      <div><div className="eyebrow">SIMPLE · SMART · SECURE</div><h1>বিলিং এবার<br/>আরও <em>সহজ।</em></h1>
        <p>দ্রুত বিল তৈরি করুন, বিক্রির হিসাব রাখুন, ব্যবসার নিয়ন্ত্রণ নিজের হাতে রাখুন।</p><p>{new Intl.NumberFormat('bn-BD').format(trialDays)} দিনের বিনামূল্যে ট্রায়াল · Owner ও Cashier আলাদা অ্যাক্সেস · কোনো Inventory জটিলতা নেই</p></div>
      <div className="auth-footer">© Ozzyl Billing</div></aside>
    <main className="auth-main"><div className="auth-box">
      <div className="auth-mobile-brand"><img src="/branding/ozzyl-wordmark.svg" width="200" height="50" alt="Ozzyl Billing" /></div><div className="eyebrow">SECURE ACCOUNT</div>
      <h2>{title}</h2>
      <p>{pending?'ইমেইলে পাঠানো লিংকটি খুলুন।':tokenMode?'নতুন পাসওয়ার্ড নিজের হাতে সেট করুন।':mode==='google-shop'?'আপনার Google পরিচয় যাচাই হয়েছে। দোকান তৈরি করতে আর মাত্র একটি ধাপ বাকি।':'ইমেইল যাচাই করে আপনার দোকানের বিলিং শুরু করুন।'}</p>
      {error&&<div role="alert" className="alert error">{error}</div>}
      {notice&&<div role="status" className="alert success">{notice}</div>}
      {mode==='google-shop'&&<div className="google-signup-confirmation" role="status">
        <CheckCircle2 size={22} aria-hidden="true"/>
        <div><strong>Google যাচাই সফল!</strong><p>পরবর্তী ধাপ (২/২): আপনার দোকানের নাম লিখে নিচের বাটনে চাপুন।</p></div>
      </div>}
      {!pending&&<form onSubmit={submit}>
        {mode==='google-shop'&&<label>দোকানের নাম<input required minLength={2} maxLength={100} value={shopName} onChange={e=>setShopName(e.target.value)}/></label>}
        {mode==='register'&&<><label>নাম<input required value={displayName} onChange={e=>setName(e.target.value)}/></label>
          <label>দোকানের নাম<input required value={shopName} onChange={e=>setShopName(e.target.value)}/></label></>}
        {!tokenMode&&mode!=='google-shop'&&<label>ইমেইল<input required type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>}
        {mode!=='forgot'&&mode!=='google-shop'&&<PasswordField key={'password-'+mode} id="account-password" label={tokenMode?'নতুন পাসওয়ার্ড':'পাসওয়ার্ড'}
          minLength={tokenMode?10:8} value={password} onChange={setPassword}/>}
        {tokenMode&&<PasswordField key={'confirm-'+mode} id="confirm-password" label="পাসওয়ার্ড নিশ্চিত করুন"  minLength={10}
          value={repeat} onChange={setRepeat}/>}
        <button className="primary auth-submit" disabled={busy}>{busy?'অপেক্ষা করুন…':mode==='register'||mode==='google-shop'?'দোকান তৈরি করুন':
          mode==='login'?'লগইন':mode==='forgot'?'নির্দেশনা পাঠান':mode==='invite'?'আমন্ত্রণ গ্রহণ করুন':'পাসওয়ার্ড পরিবর্তন করুন'}</button>
      </form>}
      {(mode==='login'||mode==='register')&&googleClientId&&<GoogleIdentityButton key={mode} clientId={googleClientId} onCredential={value=>{void onGoogle(value);}}/>}
      {mode==='pending'&&pendingKind==='verify'&&<button className="secondary" onClick={resend} disabled={busy}>যাচাইয়ের ইমেইল আবার পাঠান</button>}
      <div className="auth-followups">{mode==='login'&&<>{canSignup&&<button className="auth-toggle" onClick={()=>go('register')}>নতুন দোকান খুলুন</button>}
        <button className="auth-toggle" onClick={()=>go('forgot')}>পাসওয়ার্ড ভুলে গেছেন?</button>
        <a className="auth-toggle" href="/invoice-maker">লগইন ছাড়া ফ্রি Invoice Maker</a>
        <button className="auth-toggle" onClick={resend} disabled={busy||!email}>যাচাইয়ের ইমেইল আবার পাঠান</button></>}
      {mode!=='login'&&<button className="auth-toggle" onClick={()=>go('login')}>লগইন পেজে ফিরুন</button>}</div>
      <div className="auth-disclaimer">Ozzyl Billing · সহজ ও নিরাপদ বিলিং · <a href="/">হোমে ফিরুন</a></div>
    </div></main>
  </div>;
}
