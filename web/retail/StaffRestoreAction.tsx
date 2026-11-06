import React,{useEffect,useState} from 'react';
import {RefreshCw,ShieldCheck,UserRoundCheck,UserRoundX,Send,AlertCircle} from 'lucide-react';
import type {StaffLifecycleRow,StaffLifecycleStatus} from '../../src/retail/staff-lifecycle-schema.js';
import './staff-restore.css';

type ActionKind='disable'|'reactivate'|'reissue-invitation';
type Mutation={userId:string;kind:ActionKind};
type ApiError={code?:string;message?:string};
const statusName:Record<StaffLifecycleStatus,string>={
  ACTIVE:'সক্রিয়',DISABLED:'বন্ধ',PENDING_INVITATION:'আমন্ত্রণ বাকি',
  INVITATION_REVOKED:'আমন্ত্রণ বাতিল',PENDING_REACTIVATION:'পুনঃসক্রিয়করণ অপেক্ষমাণ'
};
async function fetchJson<T>(url:string,method='GET',body?:unknown):Promise<T>{
  const response=await fetch(url,{method,credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1'},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=(await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}))) as T & ApiError;
  if(!response.ok)throw new Error(data.message||'কাজটি সম্পন্ন হয়নি');
  return data;
}
function actionTitle(kind:ActionKind){
  return kind==='disable'?'কর্মীর প্রবেশাধিকার বন্ধ করুন':
    kind==='reactivate'?'নতুন অনুমোদন লিংক পাঠান':'নতুন আমন্ত্রণ পাঠান';
}
export function StaffRestoreAction({shopId,onChanged,refreshKey=0}:{shopId:string;onChanged?:()=>void;refreshKey?:number}){
  const [staff,setStaff]=useState<StaffLifecycleRow[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [selected,setSelected]=useState<Mutation|null>(null);
  const [reason,setReason]=useState('');
  const [statusFilter,setStatusFilter]=useState<'ALL'|StaffLifecycleStatus>('ALL');
  async function reload(){
    const result=await fetchJson<{staff:StaffLifecycleRow[]}>('/api/shops/'+shopId+'/staff-lifecycle');
    setStaff(result.staff);
  }
  useEffect(()=>{
    let live=true;setLoading(true);setError('');setStaff([]);setSelected(null);
    void fetchJson<{staff:StaffLifecycleRow[]}>('/api/shops/'+shopId+'/staff-lifecycle')
      .then(data=>{if(live)setStaff(data.staff);})
      .catch(e=>{if(live)setError((e as Error).message);})
      .finally(()=>{if(live)setLoading(false);});
    return()=>{live=false;};
  },[shopId,refreshKey]);
  function choose(userId:string,kind:ActionKind){
    setSelected({userId,kind});setReason('');setError('');setNotice('');
  }
  async function submit(event:React.FormEvent){
    event.preventDefault();if(!selected||reason.trim().length<8)return;
    setBusy(true);setError('');setNotice('');
    try{
      const target='/api/shops/'+shopId+'/staff/'+selected.userId+'/lifecycle/'+selected.kind;
      const response=await fetchJson<{replayed:boolean;emailSent?:boolean}>(target,'POST',{reason:reason.trim()});
      await reload();
      setSelected(null);setReason('');
      setNotice(response.replayed?'আগের অনুরোধটি ইতিমধ্যে কার্যকর আছে।':
        selected.kind==='disable'?'কর্মীর প্রবেশাধিকার বন্ধ হয়েছে; পুরোনো সব সেশন বাতিল।':
        selected.kind==='reactivate'?'পুনঃসক্রিয়করণের নিরাপদ লিংক পাঠানো হয়েছে। কর্মী গ্রহণ করলে নতুন করে লগইন করবেন।':
        'নতুন আমন্ত্রণ পাঠানো হয়েছে; আগের লিংক আর ব্যবহার করা যাবে না।');
      onChanged?.();
    }catch(err){setError((err as Error).message);void reload().catch(()=>undefined);}
    finally{setBusy(false);}
  }
  const filtered=staff.filter(s=>statusFilter==='ALL'||s.status===statusFilter);
  const active=staff.filter(s=>s.status==='ACTIVE'&&s.role==='CASHIER').length;
  const disabled=staff.filter(s=>s.status==='DISABLED'||s.status==='INVITATION_REVOKED').length;
  const pending=staff.filter(s=>s.status==='PENDING_INVITATION'||s.status==='PENDING_REACTIVATION').length;
  return <section className="retail-staff" aria-label="কর্মী ব্যবস্থাপনা">
    <header className="retail-staff-head">
      <div><p className="retail-staff-eyebrow">SECURE STAFF ACCESS</p><h2>ক্যাশিয়ার ও আমন্ত্রণ</h2>
        <p>Owner কর্মীর প্রবেশাধিকার বন্ধ করতে ও নতুন যাচাই লিংকের মাধ্যমে পুনরায় চালু করতে পারবেন।</p>
      </div>
      <button type="button" className="retail-staff-reload" onClick={()=>{setError('');void reload().catch(e=>setError((e as Error).message));}} disabled={busy||loading}><RefreshCw size={16}/> রিফ্রেশ</button>
    </header>
    <div className="retail-staff-stats">
      <div><strong>{active}</strong><span>সক্রিয় ক্যাশিয়ার</span></div>
      <div><strong>{disabled}</strong><span>বন্ধ / বাতিল</span></div>
      <div><strong>{pending}</strong><span>অপেক্ষমাণ</span></div>
    </div>
    <label className="retail-staff-filter">অবস্থা অনুযায়ী দেখুন
      <select value={statusFilter} onChange={e=>setStatusFilter(e.target.value as typeof statusFilter)}>
        <option value="ALL">সব কর্মী</option>
        {Object.entries(statusName).map(([key,label])=><option value={key} key={key}>{key==='PENDING_INVITATION'?'অপেক্ষমাণ আমন্ত্রণ':'ফিল্টার: '+label}</option>)}
      </select>
    </label>
    {error&&<p role="alert" className="retail-staff-feedback error"><AlertCircle size={16}/>{error}</p>}
    {notice&&<p role="status" className="retail-staff-feedback success"><ShieldCheck size={16}/>{notice}</p>}
    {loading?<p className="retail-staff-muted">কর্মীদের তথ্য লোড হচ্ছে…</p>:filtered.length===0?
      <p className="retail-staff-muted">এই অবস্থায় কোনো কর্মী পাওয়া যায়নি।</p>:
      <div className="retail-staff-rows">
        {filtered.map(member=><article className="retail-staff-row" key={member.id}>
          <div className="retail-staff-member">
            <div className="retail-staff-avatar" aria-hidden="true">{member.displayName.charAt(0).toLocaleUpperCase()}</div>
            <div><strong>{member.displayName}</strong><small>{member.email}</small>
              <span className="retail-staff-meta">{member.role==='OWNER'?'Owner':'Cashier'}{member.googleConnected?' · Google সংযুক্ত':''}</span>
            </div>
          </div>
          <div className="retail-staff-actions">
            <span className={'retail-staff-status status-'+member.status.toLowerCase().replaceAll('_','-')}>{statusName[member.status]}</span>
            {member.role==='CASHIER'&&member.status==='ACTIVE'&&
              <button type="button" onClick={()=>choose(member.id,'disable')} disabled={busy}><UserRoundX size={16}/> বন্ধ করুন</button>}
            {member.role==='CASHIER'&&(member.status==='DISABLED'||member.status==='PENDING_REACTIVATION')&&
              <button type="button" onClick={()=>choose(member.id,'reactivate')} disabled={busy}><UserRoundCheck size={16}/> যাচাই লিংক পাঠান</button>}
            {member.role==='CASHIER'&&member.status==='PENDING_REACTIVATION'&&
              <button type="button" onClick={()=>choose(member.id,'disable')} disabled={busy}><UserRoundX size={16}/> অনুরোধ বাতিল</button>}
            {member.role==='CASHIER'&&(member.status==='PENDING_INVITATION'||member.status==='INVITATION_REVOKED')&&
              <button type="button" onClick={()=>choose(member.id,'reissue-invitation')} disabled={busy}><Send size={16}/> আবার আমন্ত্রণ</button>}
          </div>
        </article>)}
      </div>}
    {selected&&<form className="retail-staff-confirm" onSubmit={submit}>
      <h3>{actionTitle(selected.kind)}</h3>
      <p>{selected.kind==='disable'?'কর্মীর সব পুরোনো লগইন সেশন বন্ধ হবে; অন্য দোকানের লগইনও পুনরায় করতে হবে।':
        'লিংকটি একবারই ব্যবহার করা যাবে। পুরোনো লিংক ও সেশন দিয়ে প্রবেশাধিকার ফিরে আসবে না।'}</p>
      <label>কারণ (অন্তত ৮ অক্ষর)
        <textarea required minLength={8} maxLength={300} rows={3} value={reason}
          onChange={e=>setReason(e.target.value)} placeholder="কেন এই পরিবর্তন দরকার লিখুন"/>
      </label>
      <div className="retail-staff-confirm-actions">
        <button type="button" onClick={()=>setSelected(null)} disabled={busy}>বাতিল</button>
        <button type="submit" className="retail-staff-primary" disabled={busy||reason.trim().length<8}>
          {busy?'প্রক্রিয়াধীন…':'নিশ্চিত করুন'}
        </button>
      </div>
    </form>}
  </section>;
}
/** Agent 00 routes #reactivate=<token> here. Do not automatically consume a token on page load. */
export function StaffReactivationAcceptance({token,onAccepted}:{token:string;onAccepted?:()=>void}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [complete,setComplete]=useState(false);
  async function accept(){
    setBusy(true);setError('');
    try{
      await fetchJson('/api/auth/staff-reactivation/accept','POST',{token});
      setComplete(true);
      if(typeof window!=='undefined'&&window.location.hash.startsWith('#reactivate='))
        window.history.replaceState(null,'',window.location.pathname+window.location.search);
      onAccepted?.();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <main className="retail-staff-accept">
    <ShieldCheck size={30}/>
    <h1>কর্মীর প্রবেশাধিকার পুনরায় চালু</h1>
    {complete?<p role="status">প্রবেশাধিকার চালু হয়েছে। নিরাপত্তার জন্য নতুন করে লগইন করুন।</p>:
      <><p>Owner-এর পাঠানো একবার ব্যবহারযোগ্য লিংকটি গ্রহণ করলে আপনার Cashier access চালু হবে।</p>
        <button type="button" onClick={accept} disabled={busy}>{busy?'যাচাই হচ্ছে…':'পুনরায় সক্রিয় করুন'}</button></>}
    {error&&<p role="alert" className="retail-staff-feedback error">{error}</p>}
  </main>;
}
