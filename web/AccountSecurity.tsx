import React,{useEffect,useState} from 'react';
import {ShieldCheck,KeyRound,Mail,CheckCircle2} from 'lucide-react';
import {GoogleIdentityButton} from './GoogleIdentityButton.js';
import './google-auth.css';

export type SecurityUser={id:string;name:string;email:string;hasPassword:boolean;googleConnected:boolean};
export function AccountSecurity({user,onChanged}:{user:SecurityUser;onChanged:()=>Promise<void>}){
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
      if(!response.ok)throw Error(result.message||'ইমেইল পাঠানো যায়নি');
      setMessage('আপনার ইমেইলে পাসওয়ার্ড সেট করার লিংক পাঠানো হয়েছে। সেটি দিয়ে নিজের পাসওয়ার্ড তৈরি করুন।');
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
      if(!response.ok)throw Error(result.message||'Google account যুক্ত করা যায়নি');
      setMessage('Google account যুক্ত হয়েছে। এখন Google অথবা ইমেইল-পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।');
      await onChanged();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <section className="account-security account-security-settings" aria-label="অ্যাকাউন্ট ও লগইন পদ্ধতি">
    <h3 className="account-security-heading"><ShieldCheck size={18}/> অ্যাকাউন্ট ও লগইন পদ্ধতি</h3>
    <div className="account-security-body">
      <p className="account-security-email">{user.email}</p>
      <div className="account-security-methods">
        <span><KeyRound size={16}/>{user.hasPassword?'পাসওয়ার্ড আছে':'পাসওয়ার্ড সেট করা হয়নি'}</span>
        <span><CheckCircle2 size={16}/>{user.googleConnected?'Google account যুক্ত':'Google যুক্ত নেই'}</span>
      </div>
      {!user.hasPassword&&user.googleConnected&&<div className="account-security-action">
        <p>Google ছাড়া লগইন করতে চাইলে নিজের ইমেইলে একটি নিরাপদ লিংক নিয়ে পাসওয়ার্ড তৈরি করুন।</p>
        <button type="button" className="secondary" disabled={busy} onClick={()=>void requestPassword()}><Mail size={16}/> পাসওয়ার্ড যোগ করুন</button>
      </div>}
      {!user.googleConnected&&googleClientId&&<div className="account-security-action">
        <p>আপনার বিদ্যমান অ্যাকাউন্টে একই ইমেইলের Google account যুক্ত করুন।</p>
        <GoogleIdentityButton clientId={googleClientId} onCredential={value=>{void linkGoogle(value)}}/>
      </div>}
      {user.hasPassword&&<p className="account-security-help">Google ব্যবহার করা না গেলে আপনার ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।</p>}
      {message&&<p className="platform-success" role="status">{message}</p>}
      {error&&<p className="alert error" role="alert">{error}</p>}
    </div>
  </section>;
}
