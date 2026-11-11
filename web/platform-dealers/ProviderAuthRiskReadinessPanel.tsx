import {useLanguage} from '../i18n.js';
import React,{useEffect,useState} from 'react';
import {
 loadProviderAuthRiskReadiness,type ProviderRiskPage
} from './provider-auth-risk-readiness-api.js';

const riskDescriptions:Record<string,import('../i18n.js').TranslationKey>={
 REVOKED_EVIDENCE:'providerRisk.revoked',
 REJECTED_EVIDENCE:'providerRisk.rejected',
 FINGERPRINT_REUSED_ACROSS_REQUESTS:'providerRisk.fingerprint',
 CLAIM_METADATA_MISMATCH:'providerRisk.claim',
 PENDING_INDEPENDENT_REVIEW:'providerRisk.pending',
 STALE_UNAUTHENTICATED_EVIDENCE:'providerRisk.old',
 HELD_AWAITING_PROVIDER_AUTH:'providerRisk.held',
};
const reviewDescriptions:Record<string,import('../i18n.js').TranslationKey>={
 PENDING_REVIEW:'providerRisk.reviewPending',
 HOLD_FOR_PROVIDER_AUTHENTICATION:'providerRisk.reviewHeld',
 REJECT_EVIDENCE:'providerRisk.reviewRejected',
 REVOKE_EVIDENCE:'providerRisk.reviewRevoked',
};
/** Read-only risk triage; there is deliberately no "Verify" or "Pay" control. */
export function ProviderAuthRiskReadinessPanel({enabled,sessionScope}:{
 enabled:boolean;sessionScope:string
}){
 const {t}=useLanguage();
 const [page,setPage]=useState<ProviderRiskPage|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
   let alive=true;setPage(null);setError('');setBusy(false);
   if(!enabled)return ()=>{alive=false;};
   void loadProviderAuthRiskReadiness().then(data=>{
     if(alive)setPage(data);
   }).catch(e=>{if(alive)setError(t('providerRisk.error'));});
   return ()=>{alive=false;};
 },[enabled,sessionScope]);
 async function refresh(){
   if(busy)return;setBusy(true);setError('');
   try{setPage(await loadProviderAuthRiskReadiness());}
   catch(e){setError(t('providerRisk.error'));}
   finally{setBusy(false);}
 }
 async function more(){
   if(!page?.nextCursor||busy)return;
   setBusy(true);setError('');
   try{
     const next=await loadProviderAuthRiskReadiness(page.nextCursor);
     setPage(old=>old?{...next,items:[...old.items,...next.items.filter(n=>
       !old.items.some(v=>v.submission_id===n.submission_id))]}:next);
   }catch(e){setError(t('providerRisk.pagination'));}
   finally{setBusy(false);}
 }
 return <section className="od-private od-manual-evidence"
   aria-label="CP78 external provider authentication risk">
   <h4>{t('providerRisk.title')}</h4>
   <p className="od-unavailable">{t('providerRisk.disclaimer')}</p>
   {!enabled&&<p role="status">{t('providerRisk.gate')}</p>}
   {error&&<p role="alert" className="od-error">{error}</p>}
   {page&&<div className="od-manual-forms">
     <div className="od-contract">
       <h4>{t('providerRisk.connectors')}</h4>
       <p>{t('providerRisk.bank')} — {t('providerRisk.adapterNotConfigured')}, {t('providerRisk.noAuth')}</p>
       <p>bKash Merchant — {t('providerRisk.adapterNotConfigured')}, {t('providerRisk.noAuth')}</p>
       <p>{t('providerRisk.verified')}</p>
       <button type="button" className="od-secondary" disabled={busy}
         onClick={()=>void refresh()}>{t('providerRisk.refresh')}</button>
     </div>
     <div className="od-contract">
       <h4>{t('providerRisk.signals')}</h4>
       {page.items.map(item=><article className="od-contract" key={item.submission_id}>
         <strong>{t('providerRisk.evidence')}: {item.submission_id}</strong>
         <small>{t('providerRisk.request')}: {item.proof_request_id} · {t('providerRisk.shop')}: {item.shop_id}</small>
         <span>{t('providerRisk.risk')}: {t(riskDescriptions[item.risk_status]??'providerRisk.unknown')}</span>
         <p>{t(riskDescriptions[item.risk_status]??'providerRisk.unknown')}</p>
         <small>{t('providerRisk.finance')}: {t(reviewDescriptions[item.review_status]??'providerRisk.reviewUnknown')}</small>
         <small>{t('providerRisk.matching')}:
           {item.amount_matches&&item.channel_matches&&item.reference_matches&&
            item.settled_at_matches?t('providerRisk.matched'):
            t('providerRisk.mismatch')}
         </small>
         {item.fingerprint_reused_across_requests&&
           <p role="status">{t('providerRisk.reused')}</p>}
         {item.awaiting_more_than_seven_days&&
           <p>{t('providerRisk.stale')}</p>}
       </article>)}
       {!page.items.length&&<p>{t('providerRisk.empty')}</p>}
       {page.hasNext&&<button type="button" className="od-secondary"
         disabled={busy} onClick={()=>void more()}>{t('providerRisk.more')}</button>}
     </div>
   </div>}
 </section>;
}
