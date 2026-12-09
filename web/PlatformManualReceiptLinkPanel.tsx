import React,{useEffect,useRef,useState}from'react';
import{manualPlanLinkItem,manualPlanLinkPage,
 type ManualPlanLinkItem}from'../src/manual-plan-receipt-binding-schema.js';
import{useLanguage}from'./i18n.js';
import'./platform-manual-receipt-link.css';
type Pending={requestKey:string;planRequestId:string;receiptId:string;
 priceCertificateId:string;reason:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const taka=(minor:string)=>'৳'+(BigInt(minor)/100n).toString()+'.'+
 (BigInt(minor)%100n).toString().padStart(2,'0');
const url='/api/platform/subscription-manual-receipt-links';
async function api(path:string,init:RequestInit={}){
 const r=await fetch(path,{...init,cache:'no-store',credentials:'same-origin',redirect:'error',
  headers:{Accept:'application/json','x-ozzyl-client':'1',...(init.headers??{})}});
 if(!r.ok)throw Error('HTTP_'+r.status);
 return r.json()as Promise<unknown>;
}
/** Finance-only, original owner-reviewed manual evidence; not PSP verification. */
export function PlatformManualReceiptLinkPanel(){
 const{language}=useLanguage(),bn=language==='bn';
 const[items,setItems]=useState<ManualPlanLinkItem[]>([]);
 const[enabled,setEnabled]=useState(false);
 const[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const[error,setError]=useState(''),[message,setMessage]=useState('');
 const[before,setBefore]=useState<string|null>(null);
 const[requestId,setRequestId]=useState(''),[receiptId,setReceiptId]=useState('');
 const[priceId,setPriceId]=useState(''),[reason,setReason]=useState('');
 const[accepted,setAccepted]=useState(false),[pending,setPending]=useState<Pending|null>(null);
 const live=useRef(true),seq=useRef(0),submitting=useRef(false);
 useEffect(()=>{live.current=true;return()=>{live.current=false;seq.current++;};},[]);
 async function load(after:string|null=null){
  const n=++seq.current;setLoading(true);setError('');
  try{
   const q=new URLSearchParams({limit:'20'});if(after)q.set('beforeId',after);
   const data=manualPlanLinkPage.parse(await api(url+'?'+q));
   if(data.hasNext!==Boolean(data.nextCursor)||(
    data.hasNext&&data.nextCursor!==data.items.at(-1)?.linkId))
     throw Error('UNTRUSTED_BINDING_CURSOR');
   if(n!==seq.current||!live.current)return;
   setItems(previous=>after?[...previous,...data.items.filter(i=>
    !previous.some(p=>p.linkId===i.linkId))]:data.items);
   setBefore(data.nextCursor);setEnabled(data.bindingEnabled);
  }catch{
   if(n===seq.current&&live.current){setItems([]);setBefore(null);setEnabled(false);
    setError(bn?'Finance link তালিকা যাচাই করা যায়নি। অনুমতি বা session পরীক্ষা করুন।':
     'Cannot verify Finance links. Check your authorization or session.');}
  }finally{if(n===seq.current&&live.current)setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 const valid=enabled&&!loading&&!busy&&!pending&&uuid.test(requestId)&&uuid.test(receiptId)&&
  uuid.test(priceId)&&reason.trim().length>=12&&reason.trim().length<=500&&accepted;
 async function submit(payload:Pending){
  if(submitting.current||!enabled||loading)return;
  submitting.current=true;setBusy(true);setError('');setMessage('');setPending(payload);
  try{
   const result=manualPlanLinkItem.parse(await api(url,{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}));
   if(result.planRequestId!==payload.planRequestId||
      result.receiptId!==payload.receiptId||
      result.priceCertificateId!==payload.priceCertificateId||
      result.providerAuthenticated||result.linkChangesSubscription||
      result.commissionPosted||result.payoutAuthorized)
    throw Error('INVALID_BINDING_RESPONSE');
   if(!live.current)return;
   setPending(null);setRequestId('');setReceiptId('');setPriceId('');
   setReason('');setAccepted(false);
   setMessage(bn?'Owner-reviewed source যুক্ত হয়েছে। কোনো renewal/payment/commission পোস্ট হয়নি।':
    'Manual source linked. No renewal, PSP payment or commission was posted.');
   void load();
  }catch{
   if(live.current)setError(bn?
    'Server-এর নিশ্চিত উত্তর পাওয়া যায়নি। একই Request Retry করুন; নতুন Key বানাবেন না।':
    'Server result uncertain. Retry the same request key without changing details.');
  }finally{submitting.current=false;if(live.current)setBusy(false);}
 }
 function start(){
  if(!valid||submitting.current||!globalThis.crypto?.randomUUID)return;
  void submit({planRequestId:requestId.toLowerCase(),receiptId:receiptId.toLowerCase(),priceCertificateId:priceId.toLowerCase(),
   requestKey:crypto.randomUUID().replaceAll('-',''),reason:reason.trim()});
 }
 return <section className="panel com01-manual-bind" aria-label={bn?'Manual Receipt Binding':'Manual Receipt Binding'}>
  <div className="com01-bind-head"><div>
   <h2>{bn?'Plan Request ↔ Original Receipt Link (Finance)':'Plan Request ↔ Original Receipt Link (Finance)'}</h2>
   <p>{bn?
    'শুধু Owner-reviewed original statement source-এর নির্দিষ্ট পরিচয় যুক্ত করা যায়। এটি provider verification, paid subscription বা payout নয়।':
    'Associates original owner-reviewed evidence only. Not PSP verification, payment, renewal or payout.'}</p>
  </div><button className="secondary" type="button" onClick={()=>void load()} disabled={loading||busy}>
    {bn?'রিফ্রেশ':'Refresh'}</button></div>
  {loading&&<p role="status">{bn?'Source যাচাই হচ্ছে…':'Checking source…'}</p>}
  {error&&<p role="alert" className="com01-bind-error">{error}</p>}
  {message&&<p role="status">{message}</p>}
  {!loading&&!enabled&&<p>{bn?'Operator source binding চালু করেননি; এখানে কোনো পরিবর্তন করা যাবে না।':
   'Source binding has not been enabled by the operator.'}</p>}
  {enabled&&<div className="com01-bind-form">
   <label>{bn?'Unpaid Plan Request ID':'Unpaid Plan Request ID'}
    <input value={requestId} onChange={e=>setRequestId(e.target.value.trim())}
     disabled={busy||Boolean(pending)} autoComplete="off" placeholder="UUID"/></label>
   <label>{bn?'Original SaaS Receipt ID':'Original SaaS Receipt ID'}
    <input value={receiptId} onChange={e=>setReceiptId(e.target.value.trim())}
     disabled={busy||Boolean(pending)} autoComplete="off" placeholder="UUID"/></label>
   <label>{bn?'Owner-approved Charge Certificate ID':'Owner-approved Charge Certificate ID'}
    <input value={priceId} onChange={e=>setPriceId(e.target.value.trim())}
     disabled={busy||Boolean(pending)} autoComplete="off" placeholder="UUID"/></label>
   <label>{bn?'Source cross-check ও পৃথক Finance approval নোট':'Source review and separate Finance approval note'}
    <textarea value={reason} onChange={e=>setReason(e.target.value)}
     disabled={busy||Boolean(pending)} rows={2} maxLength={500}/></label>
   <label className="com01-bind-confirm"><input type="checkbox" checked={accepted}
    onChange={e=>setAccepted(e.target.checked)} disabled={busy||Boolean(pending)}/>
    {bn?'আমি জানি এটি verified payment/renewal নয়; original source পরিচয় মিলিয়ে যুক্ত করছি।':
     'I understand this links original evidence, not a verified payment or renewal.'}</label>
   {pending?<div className="com01-bind-actions">
    <button type="button" disabled={busy||loading} onClick={()=>void submit(pending)}>
     {bn?'একই Request Retry':'Retry same request'}</button>
    <button type="button" className="secondary" disabled={busy} onClick={()=>{
     setPending(null);setError(bn?'আগের ফল নিশ্চিত না হওয়া পর্যন্ত নতুন bind করবেন না। Refresh করে দেখুন।':
      'Verify the previous outcome before creating another binding.');}}>
      {bn?'Cancel / Verify':'Cancel / Verify'}</button>
   </div>:<button type="button" disabled={!valid} onClick={start}>
    {bn?'Original Source যুক্ত করুন':'Link original source'}</button>}
  </div>}
  <div className="com01-bind-items">
   <h3>{bn?'সংরক্ষিত immutable source links':'Immutable manual-source links'}</h3>
   {!loading&&!error&&!items.length&&<p>{bn?'এখনো কোনো source link নেই।':'No manual-source links yet.'}</p>}
   {items.map(i=><article key={i.linkId}>
    <strong>{i.planId} · v{i.planVersion} · {taka(i.amountMinor)}</strong>
    <small>Plan: {i.planRequestId} · Receipt: {i.receiptId}</small>
    <p>{bn?'Owner-reviewed, PSP verified নয়':'Owner-reviewed, not PSP verified'} ·
     {i.hasRefund?(bn?' Refund review প্রয়োজন':' Refund review required'):
       (bn?' Refund event নেই':' No refund event')} ·
     {i.hasActivation?(bn?' ঐতিহাসিক activation আছে':' Historical activation exists'):
       (bn?' Activation নেই':' No activation')}</p>
   </article>)}
   {before&&<button className="secondary" type="button" disabled={loading}
     onClick={()=>void load(before)}>{bn?'আরও দেখুন':'Load more'}</button>}
  </div>
 </section>;
}
