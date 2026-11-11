import React,{useEffect,useRef,useState} from 'react';
import {minorToTaka} from './dealer-contract-draft.js';
import {getRefundReviewSnapshot} from './saas-entitlement-review.js';
import {
 loadEntitlementPrices,loadPostedEntitlements,activateEntitlement,
 type PriceCertificate,type EntitlementPage,type EntitlementCommand
} from './saas-entitlement-admin-api.js';

/** Finance-only paid SaaS entitlement. Never Dealer commission or payout.
 * Refunds after activation flag review, never silently revoke access.
 */
export function SaasEntitlementPanel({enabled,sessionScope}:{
 enabled:boolean;sessionScope:string
}){
 const [ready,setReady]=useState(false);
 const [sources,setSources]=useState<PriceCertificate[]>([]);
 const [history,setHistory]=useState<EntitlementPage|null>(null);
 const [reviewOnly,setReviewOnly]=useState(false);
 const [priceCursor,setPriceCursor]=useState<string|null>(null);
 const [historyCursor,setHistoryCursor]=useState<string|null>(null);
 const [pageBusy,setPageBusy]=useState<'price'|'history'|null>(null);
 const [selected,setSelected]=useState('');
 const [reason,setReason]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [success,setSuccess]=useState('');
 const [revision,setRevision]=useState(0);
 const pending=useRef<EntitlementCommand|null>(null);
 const pendingNow=pending.current!==null;
 const review=getRefundReviewSnapshot(history?.items??[],reviewOnly);
 useEffect(()=>{
   let active=true;
   setReady(false);setSources([]);setHistory(null);setReviewOnly(false);setSelected('');
   setPriceCursor(null);setHistoryCursor(null);setPageBusy(null);
   setReason('');setConfirmed(false);setError('');setSuccess('');
   if(!enabled)return ()=>{active=false;};
   void Promise.all([loadEntitlementPrices(),loadPostedEntitlements()])
     .then(([prices,items])=>{
       if(active){
         setSources(prices.items);setHistory(items);
         setPriceCursor(prices.hasNext?prices.nextCursor:null);
         setHistoryCursor(items.hasNext?items.nextCursor:null);
         setReady(true);
       }
     }).catch(e=>{
       if(active)setError(e instanceof Error?e.message:'Entitlement authority যাচাই হয়নি');
     });
   return ()=>{active=false;};
 },[enabled,sessionScope]);
 useEffect(()=>{
   if(!pendingNow)return;
   const handler=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
   window.addEventListener('beforeunload',handler);
   return ()=>window.removeEventListener('beforeunload',handler);
 },[pendingNow,revision]);
 async function refresh(){
   const [prices,items]=await Promise.all([loadEntitlementPrices(),loadPostedEntitlements()]);
   setSources(prices.items);setHistory(items);
   setPriceCursor(prices.hasNext?prices.nextCursor:null);
   setHistoryCursor(items.hasNext?items.nextCursor:null);
 }
 async function loadMorePrices(){
   if(!priceCursor||pageBusy||busy||pendingNow)return;
   setPageBusy('price');setError('');
   try{
     const next=await loadEntitlementPrices(priceCursor);
     if(next.hasNext&&next.nextCursor===priceCursor)
       throw new Error('Price certificate pagination এগোয়নি।');
     setSources(previous=>[...previous,...next.items.filter(item=>
       !previous.some(existing=>existing.id===item.id))]);
     setPriceCursor(next.hasNext?next.nextCursor:null);
   }catch(e){
     setError(e instanceof Error?e.message:'আরও অনুমোদিত price certificate আনা যায়নি।');
   }finally{setPageBusy(null);}
 }
 async function loadMoreHistory(){
   if(!historyCursor||pageBusy||busy||pendingNow)return;
   setPageBusy('history');setError('');
   try{
     const next=await loadPostedEntitlements(historyCursor);
     if(next.hasNext&&next.nextCursor===historyCursor)
       throw new Error('Subscription history pagination এগোয়নি।');
     setHistory(previous=>previous?{...next,items:[
       ...previous.items,...next.items.filter(item=>
         !previous.items.some(existing=>existing.id===item.id))
     ]}:next);
     setHistoryCursor(next.hasNext?next.nextCursor:null);
   }catch(e){
     setError(e instanceof Error?e.message:'আরও subscription history আনা যায়নি।');
   }finally{setPageBusy(null);}
 }
 async function reloadRefundReview(){
   if(!enabled||!ready||pageBusy||busy||pendingNow)return;
   setPageBusy('history');setError('');
   try{
     const next=await loadPostedEntitlements();
     setHistory(next);
     setHistoryCursor(next.hasNext?next.nextCursor:null);
   }catch(e){
     setError(e instanceof Error?e.message:'Refund review source আবার যাচাই করা যায়নি।');
   }finally{setPageBusy(null);}
 }
 async function send(body:EntitlementCommand){
   setBusy(true);setError('');setSuccess('');
   try{
     await activateEntitlement(body);
     pending.current=null;setRevision(n=>n+1);
     setSuccess('Owner-approved paid period অনুযায়ী Shop entitlement সংরক্ষিত। Dealer commission/payout হয়নি।');
     await refresh();
   }catch(e){
     setError(e instanceof Error?e.message:'Entitlement status অনিশ্চিত—একই key দিয়ে Retry করুন');
   }finally{setBusy(false);}
 }
 function submit(e:React.FormEvent){
   e.preventDefault();
   if(!enabled||!ready||busy||pendingNow||!confirmed||reason.trim().length<8)return;
   const cert=sources.find(s=>s.id===selected);
   if(!cert||history?.items.some(h=>h.price_certificate_id===cert.id)){
     setError('Owner-approved price certificate নেই বা entitlement আগে চালু হয়েছে।');return;
   }
   const body:EntitlementCommand={
     receiptId:cert.receipt_id,priceCertificateId:cert.id,
     reason:reason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
   };
   pending.current=body;setRevision(n=>n+1);
   void send(body);
 }
 return <section className="od-private od-manual-evidence"
   aria-label="Owner-approved SaaS subscription entitlements">
   <h4>Paid SaaS Subscription Entitlement</h4>
   <p className="od-unavailable">
     মূল bKash Merchant/ব্যাংকের owner-certified receipt, পূর্ণ unrefunded collection
     এবং স্বাধীন owner-approved price ও নির্দিষ্ট service period মিললে তবেই
     মেয়াদ বাড়তে পারে। পুরোনো trial/manual মেয়াদ কখনো কমানো যাবে না।
     নতুন মেয়াদ শেষ হবে Bangladesh time অনুযায়ী নির্ধারিত period-এর শেষে।
     এটি payment gateway verification নয়, Dealer commission বা payout-ও নয়।
   </p>
   {!enabled&&<p role="status">Subscription activation permission gate বন্ধ।</p>}
   {error&&<p role="alert" className="od-error">{error}</p>}
   {success&&<p role="status" className="od-success">{success}</p>}
   {pendingNow&&<div className="od-warning" role="status">
     আগের activation result অনিশ্চিত। নতুন অনুরোধ বন্ধ; একই requestKey দিয়ে Retry করুন।
     <button type="button" className="od-secondary" disabled={busy||!ready}
       onClick={()=>pending.current&&void send(pending.current)}>
       একই Subscription Activation Retry
     </button>
   </div>}
   {ready&&<div className="od-manual-forms">
     <div className="od-contract">
       <h4>Owner-approved paid period ও charge</h4>
       {sources.map(p=><article className="od-contract" key={p.id}>
         <strong>Shop: {p.shop_id}</strong>
         <small>Original receipt: {p.receipt_id}</small>
         <span>Approved price ৳{minorToTaka(p.price_minor)}</span>
         <small>Period: {p.subscription_from} — {p.subscription_to} (end exclusive)</small>
         <button type="button" className="od-secondary"
           disabled={busy||pendingNow||history?.items.some(a=>a.receipt_id===p.receipt_id)}
           onClick={()=>{setSelected(p.id);setReason('');setConfirmed(false);setError('');}}>
           স্বাধীন Paid Subscription activation-এর জন্য নির্বাচন
         </button>
       </article>)}
       {sources.length===0&&<p>Owner-approved subscription charge নেই—activation সম্ভব নয়।</p>}
       {priceCursor&&<button type="button" className="od-secondary"
         disabled={pageBusy!==null||busy||pendingNow}
         onClick={()=>void loadMorePrices()}>
         {pageBusy==='price'?'লোড হচ্ছে…':'আরও অনুমোদিত মূল্য দেখুন'}
       </button>}
       <h4>Activated subscription history</h4>
       <button type="button" className="od-secondary"
         disabled={pageBusy!==null||busy||pendingNow}
         onClick={()=>void reloadRefundReview()}>
         {pageBusy==='history'?'রিফ্রেশ হচ্ছে…':'রিফান্ড স্ট্যাটাস রিফ্রেশ'}
       </button>
       <small>রিফ্রেশ করলে নতুন করে প্রথম ২০টি history record আসে।
         আগের পৃষ্ঠা পুনরায় দেখতে Load More ব্যবহার করুন।</small>
       <label className="od-confirm">
         <input type="checkbox" checked={reviewOnly}
           onChange={e=>setReviewOnly(e.target.checked)}/>
         শুধু Refund Review প্রয়োজন দেখুন
       </label>
       <p role="status">
         লোড হওয়া {review.loadedCount}টি activation-এর মধ্যে
         Refund Review প্রয়োজন {review.reviewCount}টি;
         refund ৳{minorToTaka(review.refundedMinor)},
         অবশিষ্ট net receipt ৳{minorToTaka(review.remainingMinor)}।
         এটি কেবল review queue—settlement verification,
         Dealer commission বা payout নয়।
         {historyCursor?' আরও history থাকতে পারে; এটি মোট সংখ্যার হিসাব নয়।':''}
       </p>
       {review.rows.map(a=><article key={a.id} className="od-contract">
         <strong>Shop: {a.shop_id}</strong>
         <small>Receipt: {a.receipt_id}</small>
         <span>৳{minorToTaka(a.paid_price_minor)} · Until {a.new_until}</span>
         <small>আগের মেয়াদ: {a.old_until}</small>
         {a.review_status==='REFUND_REVIEW_REQUIRED'?
           <p role="status" className="od-warning">
             Refund review প্রয়োজন: ৳{minorToTaka(a.refunded_minor)}।
             Net after refund: ৳{minorToTaka(
               (BigInt(a.paid_price_minor)-BigInt(a.refunded_minor)).toString())}।
             গ্রাহকের subscription স্বয়ংক্রিয়ভাবে বাতিল হয়নি।
           </p>:
           <small>Unrefunded paid receipt — Dealer payable নয়</small>}
       </article>)}
       {history?.items.length===0&&<p>কোনো owner-priced subscription activation নেই।</p>}
       {reviewOnly&&review.rows.length===0&&history?.items.length!==0&&
         <p>লোড হওয়া activation-এ Refund Review নেই।
           আরও history থাকলে নিচের বাটনে দেখুন।</p>}
       {historyCursor&&<button type="button" className="od-secondary"
         disabled={pageBusy!==null||busy||pendingNow}
         onClick={()=>void loadMoreHistory()}>
         {pageBusy==='history'?'লোড হচ্ছে…':'আরও activation history দেখুন'}
       </button>}
     </div>
     <form className="od-action-form od-contract" onSubmit={submit}>
       <h4>স্বতন্ত্র Finance entitlement activation</h4>
       <label>নির্বাচিত Owner-approved price UUID
         <input required readOnly value={selected} placeholder="বামের price certificate নির্বাচন করুন"/>
       </label>
       <label>Paid period/Shop যাচাই ও audit কারণ
         <textarea required minLength={8} maxLength={500} value={reason}
           disabled={busy||pendingNow} onChange={e=>setReason(e.target.value)}/>
       </label>
       <p>Shop, price, original paid period, active_until ও refund status পরিবর্তন করা যায় না।
         Server ও database source থেকে হিসাব করবে; refund থাকলে activation আটকে যাবে।
       </p>
       <label className="od-confirm"><input type="checkbox" checked={confirmed}
         disabled={busy||pendingNow} onChange={e=>setConfirmed(e.target.checked)}/>
         আমি আগের maker/reviewer/Finance/clearing/receipt operator বা price issuer নই।
         এটি শুধু approved Shop subscription; Dealer earnings বা payout নয়।
       </label>
       <button type="submit" className="od-primary"
         disabled={!selected||!confirmed||busy||pendingNow}>
         Approved Paid Subscription Activate
       </button>
     </form>
   </div>}
 </section>;
}
