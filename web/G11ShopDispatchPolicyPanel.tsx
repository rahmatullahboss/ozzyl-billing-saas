import React,{useEffect,useState} from 'react';
import {useLanguage} from './i18n.js';
import {g11MinorToTaka,g11TakaToMinor} from '../shared/g11-campaign-draft.js';

type Policy=Readonly<{
  enabled:boolean;sendStartMinute:number;sendEndMinute:number;
  maxAttemptsPerMinute:number;dailyBudgetMinor:string;sendingEnabled:false;
}>;
function validPolicy(value:unknown):value is Policy{
  if(!value||typeof value!=='object')return false;
  const v=value as Record<string,unknown>;
  return typeof v.enabled==='boolean'&&v.sendingEnabled===false&&
    typeof v.sendStartMinute==='number'&&Number.isInteger(v.sendStartMinute)&&
    typeof v.sendEndMinute==='number'&&Number.isInteger(v.sendEndMinute)&&
    typeof v.maxAttemptsPerMinute==='number'&&
    typeof v.dailyBudgetMinor==='string'&&/^(0|[1-9][0-9]*)$/.test(v.dailyBudgetMinor);
}
const toClock=(minutes:number)=>String(Math.floor(minutes/60)).padStart(2,'0')+
  ':'+String(minutes%60).padStart(2,'0');
function toMinute(value:string):number{
  if(!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(value))
    throw Error('G11_TIME_INVALID');
  const [h,m]=value.split(':').map(Number);
  return h*60+m;
}
const labels={
  bn:{
    title:'দোকানের মেসেজিং সীমা',intro:'এটি শুধু নিরাপত্তা নীতি; Provider approval এবং verified consent ছাড়া কোনো মেসেজ পাঠাবে না।',
    enabled:'ক্যাম্পেইন ডিসপ্যাচ নীতি সক্রিয়',start:'শুরু (ঢাকা সময়)',end:'শেষ (ঢাকা সময়)',
    rate:'প্রতি মিনিটে সর্বোচ্চ চেষ্টা',budget:'প্রতিদিন সর্বোচ্চ অনুমোদিত বাজেট (৳)',
    save:'সেভ নীতি',saved:'নীতি সংরক্ষিত। Sending চালু হয়নি।',
    fail:'নীতি পাওয়া যায়নি বা সেভ হয়নি। নিরাপত্তার জন্য ডিসপ্যাচ বন্ধ থাকবে।',
    loading:'নীতি লোড হচ্ছে…',off:'মূল campaign sending এখনো আলাদাভাবে বন্ধ',
    noPolicy:'Marketing migration ও dedicated writer A00 অনুমোদন না করা পর্যন্ত বন্ধ'
  },
  en:{
    title:'Shop messaging limits',intro:'Safety policy only. No messages are sent without separate provider approval and verified consent.',
    enabled:'Enable dispatch policy',start:'Starts (Dhaka time)',end:'Ends (Dhaka time)',
    rate:'Maximum attempts per minute',budget:'Daily approved budget cap (৳)',
    save:'Save policy',saved:'Policy saved. Sending is not activated.',
    fail:'Policy cannot be read or saved. Dispatch remains disabled.',
    loading:'Loading policy…',off:'Campaign sending requires separate activation',
    noPolicy:'Disabled until A00 approves the marketing migration and writer'
  }
} as const;
export function G11ShopDispatchPolicyPanel({shopId,owner}:{
  shopId:string;owner:boolean
}){
  const {language}=useLanguage();
  const l=labels[language];
  const [policy,setPolicy]=useState<Policy|null>(null);
  const [start,setStart]=useState('09:00');
  const [end,setEnd]=useState('20:00');
  const [budget,setBudget]=useState('0.00');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [loading,setLoading]=useState(true);
  const url='/api/shops/'+encodeURIComponent(shopId)+'/g11/campaigns/dispatch-policy';
  useEffect(()=>{
    if(!owner)return;
    const controller=new AbortController();
    setPolicy(null);setMessage('');setLoading(true);
    void fetch(url,{credentials:'same-origin',signal:controller.signal,
      headers:{accept:'application/json'}}).then(async r=>{
      const data:unknown=await r.json();
      if(!r.ok||!validPolicy(data))throw Error('G11_POLICY_NOT_READY');
      if(controller.signal.aborted)return;
      setPolicy(data);setStart(toClock(data.sendStartMinute));
      setEnd(toClock(data.sendEndMinute));
      setBudget(g11MinorToTaka(data.dailyBudgetMinor));
    }).catch(()=>{
      if(!controller.signal.aborted)setMessage(l.noPolicy);
    }).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[owner,shopId,url,l.noPolicy]);
  async function save(event:React.FormEvent){
    event.preventDefault();
    if(!policy||busy)return;
    setBusy(true);setMessage('');
    try{
      const newPolicy={enabled:policy.enabled,sendStartMinute:toMinute(start),
        sendEndMinute:toMinute(end),
        maxAttemptsPerMinute:policy.maxAttemptsPerMinute,
        dailyBudgetMinor:g11TakaToMinor(budget)};
      if(newPolicy.sendStartMinute>=newPolicy.sendEndMinute||
         newPolicy.maxAttemptsPerMinute<1||newPolicy.maxAttemptsPerMinute>60)
        throw Error('G11_POLICY_INVALID');
      const response=await fetch(url,{method:'PUT',credentials:'same-origin',
        headers:{'content-type':'application/json',accept:'application/json',
          'x-ozzyl-client':'1'},
        body:JSON.stringify(newPolicy)});
      const result:unknown=await response.json().catch(()=>null);
      if(!response.ok||!validPolicy(result))throw Error('G11_POLICY_NOT_READY');
      setPolicy(result);setMessage(l.saved);
    }catch{setMessage(l.fail);}
    finally{setBusy(false);}
  }
  if(!owner)return null;
  return <section className="g11-results" aria-label={l.title}>
    <h3>{l.title}</h3>
    <p className="g11-muted">{l.intro}</p>
    {loading&&<p role="status">{l.loading}</p>}
    {!loading&&!policy&&<p role="alert">{l.noPolicy}</p>}
    {policy&&<form onSubmit={event=>void save(event)}>
      <div className="g11-grid">
        <label><input type="checkbox" checked={policy.enabled}
          onChange={event=>setPolicy({...policy,enabled:event.target.checked})}/>
          {' '}{l.enabled}</label>
        <label>{l.start}<input type="time" value={start}
          onChange={event=>setStart(event.target.value)}/></label>
        <label>{l.end}<input type="time" value={end}
          onChange={event=>setEnd(event.target.value)}/></label>
        <label>{l.rate}<input type="number" min={1} max={60} step={1}
          value={policy.maxAttemptsPerMinute}
          onChange={event=>setPolicy({...policy,maxAttemptsPerMinute:Number(event.target.value)})}/></label>
        <label>{l.budget}<input inputMode="decimal" value={budget}
          onChange={event=>setBudget(event.target.value)}/></label>
      </div>
      <button type="submit" disabled={busy}>{busy?'…':l.save}</button>
      <p className="g11-muted">{l.off}</p>
    </form>}
    {message&&<p role="status">{message}</p>}
  </section>;
}
