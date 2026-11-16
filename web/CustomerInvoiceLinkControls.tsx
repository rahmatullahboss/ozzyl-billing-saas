import React,{useEffect,useState} from 'react';
import {Copy,Link2,RefreshCw,ShieldOff} from 'lucide-react';
import {orderApi} from './order-delivery-api.js';
import {useLanguage} from './i18n.js';
import './customer-invoice-link-controls.css';
import {canIssueCustomerLink} from './customer-invoice-link-policy.js';

export type InvoiceLinkStatus={
  status:'NONE'|'ACTIVE'|'EXPIRED'|'REVOKED';
  invoiceStatus:'POSTED'|'VOIDED'|'REFUNDED';
  issuedAt:string|null;expiresAt:string|null;lastAccessedAt:string|null;
  accessCount:number;urlAvailable:false;
};
const path=(invoiceId:string)=>'/bills/'+encodeURIComponent(invoiceId)+'/customer-link';
const statusText:Record<InvoiceLinkStatus['status'],{bn:string;en:string}>={
  NONE:{bn:'লিংক নেই',en:'No link'},
  ACTIVE:{bn:'সক্রিয়',en:'Active'},
  EXPIRED:{bn:'মেয়াদোত্তীর্ণ',en:'Expired'},
  REVOKED:{bn:'বাতিল',en:'Revoked'}
};
export function CustomerInvoiceLinkControls({shopId,invoiceId,invoiceStatus,active}:{
  shopId:string;invoiceId:string;invoiceStatus:string;active:boolean
}){
  const {language}=useLanguage();
  const tr=(bn:string,en:string)=>language==='bn'?bn:en;
  const [status,setStatus]=useState<InvoiceLinkStatus|null>(null);
  const [issued,setIssued]=useState<{url:string;expiresAt:string}|null>(null);
  const [ttl,setTtl]=useState(30);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [unknown,setUnknown]=useState(false);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let subscribed=true;
    setStatus(null);setIssued(null);setError('');setNotice('');setUnknown(false);
    void orderApi<InvoiceLinkStatus>(shopId,path(invoiceId)+'/status')
      .then(s=>{if(subscribed)setStatus(s);})
      .catch(e=>{if(subscribed)setError((e as Error).message);});
    return ()=>{subscribed=false;};
  },[shopId,invoiceId,revision]);
  async function reload(){
    if(busy)return;setRevision(r=>r+1);
  }
  async function issue(){
    if(busy||unknown||!canIssueCustomerLink(invoiceStatus,active))return;
    if(status?.status==='ACTIVE'&&!window.confirm(tr(
      'নতুন লিংক দিলে আগের সক্রিয় লিংকটি বাতিল হবে। চালিয়ে যাবেন?',
      'Issuing a new link revokes the existing link. Continue?')))return;
    setBusy(true);setError('');setNotice('');
    try{
      // Response URL is ephemeral and never placed in storage, analytics or log.
      const result=await orderApi<{url:string;expiresAt:string}>(shopId,path(invoiceId),{
        method:'POST',body:{ttlDays:ttl}
      });
      if(!result.url.startsWith('https://')&&!result.url.startsWith('http://127.0.0.1')){
        throw Error(tr('নিরাপদ HTTPS লিংক পাওয়া যায়নি।','Secure HTTPS link was not returned.'));
      }
      setIssued(result);setStatus(old=>({
        status:'ACTIVE',invoiceStatus:old?.invoiceStatus??'POSTED',
        issuedAt:new Date().toISOString(),expiresAt:result.expiresAt,
        lastAccessedAt:null,accessCount:0,urlAvailable:false
      }));
      setNotice(tr('নতুন লিংক তৈরি হয়েছে। এখনই কপি করুন; পরে আর URL দেখানো হবে না।',
        'Link created. Copy it now; the URL cannot be retrieved later.'));
    }catch(e){
      // A lost acknowledgement could have created a valid link; never auto-retry.
      setUnknown(true);setIssued(null);
      setError((e as Error).message+' · '+tr(
        'ফলাফল অনিশ্চিত। পুনরায় লিংক তৈরি করার আগে Status রিফ্রেশ করুন।',
        'Outcome uncertain. Refresh status before choosing to issue again.'));
    }finally{setBusy(false);}
  }
  async function copy(){
    if(!issued)return;
    try{
      if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');
      await navigator.clipboard.writeText(issued.url);
      setNotice(tr('লিংক কপি হয়েছে। কেবল অনুমোদিত গ্রাহককে দিন।',
        'Link copied. Share only with the authorized customer.'));
    }catch{
      setError(tr('স্বয়ংক্রিয় কপি হয়নি; নিচের লিংক নির্বাচন করে কপি করুন।',
        'Clipboard unavailable. Select and copy the link below.'));
    }
  }
  async function revoke(){
    if(busy||!status||status.status!=='ACTIVE')return;
    if(!window.confirm(tr('গ্রাহকের বর্তমান ডিজিটাল ইনভয়েস লিংক বাতিল করবেন?',
      'Revoke the current customer invoice link?')))return;
    setBusy(true);setError('');
    try{
      await orderApi<{revoked:true}>(shopId,path(invoiceId)+'/revoke',{method:'POST',body:{}});
      setIssued(null);setUnknown(false);setStatus(s=>s?{...s,status:'REVOKED'}:null);
      setNotice(tr('লিংক বাতিল হয়েছে।','Link revoked.'));
    }catch(e){
      setUnknown(true);setIssued(null);
      setError((e as Error).message+' · '+tr('Status রিফ্রেশ করুন।','Refresh status.'));
    }finally{setBusy(false);}
  }
  return <section className="customer-invoice-share" aria-label={tr('ডিজিটাল ইনভয়েস শেয়ার','Digital invoice sharing')}>
    <div className="customer-invoice-share-head"><h3><Link2 size={17}/>
      {tr('ডিজিটাল ইনভয়েস লিংক','Digital invoice link')}</h3>
      <button className="secondary" type="button" disabled={busy} onClick={()=>void reload()}>
        <RefreshCw size={14}/>{tr('অবস্থা রিফ্রেশ','Refresh status')}</button></div>
    <p className="customer-invoice-share-status" role="status">{tr('অবস্থা','Status')}: <b>{
      status?statusText[status.status][language]:tr('যাচাই হচ্ছে','Checking')}</b>
      {status?.expiresAt&&<span> · {tr('মেয়াদ','Expires')} {status.expiresAt.slice(0,10)}</span>}
      {status&&<small> · {tr('খোলা হয়েছে','Viewed')} {status.accessCount}</small>}
    </p>
    {status?.lastAccessedAt&&<p className="customer-invoice-share-muted">{tr('শেষ দেখা','Last opened')}: {
      new Date(status.lastAccessedAt).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</p>}
    {!issued&&status?.status==='ACTIVE'&&<p className="customer-invoice-share-muted">{tr(
      'আগের লিংক নিরাপত্তার কারণে আবার দেখানো যায় না। নতুন লিংক দিলে আগেরটি বাতিল হবে।',
      'For security, an existing bearer URL cannot be retrieved. Reissuing revokes it.')}</p>}
    {canIssueCustomerLink(invoiceStatus,active)&&<div className="customer-invoice-share-actions">
      <label>{tr('মেয়াদ','Validity')}
        <select value={ttl} disabled={busy||unknown} onChange={e=>setTtl(Number(e.target.value))}>
          {[1,7,30,90].map(n=><option value={n} key={n}>{n} {tr('দিন','days')}</option>)}
        </select></label>
      <button className="primary" type="button" disabled={busy||unknown||!status}
        onClick={()=>void issue()}>{tr('নতুন নিরাপদ লিংক','Issue secure link')}</button>
    </div>}
    {status?.status==='ACTIVE'&&<button className="secondary" type="button" disabled={busy||unknown}
      onClick={()=>void revoke()}><ShieldOff size={15}/>{tr('লিংক বাতিল করুন','Revoke link')}</button>}
    {issued&&<div className="customer-invoice-share-result">
      <button type="button" className="primary" disabled={busy} onClick={()=>void copy()}>
        <Copy size={15}/>{tr('নিরাপদ URL কপি','Copy secure URL')}</button>
      <input type="text" readOnly value={issued.url} aria-label={tr('শুধু অনুমোদিত গ্রাহকের লিংক','Customer-only link')}
        onFocus={e=>e.target.select()} onClick={e=>e.currentTarget.select()}/>
    </div>}
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success">{notice}</p>}
    <small className="customer-invoice-share-muted">{tr(
      'কপি করা URL-এ গোপন অ্যাক্সেস টোকেন আছে। SMS পাঠানো/ডেলিভারি এই বাটন নিশ্চিত করে না।',
      'The copied URL contains a private access token. Issuing it does not send or verify SMS delivery.')}</small>
  </section>;
}
