/** Owner-only opt-in transactional SMS settings and evidence.
 * Uses the existing React/Capacitor app, existing shop session and API.
 * Never activates a gateway, presents fake delivery, or claims a zero price
 * when an accepted message is still unpriced.
 */
import React,{useEffect,useState} from 'react';
import {RefreshCw,MessageSquareWarning} from 'lucide-react';
import {orderApi} from './order-delivery-api.js';

import {useLanguage} from './i18n.js';

function exactBDT(minor:string|bigint):string{
  const n=BigInt(minor);
  return '৳ '+(n/100n).toLocaleString('en-US')+'.'+
    (n%100n).toString().padStart(2,'0');
}
type Settings={
  enabled:boolean;language:'bn'|'en';early_3_days:boolean;early_1_day:boolean;
  overdue_enabled:boolean;max_per_hour:number;max_per_day:number;
  monthly_cost_cap_minor:string;template_overrides:Record<string,string>;
  sender_identity:string|null;approved_provider:string|null;
};
type UsageItem={state:string;count:number;unpricedCount:number;verifiedCostMinor:string|null};
type FailedItem={id:string;invoice_id:string;emi_plan_id:string|null;
  event_type:string;state:string;attempts:number;last_error_code:string|null;
  created_at:string};
type HistoryItem={id:string;event_type:string;state:string;created_at:string;
  delivered_at:string|null;last_error_code:string|null};
export function TransactionalSmsPanel({shopId,active,planId}:{
  shopId:string;active:boolean;planId?:string|null;
}){
  const {language}=useLanguage();
  const tr=(bn:string,en:string)=>language==='bn'?bn:en;
  const [settings,setSettings]=useState<Settings|null>(null);
  const [usage,setUsage]=useState<UsageItem[]>([]);
  const [failed,setFailed]=useState<FailedItem[]>([]);
  const [history,setHistory]=useState<HistoryItem[]>([]);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [resendReason,setResendReason]=useState('');
  const [selectedFailed,setSelectedFailed]=useState('');
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let cancelled=false;
    setSettings(null);setUsage([]);setFailed([]);setHistory([]);
    setError('');setNotice('');setSelectedFailed('');setReady(false);
    void (async()=>{
      try{
        const [s,u,f]=await Promise.all([
          orderApi<Settings>(shopId,'/transactional-sms/settings'),
          orderApi<{items:UsageItem[]}>(shopId,'/transactional-sms/usage'),
          orderApi<{items:FailedItem[]}>(shopId,'/transactional-sms/failed')]);
        if(!cancelled){setSettings(s);setUsage(u.items);setFailed(f.items);setReady(true);}
      }catch(e){if(!cancelled)setError((e as Error).message);}
    })();
    return ()=>{cancelled=true;};
  },[shopId]);
  useEffect(()=>{
    let cancelled=false;
    setHistory([]);
    if(!planId)return;
    void orderApi<{items:HistoryItem[]}>(shopId,
      '/showroom-emi/'+encodeURIComponent(planId)+'/transactional-sms')
      .then(x=>{if(!cancelled)setHistory(x.items);})
      .catch(()=>{if(!cancelled)setHistory([]);});
    return ()=>{cancelled=true;};
  },[shopId,planId]);
  async function refresh(){
    setError('');setBusy(true);
    try{
      const [u,f]=await Promise.all([
        orderApi<{items:UsageItem[]}>(shopId,'/transactional-sms/usage'),
        orderApi<{items:FailedItem[]}>(shopId,'/transactional-sms/failed')]);
      setUsage(u.items);setFailed(f.items);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function save(e:React.FormEvent){
    e.preventDefault();
    if(!settings||!active||busy)return;
    setError('');setNotice('');setBusy(true);
    try{
      const updated=await orderApi<Settings>(shopId,'/transactional-sms/settings',{
        method:'PUT',body:{
          language:settings.language,
          early3Days:settings.early_3_days,early1Day:settings.early_1_day,
          overdueEnabled:settings.overdue_enabled,
          maxPerHour:settings.max_per_hour,maxPerDay:settings.max_per_day,
          monthlyCostCapMinor:settings.monthly_cost_cap_minor,
          templateOverrides:settings.template_overrides
        }});
      setSettings(old=>old?{...old,...updated}:updated);
      setNotice(tr('সেটিংস সংরক্ষিত। SMS পাঠানো চালু করা হয়নি।',
        'Settings saved. No SMS gateway has been activated.'));
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function resend(){
    if(!selectedFailed||!active||busy||resendReason.trim().length<8)return;
    setBusy(true);setError('');setNotice('');
    try{
      const result=await orderApi<{queued:boolean}>(shopId,
        '/transactional-sms/'+encodeURIComponent(selectedFailed)+'/resend',{
          method:'POST',body:{reason:resendReason}});
      setNotice(result.queued?tr('নতুন পুনঃপ্রচেষ্টা কিউতে যোগ হয়েছে।','A new retry was queued.'):
        tr('পুনঃপ্রচেষ্টা অনুমোদিত নয়।','Retry is not eligible.'));
      setSelectedFailed('');setResendReason('');
      await refresh();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  if(!ready&&!error)return <p role="status">{tr('SMS তথ্য লোড হচ্ছে…','Loading SMS details…')}</p>;
  const cost=usage.reduce((sum,r)=>sum+BigInt(r.verifiedCostMinor??'0'),0n);
  const unknown=usage.reduce((sum,r)=>sum+(r.unpricedCount||0),0);
  return <section className="emi-detail" aria-label={tr('লেনদেনের SMS','Transactional SMS')}>
    <header><div><h2>{tr('লেনদেনের SMS','Transactional SMS')}</h2>
      <p>{tr('প্রচারমূলক SMS থেকে আলাদা; কোনো স্বয়ংক্রিয় গেটওয়ে অনুমোদন নয়।',
        'Separate from promotional SMS. Gateway approval is external.')}</p></div>
      <button type="button" className="secondary" disabled={busy}
        onClick={()=>void refresh()}><RefreshCw size={16}/>{tr('রিফ্রেশ','Refresh')}</button>
    </header>
    {error&&<p role="alert" className="emi-warning">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {!settings?<p>{tr('SMS কনফিগারেশন পাওয়া যায়নি।','SMS settings unavailable.')}</p>:<>
      <p role="status"><strong>{settings.enabled?
        tr('অনুমোদিত দোকান; ডেলিভারি যাচাই প্রয়োজন','Shop setting enabled; verify delivery evidence'):
        tr('SMS পাঠানো বন্ধ','SMS sending disabled')}</strong>
        {settings.approved_provider?' · '+settings.approved_provider:''}</p>
      <form onSubmit={save} className="emi-collect">
        <div className="emi-terms">
          <label>{tr('ভাষা','Language')}<select value={settings.language} disabled={busy||!active}
            onChange={e=>setSettings({...settings,language:e.target.value as Settings['language']})}>
            <option value="bn">বাংলা</option><option value="en">English</option>
          </select></label>
          <label>{tr('ঘণ্টায় সর্বোচ্চ SMS','Maximum per hour')}<input type="number" min={1} max={500}
            value={settings.max_per_hour} disabled={busy||!active}
            onChange={e=>setSettings({...settings,max_per_hour:Number(e.target.value)})}/></label>
          <label>{tr('দিনে সর্বোচ্চ SMS','Maximum per day')}<input type="number" min={1} max={5000}
            value={settings.max_per_day} disabled={busy||!active}
            onChange={e=>setSettings({...settings,max_per_day:Number(e.target.value)})}/></label>
          <label>{tr('মাসিক অনুমোদিত ব্যয় (পয়সা)','Approved monthly cost (minor units)')}
            <input type="text" inputMode="numeric" pattern="[0-9]{1,16}"
              value={settings.monthly_cost_cap_minor} disabled={busy||!active}
              onChange={e=>setSettings({...settings,monthly_cost_cap_minor:e.target.value})}/></label>
        </div>
        {([
          ['early_3_days',tr('৩ দিন আগে স্মরণিকা','Reminder 3 days early')],
          ['early_1_day',tr('১ দিন আগে স্মরণিকা','Reminder 1 day early')],
          ['overdue_enabled',tr('বকেয়া স্মরণিকা','Overdue reminder')]
        ] as const).map(([field,label])=><label key={field}><input type="checkbox"
          checked={settings[field]} disabled={busy||!active}
          onChange={e=>setSettings({...settings,[field]:e.target.checked})}/> {label}</label>)}
        <button type="submit" className="primary" disabled={busy||!active}>
          {tr('সেটিংস সেভ করুন','Save settings')}</button>
      </form>
    </>}
    <h3>{tr('ব্যবহারের অবস্থা','Usage and delivery')}</h3>
    <p>{tr('যাচাইকৃত খরচ','Verified cost')}: {exactBDT(cost)}
      {unknown>0&&<> · {unknown} {tr('টি SMS-এর খরচ অজানা','SMS costs unknown')}</>}</p>
    <div className="emi-table-wrap"><table className="emi-table"><thead><tr>
      <th>{tr('অবস্থা','State')}</th><th>{tr('সংখ্যা','Count')}</th>
      <th>{tr('খরচ','Cost')}</th></tr></thead><tbody>
      {usage.map(u=><tr key={u.state}><td>{u.state}</td><td>{u.count}</td>
        <td>{u.verifiedCostMinor===null?tr('অজানা','Unknown'):
          exactBDT(u.verifiedCostMinor)}</td></tr>)}
      </tbody></table></div>
    <h3><MessageSquareWarning size={17}/>{tr('ব্যর্থ SMS ও যাচাই প্রয়োজন','Failed / pending investigation')}</h3>
    {failed.map(j=><div key={j.id} className="emi-list-item">
      <span><strong>{j.event_type}</strong> · {j.state}
        <small>{j.last_error_code||tr('কারণ অজানা','Unknown reason')}</small></span>
      {j.state==='FAILED'&&<button type="button" disabled={busy||!active}
        onClick={()=>setSelectedFailed(j.id)}>{tr('পুনঃপ্রচেষ্টা','Retry')}</button>}
    </div>)}
    {!failed.length&&<p>{tr('ব্যর্থ SMS নেই।','No failed SMS.')}</p>}
    {selectedFailed&&<div className="emi-collect"><label>
      {tr('পুনঃপ্রচেষ্টার কারণ','Reason for retry')}
      <input minLength={8} maxLength={300} value={resendReason}
        onChange={e=>setResendReason(e.target.value)}/></label>
      <button type="button" disabled={busy||resendReason.trim().length<8}
        onClick={()=>void resend()}>{tr('অডিটসহ কিউ করুন','Queue audited retry')}</button></div>}
    {planId&&<><h3>{tr('এই EMI-এর SMS ইতিহাস','EMI message history')}</h3>
      <div className="emi-history">{history.map(h=><div key={h.id}><span>
        {h.event_type} · {h.state}<small>{h.last_error_code||''}</small></span>
        <small>{h.delivered_at?tr('ডেলিভারি যাচাইকৃত','Delivery verified'):
          tr('ডেলিভারি নিশ্চিত নয়','Not confirmed delivered')}</small></div>)}</div>
      {!history.length&&<p>{tr('এখনো কোনো SMS রেকর্ড নেই।','No SMS records yet.')}</p>}
    </>}
  </section>;
}
