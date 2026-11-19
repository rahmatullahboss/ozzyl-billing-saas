import React,{useEffect,useRef,useState} from 'react';
import {Capacitor,registerPlugin} from '@capacitor/core';
import './google-auth.css';

type GoogleCredential={credential:string};
const nativeGoogle=registerPlugin<{
  signIn:(args:{clientId:string;nonce:string})=>Promise<GoogleCredential>;
}>('OzzylGoogleAuth');
type GoogleInterface={
  accounts:{id:{
    initialize:(settings:{client_id:string;nonce:string;callback:(response:GoogleCredential)=>void;auto_select:boolean;ux_mode:'popup'})=>void;
    renderButton:(container:HTMLElement,settings:{theme:'outline';size:'large';shape:'rectangular';text:'continue_with';width:number})=>void;
    disableAutoSelect:()=>void;
  }};
};
declare global {interface Window{google?:GoogleInterface}}
let sdkPromise:Promise<void>|null=null;
function loadGoogleIdentity(){
  if(window.google?.accounts?.id)return Promise.resolve();
  if(sdkPromise)return sdkPromise;
  sdkPromise=new Promise<void>((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://accounts.google.com/gsi/client';
    script.async=true;
    script.defer=true;
    script.onload=()=>window.google?.accounts?.id?resolve():reject(new Error('Google script missing'));
    script.onerror=()=>reject(new Error('Google login library unavailable'));
    document.head.appendChild(script);
  }).catch(error=>{sdkPromise=null;throw error;});
  return sdkPromise;
}
export function GoogleIdentityButton({clientId,onCredential}:{clientId:string;onCredential:(assertion:string)=>void}){
  const slot=useRef<HTMLDivElement>(null);
  const callback=useRef(onCredential);
  const [error,setError]=useState('');
  const [ready,setReady]=useState(false);
  const [busy,setBusy]=useState(false);
  callback.current=onCredential;
  useEffect(()=>{
    if(!clientId||Capacitor.isNativePlatform())return;
    let active=true;
    const go=async()=>{
      try{
        const response=await fetch('/api/auth/google/nonce',{credentials:'same-origin',cache:'no-store'});
        if(!response.ok)throw new Error('Google verification session unavailable');
        const value=await response.json() as {nonce:string};
        await loadGoogleIdentity();
        if(!active||!slot.current||!window.google)return;
        const el=slot.current;
        el.replaceChildren();
        window.google.accounts.id.initialize({
          client_id:clientId,nonce:value.nonce,ux_mode:'popup',auto_select:false,
          callback:response=>{if(active&&response?.credential)callback.current(response.credential);}
        });
        window.google.accounts.id.renderButton(el,{
          theme:'outline',size:'large',shape:'rectangular',text:'continue_with',
          width:Math.min(340,Math.max(220,el.clientWidth||320))
        });
        setReady(true);
      }catch{
        if(active){setError('Google এখন ব্যবহার করা যাচ্ছে না। ইমেইল-পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।');}
      }
    };
    void go();
    return ()=>{active=false;};
  },[clientId]);
  async function signInNative(){
    if(busy)return;
    setBusy(true);setError('');
    try{
      // The native API bridge owns the HttpOnly nonce cookie; never read it in JS.
      const response=await fetch('/api/auth/google/nonce',{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw new Error('Google verification session unavailable');
      const value=await response.json() as {nonce:string};
      if(!value.nonce)throw new Error('Google verification session unavailable');
      const result=await nativeGoogle.signIn({clientId,nonce:value.nonce});
      if(!result.credential)throw new Error('Google sign-in unavailable');
      callback.current(result.credential);
    }catch{
      setError('Google লগইন সম্ভব হয়নি। আবার চেষ্টা করুন, অথবা ইমেইল-পাসওয়ার্ড দিয়ে লগইন করুন।');
    }finally{setBusy(false);}
  }
  if(!clientId)return null;
  if(Capacitor.isNativePlatform())return <div className="google-auth-option" aria-label="Google দিয়ে সাইন ইন">
    <button type="button" className="google-auth-native-button" disabled={busy} onClick={()=>void signInNative()}>
      {busy?'Google যাচাই হচ্ছে…':'Google দিয়ে চালিয়ে যান'}
    </button>
    {error&&<p className="google-auth-error" role="status">{error}</p>}
  </div>;
  return <div className="google-auth-option" aria-label="Google দিয়ে সাইন ইন">
    <div className="google-auth-divider"><span>অথবা Google অ্যাকাউন্ট দিয়ে</span></div>
    <div ref={slot} className="google-auth-slot"/>
    {!ready&&!error&&<p className="google-auth-loading">Google লগইন লোড হচ্ছে…</p>}
    {error&&<p className="google-auth-error" role="status">{error}</p>}
  </div>;
}
