import React,{useEffect,useRef,useState} from 'react';
import {
  loadIndependentEvidenceReviews,recordIndependentEvidenceReview,
  type IndependentReviewCommand,type IndependentReviewPage,type IndependentReviewSource
} from './saas-evidence-independent-review-api.js';
import {useLanguage,type TranslationKey} from '../i18n.js';

type Action=IndependentReviewCommand['action'];
const statusLabels:Record<IndependentReviewSource['review_status'],TranslationKey>={
  PENDING_REVIEW:'indReview.pendingStatus',
  HOLD_FOR_PROVIDER_AUTHENTICATION:'indReview.hold',
  REJECT_EVIDENCE:'indReview.reject',
  REVOKE_EVIDENCE:'indReview.revoke'
};
const actionLabels:Record<Action,'indReview.hold'|'indReview.reject'|'indReview.revoke'>={
 HOLD_FOR_PROVIDER_AUTHENTICATION:'indReview.hold',
 REJECT_EVIDENCE:'indReview.reject',
 REVOKE_EVIDENCE:'indReview.revoke'
};
export function SaasEvidenceIndependentReviewPanel({enabled,sessionScope}:{
 enabled:boolean;sessionScope:string
}){
 const {t}=useLanguage();
 const [page,setPage]=useState<IndependentReviewPage|null>(null);
 const [selected,setSelected]=useState('');
 const [action,setAction]=useState<Action>('HOLD_FOR_PROVIDER_AUTHENTICATION');
 const [reason,setReason]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [ready,setReady]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [revision,setRevision]=useState(0);
 const pending=useRef<IndependentReviewCommand|null>(null);
 const hasPending=pending.current!==null;
 useEffect(()=>{
   let alive=true;
   pending.current=null;setRevision(n=>n+1);setReady(false);setBusy(false);
   setPage(null);setSelected('');setReason('');setConfirmed(false);
   setAction('HOLD_FOR_PROVIDER_AUTHENTICATION');setError('');setNotice('');
   if(!enabled)return ()=>{alive=false;};
   void loadIndependentEvidenceReviews().then(result=>{
     if(alive){setPage(result);setReady(true);}
   }).catch(e=>{if(alive)setError(t('indReview.loadError'));});
   return ()=>{alive=false;};
 },[enabled,sessionScope]);
 useEffect(()=>{
   if(!hasPending)return;
   const blocker=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
   window.addEventListener('beforeunload',blocker);
   return ()=>window.removeEventListener('beforeunload',blocker);
 },[hasPending,revision]);
 async function refresh(){
   const data=await loadIndependentEvidenceReviews();
   setPage(data);setSelected('');setReason('');setConfirmed(false);
 }
 async function send(command:IndependentReviewCommand){
   setBusy(true);setError('');setNotice('');
   try{
     const result=await recordIndependentEvidenceReview(command);
     pending.current=null;setRevision(n=>n+1);
     setNotice(t(statusLabels[result.status])+' — '+t('indReview.recorded'));
     await refresh();
   }catch(e){setError(t('indReview.uncertain'));}
   finally{setBusy(false);}
 }
 function submit(e:React.FormEvent){
   e.preventDefault();
   const source=page?.items.find(i=>i.submission_id===selected);
   if(!enabled||!ready||busy||hasPending||!confirmed||reason.trim().length<12||
      !source||source.review_status==='REJECT_EVIDENCE'||
      source.review_status==='REVOKE_EVIDENCE'||
      (source.review_status==='HOLD_FOR_PROVIDER_AUTHENTICATION'&&
        action==='HOLD_FOR_PROVIDER_AUTHENTICATION'))return;
   const command={submissionId:selected,action,reason:reason.trim(),
     requestKey:crypto.randomUUID().replaceAll('-','')};
   pending.current=command;setRevision(n=>n+1);
   void send(command);
 }
 return <section className="od-private od-manual-evidence"
   aria-label={t('indReview.section')}>
   <h4>{t('indReview.title')}</h4>
   <p className="od-unavailable">{t('indReview.disclaimer')}</p>
   {!enabled&&<p role="status">{t('indReview.gateOff')}</p>}
   {error&&<p role="alert" className="od-error">{error}</p>}
   {notice&&<p role="status" className="od-success">{notice}</p>}
   {hasPending&&<div className="od-warning" role="status">
     {t('indReview.pending')}
     <button type="button" className="od-secondary"
       disabled={busy||!ready} onClick={()=>pending.current&&void send(pending.current)}>
       {t('indReview.retry')}
     </button>
   </div>}
   {ready&&<div className="od-manual-forms">
     <div className="od-contract">
       <h4>{t('indReview.queue')}</h4>
       <button type="button" className="od-secondary" disabled={busy||hasPending}
         onClick={()=>void loadIndependentEvidenceReviews()
           .then(setPage).catch(e=>setError(t('indReview.refreshError')))}>
         {t('indReview.refresh')}
       </button>
       {page?.items.map(item=><article className="od-contract" key={item.submission_id}>
         <strong>{t('indReview.evidence')}: {item.submission_id}</strong>
         <small>{t('indReview.request')}: {item.proof_request_id} · {t('indReview.shop')}: {item.shop_id}</small>
         <span>{t('indReview.status')}: {t(statusLabels[item.review_status])}</span>
         <small>{t('indReview.amount')}: {t(item.amount_matches?'indReview.yes':'indReview.no')} · {t('indReview.channel')}: {t(item.channel_matches?'indReview.yes':'indReview.no')} · {t('indReview.reference')}: {t(item.reference_matches?'indReview.yes':'indReview.no')} · {t('indReview.time')}: {t(item.settled_at_matches?'indReview.yes':'indReview.no')} ({t('indReview.metaOnly')})</small>
         {item.review_status!=='REJECT_EVIDENCE'&&item.review_status!=='REVOKE_EVIDENCE'?
           <button type="button" className="od-secondary" disabled={busy||hasPending}
             onClick={()=>{
               setSelected(item.submission_id);setReason('');setConfirmed(false);
               setAction(item.review_status==='HOLD_FOR_PROVIDER_AUTHENTICATION'?
                 'REVOKE_EVIDENCE':'HOLD_FOR_PROVIDER_AUTHENTICATION');
             }}>
             {t('indReview.choose')}
           </button>:
           <small>{t('indReview.terminal')}</small>}
       </article>)}
       {!page?.items.length&&<p>{t('indReview.empty')}</p>}
       {page?.hasNext&&<button type="button" className="od-secondary"
         disabled={busy||hasPending} onClick={()=>void(async()=>{
           try{
             const next=await loadIndependentEvidenceReviews(page.nextCursor??undefined);
             setPage(prev=>prev?{...next,items:[
               ...prev.items,...next.items.filter(item=>
                 !prev.items.some(old=>old.submission_id===item.submission_id))
             ]}:next);
           }catch(e){setError(t('indReview.paginationError'));}
         })()}>
         {t('indReview.more')}
       </button>}
     </div>
     <form className="od-action-form od-contract" onSubmit={submit}>
       <h4>{t('indReview.formTitle')}</h4>
       <label>{t('indReview.selected')}
         <input required readOnly value={selected}
           placeholder={t('indReview.pick')}/>
       </label>
       <label>{t('indReview.action')}
         <select required disabled={busy||hasPending} value={action}
           onChange={e=>setAction(e.target.value as Action)}>
           {Object.entries(actionLabels).map(([key,label])=>
             <option key={key} value={key}
               disabled={page?.items.find(item=>item.submission_id===selected)
                  ?.review_status==='HOLD_FOR_PROVIDER_AUTHENTICATION'&&
                  key==='HOLD_FOR_PROVIDER_AUTHENTICATION'}>
               {t(label)}
             </option>)}
         </select>
       </label>
       <label>{t('indReview.reason')}
         <textarea required minLength={12} maxLength={500}
           disabled={busy||hasPending} value={reason}
           onChange={e=>setReason(e.target.value)}/>
       </label>
       <label className="od-confirm"><input type="checkbox"
         checked={confirmed} disabled={busy||hasPending}
         onChange={e=>setConfirmed(e.target.checked)}/>
         {t('indReview.confirm')}
       </label>
       <button type="submit" className="od-primary"
         disabled={!selected||!confirmed||busy||hasPending}>
         {t('indReview.submit')}
       </button>
     </form>
   </div>}
 </section>;
}
