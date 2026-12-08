import React,{useEffect,useRef,useState}from'react';
import{renewalEvidencePage,type RenewalEvidencePage}from'../src/renewal-evidence-schema.js';
import{useLanguage}from'./i18n.js';
import'./platform-renewal-evidence.css';
type Cursor={beforeAt:string;beforeId:string};
const taka=(minor:string)=>'৳'+(BigInt(minor)/100n).toString()+'.'+
 (BigInt(minor)%100n).toString().padStart(2,'0');
export function PlatformRenewalEvidencePanel(){
 const{language,number}=useLanguage(),bn=language==='bn';
 const [rows,setRows]=useState<RenewalEvidencePage['items']>([]);
 const [cursor,setCursor]=useState<Cursor|null>(null);
 const [error,setError]=useState(''),[loading,setLoading]=useState(false);
 const count=useRef(0),live=useRef(true);
 useEffect(()=>{live.current=true;return()=>{live.current=false;count.current++};},[]);
 async function load(before:Cursor|null=null){
  const seq=++count.current;setLoading(true);setError('');
  const params=new URLSearchParams({limit:'20'});
  if(before){params.set('beforeAt',before.beforeAt);params.set('beforeId',before.beforeId);}
  try{
   const r=await fetch('/api/platform/subscription-renewal-evidence?'+params,{
    credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:{Accept:'application/json','x-ozzyl-client':'1'}});
   if(!r.ok)throw Error('RENEWAL_EVIDENCE_UNAVAILABLE');
   const data=renewalEvidencePage.parse(await r.json());
   if(data.hasNext!==Boolean(data.nextCursor)||
      (data.hasNext&&(
       data.nextCursor?.beforeId!==data.items.at(-1)?.requestId||
       data.nextCursor?.beforeAt!==data.items.at(-1)?.createdAt)))
    throw Error('INVALID_RENEWAL_EVIDENCE_CURSOR');
   if(live.current&&seq===count.current){
    setRows(current=>before?[...current,...data.items.filter(x=>!current.some(y=>y.requestId===x.requestId))]:data.items);
    setCursor(data.nextCursor);
   }
  }catch{
   if(live.current&&seq===count.current){
    setRows([]);setCursor(null);
    setError(bn?'Finance অনুমতি বা নিরাপদ reconciliation source যাচাই করা যায়নি।':
     'Finance permission or reconciliation source unavailable.');
   }
  }finally{if(live.current&&seq===count.current)setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 return <section className="panel com01-renewal-review" aria-label={bn?'Renewal প্রমাণ মিল যাচাই':'Renewal evidence comparison'}>
  <div className="com01-renewal-review-head">
   <div><h2>{bn?'Renewal প্রমাণ মিল যাচাই (Finance)':'Renewal evidence review (Finance)'}</h2>
    <p>{bn?'দোকান, মেয়াদ ও টাকার মিল কেবল সম্ভাব্য সূত্র। এটি payment verification, renewal approval বা commission নয়।':
    'Matching shops, terms and amounts are only candidate signals—not verified payment, renewal or commission.'}</p>
   </div><button type="button" className="secondary" disabled={loading}
     onClick={()=>void load()}>{bn?'রিফ্রেশ':'Refresh'}</button>
  </div>
  {loading&&<p role="status">{bn?'তথ্য যাচাই হচ্ছে…':'Checking evidence…'}</p>}
  {error&&<p role="alert">{error}</p>}
  {!loading&&!error&&rows.length===0&&<p>{bn?'কোনো unpaid plan request পাওয়া যায়নি।':
   'No unpaid plan request yet.'}</p>}
  {rows.length>0&&<div className="com01-renewal-evidence-list">
   {rows.map(row=><article className="com01-renewal-evidence-item" key={row.requestId}>
    <strong>{row.shopName}</strong><small>{row.requestId}</small>
    <p>{row.planId} · v{number(row.planVersion)} · {number(row.billingMonths)} {bn?'মাস':'months'} · {taka(row.amountMinor)}</p>
    <p><b>{bn?'মিলতে পারে এমন internal receipt':'Matching internal receipt candidates'}:</b>
     {' '}{number(row.matchingInternalReceiptCount)} ·
     {' '}{bn?'Refund ছাড়া':'Unrefunded'} {number(row.matchingUnrefundedReceiptCount)} ·
     {' '}{bn?'Owner charge':'Owner charge'} {number(row.matchingOwnerChargeCount)} ·
     {' '}{bn?'Activation':'Activation'} {number(row.matchingActivationCount)}</p>
    <p className="com01-renewal-blocker">{bn?
      'অবস্থা: Unpaid/Unlinked। Provider verification, authoritative link এবং Finance approval ছাড়া মেয়াদ বা কমিশন পরিবর্তন হবে না।':
      'Status: Unpaid/Unlinked. No renewal or commission without provider verification, authoritative binding and Finance approval.'}</p>
   </article>)}
  </div>}
  {cursor&&<button type="button" className="secondary" disabled={loading}
    onClick={()=>void load(cursor)}>{bn?'আরও দেখুন':'Load more'}</button>}
 </section>;
}
