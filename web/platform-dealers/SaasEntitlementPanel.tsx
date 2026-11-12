import React,{useEffect,useRef,useState} from 'react';
import {minorToTaka} from './dealer-contract-draft.js';
import {useLanguage} from '../i18n.js';
import {safeDealerDisplayError} from './dealer-display-error.js';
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
 const {t}=useLanguage();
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
       if(active)setError(safeDealerDisplayError(e,t,'entitlement.authError'));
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
       throw new Error(t('entitlement.priceCursorError'));
     setSources(previous=>[...previous,...next.items.filter(item=>
       !previous.some(existing=>existing.id===item.id))]);
     setPriceCursor(next.hasNext?next.nextCursor:null);
   }catch(e){
     setError(safeDealerDisplayError(e,t,'entitlement.morePricesError'));
   }finally{setPageBusy(null);}
 }
 async function loadMoreHistory(){
   if(!historyCursor||pageBusy||busy||pendingNow)return;
   setPageBusy('history');setError('');
   try{
     const next=await loadPostedEntitlements(historyCursor);
     if(next.hasNext&&next.nextCursor===historyCursor)
       throw new Error(t('entitlement.historyCursorError'));
     setHistory(previous=>previous?{...next,items:[
       ...previous.items,...next.items.filter(item=>
         !previous.items.some(existing=>existing.id===item.id))
     ]}:next);
     setHistoryCursor(next.hasNext?next.nextCursor:null);
   }catch(e){
     setError(safeDealerDisplayError(e,t,'entitlement.moreHistoryError'));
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
     setError(safeDealerDisplayError(e,t,'entitlement.refundSourceError'));
   }finally{setPageBusy(null);}
 }
 async function send(body:EntitlementCommand){
   setBusy(true);setError('');setSuccess('');
   try{
     await activateEntitlement(body);
     pending.current=null;setRevision(n=>n+1);
     setSuccess(t('entitlement.saved'));
     await refresh();
   }catch(e){
     setError(safeDealerDisplayError(e,t,'entitlement.uncertain'));
   }finally{setBusy(false);}
 }
 function submit(e:React.FormEvent){
   e.preventDefault();
   if(!enabled||!ready||busy||pendingNow||!confirmed||reason.trim().length<8)return;
   const cert=sources.find(s=>s.id===selected);
   if(!cert||history?.items.some(h=>h.price_certificate_id===cert.id)){
     setError(t('entitlement.priceMissing'));return;
   }
   const body:EntitlementCommand={
     receiptId:cert.receipt_id,priceCertificateId:cert.id,
     reason:reason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
   };
   pending.current=body;setRevision(n=>n+1);
   void send(body);
 }
 return <section className="od-private od-manual-evidence"
   aria-label={t('entitlement.section')}>
   <h4>{t('entitlement.title')}</h4>
   <p className="od-unavailable">{t('entitlement.disclaimer')}</p>
   {!enabled&&<p role="status">{t('entitlement.disabled')}</p>}
   {error&&<p role="alert" className="od-error">{error}</p>}
   {success&&<p role="status" className="od-success">{success}</p>}
   {pendingNow&&<div className="od-warning" role="status">
     {t('entitlement.pending')}
     <button type="button" className="od-secondary" disabled={busy||!ready}
       onClick={()=>pending.current&&void send(pending.current)}>
       {t('entitlement.retry')}
     </button>
   </div>}
   {ready&&<div className="od-manual-forms">
     <div className="od-contract">
       <h4>{t('entitlement.prices')}</h4>
       {sources.map(p=><article className="od-contract" key={p.id}>
         <strong>{t('entitlement.shop')}: {p.shop_id}</strong>
         <small>{t('entitlement.originalReceipt')}: {p.receipt_id}</small>
         <span>{t('entitlement.approvedPrice')} ৳{minorToTaka(p.price_minor)}</span>
         <small>{t('entitlement.period')}: {p.subscription_from} — {p.subscription_to} ({t('entitlement.endExclusive')})</small>
         <button type="button" className="od-secondary"
           disabled={busy||pendingNow||history?.items.some(a=>a.receipt_id===p.receipt_id)}
           onClick={()=>{setSelected(p.id);setReason('');setConfirmed(false);setError('');}}>
           {t('entitlement.choose')}
         </button>
       </article>)}
       {sources.length===0&&<p>{t('entitlement.noPrices')}</p>}
       {priceCursor&&<button type="button" className="od-secondary"
         disabled={pageBusy!==null||busy||pendingNow}
         onClick={()=>void loadMorePrices()}>
         {t(pageBusy==='price'?'entitlement.loading':'entitlement.morePrices')}
       </button>}
       <h4>{t('entitlement.history')}</h4>
       <button type="button" className="od-secondary"
         disabled={pageBusy!==null||busy||pendingNow}
         onClick={()=>void reloadRefundReview()}>
         {t(pageBusy==='history'?'entitlement.refreshing':'entitlement.refreshRefund')}
       </button>
       <small>{t('entitlement.refreshNote')}</small>
       <label className="od-confirm">
         <input type="checkbox" checked={reviewOnly}
           onChange={e=>setReviewOnly(e.target.checked)}/>
         {t('entitlement.reviewOnly')}
       </label>
       <p role="status">
         {t('entitlement.loaded')}: {review.loadedCount}; {t('entitlement.reviewRequired')}: {review.reviewCount};
         {t('entitlement.refunded')}: ৳{minorToTaka(review.refundedMinor)};
         {t('entitlement.netReceipt')}: ৳{minorToTaka(review.remainingMinor)}. {t('entitlement.queueOnly')}
         {historyCursor?' '+t('entitlement.moreMayExist'):''}
       </p>
       {review.rows.map(a=><article key={a.id} className="od-contract">
         <strong>{t('entitlement.shop')}: {a.shop_id}</strong>
         <small>{t('entitlement.receipt')}: {a.receipt_id}</small>
         <span>৳{minorToTaka(a.paid_price_minor)} · {t('entitlement.until')}: {a.new_until}</span>
         <small>{t('entitlement.previousUntil')}: {a.old_until}</small>
         {a.review_status==='REFUND_REVIEW_REQUIRED'?
           <p role="status" className="od-warning">
             {t('entitlement.reviewRequired')}: ৳{minorToTaka(a.refunded_minor)}.
             {t('entitlement.netAfterRefund')}: ৳{minorToTaka(
               (BigInt(a.paid_price_minor)-BigInt(a.refunded_minor)).toString())}।
             {t('entitlement.notRevoked')}
           </p>:
           <small>{t('entitlement.unrefunded')}</small>}
       </article>)}
       {history?.items.length===0&&<p>{t('entitlement.noHistory')}</p>}
       {reviewOnly&&review.rows.length===0&&history?.items.length!==0&&
         <p>{t('entitlement.noReview')}</p>}
       {historyCursor&&<button type="button" className="od-secondary"
         disabled={pageBusy!==null||busy||pendingNow}
         onClick={()=>void loadMoreHistory()}>
         {t(pageBusy==='history'?'entitlement.loading':'entitlement.moreHistory')}
       </button>}
     </div>
     <form className="od-action-form od-contract" onSubmit={submit}>
       <h4>{t('entitlement.formTitle')}</h4>
       <label>{t('entitlement.selected')}
         <input required readOnly value={selected} placeholder={t('entitlement.pick')}/>
       </label>
       <label>{t('entitlement.reason')}
         <textarea required minLength={8} maxLength={500} value={reason}
           disabled={busy||pendingNow} onChange={e=>setReason(e.target.value)}/>
       </label>
       <p>{t('entitlement.immutable')}</p>
       <label className="od-confirm"><input type="checkbox" checked={confirmed}
         disabled={busy||pendingNow} onChange={e=>setConfirmed(e.target.checked)}/>
         {t('entitlement.confirm')}
       </label>
       <button type="submit" className="od-primary"
         disabled={!selected||!confirmed||busy||pendingNow}>
         {t('entitlement.submit')}
       </button>
     </form>
   </div>}
 </section>;
}
