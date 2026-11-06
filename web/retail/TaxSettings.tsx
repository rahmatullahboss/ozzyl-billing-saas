import React,{useEffect,useState} from 'react';
import {formatBDT} from '../../src/money.js';
import './tax-settings.css';

type Policy={enabled:boolean;configuredEnabled:boolean;rateBps:number;policyVersion:string;activationAvailable:boolean;calculationMode:'EXCLUSIVE'};
type Quote={subtotalMinor:number;taxMinor:number;totalMinor:number;rateBps:number;requiresConfirmation:boolean};
const percent=(bps:number)=>`${Math.floor(bps/100)}.${String(bps%100).padStart(2,'0')}`;
function parsePercent(value:string):number|null{
  if(!/^(?:0|[1-9]\d{0,2})(?:\.\d{1,2})?$/.test(value))return null;
  const [whole,fract='']=value.split('.');
  const bps=Number(whole)*100+Number(fract.padEnd(2,'0')||'0');
  return bps<=10000?bps:null;
}
const headers={'content-type':'application/json','x-ozzyl-client':'1'};

export function TaxSettings({shopId}:{shopId:string}){
  const [policy,setPolicy]=useState<Policy|null>(null);
  const [enabled,setEnabled]=useState(false);
  const [rate,setRate]=useState('0.00');
  const [preview,setPreview]=useState<Quote|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  async function api(path:string,init?:RequestInit){
    const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+path,{credentials:'same-origin',headers,...init});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.message||'অনুরোধ সফল হয়নি');
    return data;
  }
  useEffect(()=>{
    let disposed=false;
    setPolicy(null);setPreview(null);setError('');
    api('/tax-policy').then((p:Policy)=>{
      if(disposed)return;
      setPolicy(p);setEnabled(p.enabled);setRate(percent(p.rateBps));
    }).catch((e:Error)=>{if(!disposed)setError(e.message);});
    return ()=>{disposed=true;};
  },[shopId]);
  const rateBps=parsePercent(rate);
  const hasUnsavedChanges=!!policy&&(enabled!==policy.enabled||rateBps!==policy.rateBps);
  async function save(){
    if(rateBps===null){setError('শতকরা হার ০ থেকে ১০০; সর্বোচ্চ দুই দশমিক ঘর।');return;}
    setBusy(true);setError('');setMessage('');
    try{
      const p=await api('/tax-policy',{method:'PUT',body:JSON.stringify({enabled,rateBps})}) as Policy;
      setPolicy(p);setEnabled(p.enabled);setRate(percent(p.rateBps));setPreview(null);
      setMessage('ট্যাক্স সেটিংস সংরক্ষিত হয়েছে। পূর্বের বিল অপরিবর্তিত।');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function showPreview(){
    setBusy(true);setError('');setMessage('');
    try{
      const q=await api('/tax/preview',{method:'POST',body:JSON.stringify({
        lines:[{description:'উদাহরণ পণ্য',quantity:'1',unitPriceMinor:10000}]
      })}) as Quote;
      setPreview(q);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <section className="retail-tax-settings" aria-label="Optional sales tax settings">
    <header><h2>বিক্রয় ট্যাক্স (ঐচ্ছিক)</h2><p>সাধারণ tax-exclusive হিসাব। এটি NBR/EFD/SDC সনদপ্রাপ্ত ইনভয়েস নয়।</p></header>
    {!policy&&!error&&<p role="status">সেটিংস লোড হচ্ছে…</p>}
    {policy&&<>
      {!policy.activationAvailable&&<p className="tax-notice" role="status">Production activation বন্ধ। এই মডিউল Agent 00-এর অনুমোদন ও QA verification ছাড়া চালু হবে না।</p>}
      <label className="tax-switch"><input type="checkbox" checked={enabled} disabled={busy||!policy.activationAvailable} onChange={e=>{setEnabled(e.target.checked);setPreview(null);}}/> ট্যাক্স চালু</label>
      <label className="tax-rate">ট্যাক্স হার (%)<input inputMode="decimal" type="text" value={rate} disabled={busy} onChange={e=>{setRate(e.target.value);setPreview(null);}} aria-describedby="tax-rate-help"/></label>
      <small id="tax-rate-help">০.০০%–১০০.০০%; backend-এ integer basis points সংরক্ষণ হয়।</small>
      <p>হিসাব: পণ্যের subtotal + tax = মোট বিল। নতুন বিলের জন্য চূড়ান্ত confirmation প্রয়োজন।</p>
      <div className="tax-actions"><button type="button" onClick={save} disabled={busy||rateBps===null||(!policy.activationAvailable&&enabled)}>সেটিংস সংরক্ষণ</button>
        <button className="tax-secondary" type="button" onClick={showPreview} disabled={busy||hasUnsavedChanges}>উদাহরণ প্রিভিউ</button></div>
      {hasUnsavedChanges&&<small>প্রিভিউ দেখার আগে বর্তমান পরিবর্তনগুলো সংরক্ষণ করুন।</small>}
      {preview&&<dl className="tax-preview"><div><dt>Subtotal</dt><dd>{formatBDT(preview.subtotalMinor)}</dd></div><div><dt>Tax ({percent(preview.rateBps)}%)</dt><dd>{formatBDT(preview.taxMinor)}</dd></div><div><dt>মোট</dt><dd>{formatBDT(preview.totalMinor)}</dd></div></dl>}
    </>}
    {message&&<p className="tax-success" role="status">{message}</p>}
    {error&&<p className="tax-error" role="alert">{error}</p>}
  </section>;
}
export default TaxSettings;
