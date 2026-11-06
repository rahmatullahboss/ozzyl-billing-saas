import React,{useEffect,useRef,useState} from 'react';
import {ShieldCheck,Settings2,Save,ExternalLink} from 'lucide-react';
import './google-auth.css';

type GoogleConfig={clientId:string;enabled:boolean};
export function PlatformGoogleConfig(){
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
      .then(async response=>{if(!response.ok)throw Error('Google সেটিংস লোড হয়নি');return response.json() as Promise<GoogleConfig>;})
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
    if(prior&&JSON.stringify(prior.body)!==JSON.stringify(body)){setError('আগের অনুরোধ একই তথ্য দিয়ে Retry করুন');return;}
    const action=prior??{key:crypto.randomUUID(),body};
    pending.current=action;setBusy(true);setError('');setNotice('');
    try{
      const response=await fetch('/api/platform/google-config',{method:'PUT',credentials:'same-origin',headers:{
        'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':action.key},body:JSON.stringify(body)});
      const result=await response.json();
      if(!response.ok)throw Error(result.message||'Google Client ID সেভ হয়নি');
      pending.current=null;
      setCurrent(result);setValue(result.clientId);setEditing(false);setReason('');setConfirmed(false);
      setNotice(result.enabled?'Google লগইন চালু হয়েছে। Google Cloud-এ আপনার ওয়েবসাইট Origin অনুমোদিত থাকতে হবে।':'Google লগইন বন্ধ হয়েছে; ইমেইল-পাসওয়ার্ড লগইন চালু আছে।');
    }catch(e){setError((e as Error).message+' — একই তথ্য দিয়ে আবার চেষ্টা করুন');}
    finally{setBusy(false);}
  }
  return <section className="platform-google-config panel" aria-label="Google Sign In কনফিগারেশন">
    <div className="platform-settings-head"><div className="platform-settings-title">
      <span className="platform-settings-icon"><ShieldCheck size={19}/></span>
      <div><h2>Google দিয়ে Login / Signup</h2><p>শুধু Google OAuth Web Client ID লাগবে—Client Secret নয়।</p></div>
    </div>
      <button type="button" className="secondary" disabled={busy||!!pending.current} onClick={()=>{setEditing(x=>!x);setError('');}}>
        {editing?'বন্ধ করুন':'কনফিগার করুন'}</button>
    </div>
    <div className="platform-google-config-state">
      <span className={'platform-google-pill '+(current?.enabled?'google-on':'google-off')}>{current?.enabled?'সক্রিয়':'এখনও চালু নয়'}</span>
      <span>{current?.enabled?'Google Client ID সেট করা আছে':'Google Cloud থেকে Web Client ID বসালেই চালু হবে'}</span>
    </div>
    {notice&&<p className="platform-success" role="status">{notice}</p>}
    {error&&<p className="alert error" role="alert">{error}</p>}
    {editing&&<form className="platform-google-form" onSubmit={e=>void submit(e)}>
      <label>Google OAuth Web Client ID
        <input aria-label="Google Web Client ID" value={value} maxLength={255} placeholder="Google Cloud থেকে পাওয়া Web Client ID"
          disabled={busy||!!pending.current} onChange={e=>setValue(e.target.value.trim())}/>
      </label>
      {!formatOk&&<p className="google-auth-error">সঠিক Web Client ID দিন। এটি Google-এর apps.googleusercontent.com দিয়ে শেষ হবে।</p>}
      <p>Google Cloud Console → Google Auth Platform → Clients → Web application। Authorized JavaScript origins-এ
        <code> https://billing.ozzyl.com </code> যোগ করুন।</p>
      <p><a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener noreferrer">Google Cloud Clients খুলুন <ExternalLink size={13}/></a></p>
      <label>পরিবর্তনের কারণ
        <textarea aria-label="Google সেটিংস পরিবর্তনের কারণ" minLength={8} maxLength={300} rows={2} value={reason} disabled={busy||!!pending.current}
          onChange={e=>setReason(e.target.value)}/>
      </label>
      <label className="platform-approval"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> আমি এই Google Login configuration অনুমোদন করছি।</label>
      <button type="submit" className="primary" disabled={busy||!formatOk||reason.trim().length<8||!confirmed}>
        <Save size={16}/> {busy?'সেভ হচ্ছে…':'Google লগইন সেভ করুন'}</button>
      <p className="platform-legal">Client ID ফাঁসযোগ্য গোপন কী নয়। এটি সরিয়ে দিলে নতুন Google লগইন বন্ধ থাকবে; বিদ্যমান ইমেইল-পাসওয়ার্ড কাজ করবে।</p>
    </form>}
  </section>;
}
