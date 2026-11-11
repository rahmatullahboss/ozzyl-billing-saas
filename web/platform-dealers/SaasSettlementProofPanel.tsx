import {useLanguage} from '../i18n.js';
import React,{useEffect,useRef,useState} from 'react';
import {minorToTaka} from './dealer-contract-draft.js';
import {
  loadSettlementProofSources,requestSettlementProof,
  type SettlementProofInput,type SettlementProofPage
} from './saas-settlement-proof-request-api.js';

/** Manual requests for independently authenticated bank/provider evidence.
 * An open request must NOT be treated as a verified settlement.
 */
export function SaasSettlementProofPanel({enabled,sessionScope}:{
 enabled:boolean;sessionScope:string
}){
 const {t}=useLanguage();
 const [page,setPage]=useState<SettlementProofPage|null>(null);
 const [ready,setReady]=useState(false);
 const [loading,setLoading]=useState(false);
 const [busy,setBusy]=useState(false);
 const [selected,setSelected]=useState('');
 const [reason,setReason]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [error,setError]=useState('');
 const [success,setSuccess]=useState('');
 const [revision,setRevision]=useState(0);
 const pending=useRef<SettlementProofInput|null>(null);
 const isPending=pending.current!==null;
 useEffect(()=>{
   let active=true;
   pending.current=null;setRevision(x=>x+1);setPage(null);setReady(false);
   setLoading(false);setBusy(false);setSelected('');setReason('');
   setConfirmed(false);setError('');setSuccess('');
   if(!enabled)return ()=>{active=false;};
   void loadSettlementProofSources().then(result=>{
     if(active){setPage(result);setReady(true);}
   }).catch(e=>{if(active)setError(e instanceof Error?e.message:'Proof source unavailable.');});
   return ()=>{active=false;};
 },[enabled,sessionScope]);
 useEffect(()=>{
   if(!isPending)return;
   const listener=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
   window.addEventListener('beforeunload',listener);
   return ()=>window.removeEventListener('beforeunload',listener);
 },[isPending,revision]);
 async function refresh(){
   const next=await loadSettlementProofSources();
   setPage(next);setSelected('');setReason('');setConfirmed(false);
 }
 async function loadMore(){
   if(busy||loading||isPending||!page?.nextCursor)return;
   setLoading(true);setError('');
   try{
     const next=await loadSettlementProofSources(page.nextCursor);
     setPage(current=>current?{...next,items:[
       ...current.items,...next.items.filter(item=>
         !current.items.some(old=>old.receipt_id===item.receipt_id))
     ]}:next);
   }catch(e){setError(e instanceof Error?e.message:'Cannot load additional sources.');}
   finally{setLoading(false);}
 }
 async function send(command:SettlementProofInput){
   setBusy(true);setError('');setSuccess('');
   try{
     await requestSettlementProof(command);
     pending.current=null;setRevision(x=>x+1);
     setSuccess('External proof request সংরক্ষিত। Provider/bank verification, commission বা payout হয়নি।');
     await refresh();
   }catch(e){
     setError(e instanceof Error?e.message:'Outcome uncertain; use original request key.');
   }finally{setBusy(false);}
 }
 function submit(e:React.FormEvent){
   e.preventDefault();
   const row=page?.items.find(item=>item.receipt_id===selected);
   if(!enabled||!ready||busy||loading||isPending||!confirmed||
      reason.trim().length<8||!row||row.request_id!==null)return;
   const command={receiptId:selected,reason:reason.trim(),
     requestKey:crypto.randomUUID().replaceAll('-','')};
   pending.current=command;setRevision(x=>x+1);
   void send(command);
 }
 return <section className="od-private od-manual-evidence"
   aria-label="CP75 independent settlement proof requests">
   <h4>{t('proofRequest.title')}</h4>
   <p className="od-unavailable">{t('proofRequest.disclaimer')}</p>
   {!enabled&&<p role="status">{t('proofRequest.gate')}</p>}
   {error&&<p role="alert" className="od-error">{error}</p>}
   {success&&<p role="status" className="od-success">{success}</p>}
   {isPending&&<div role="status" className="od-warning">
     {t('proofRequest.pending')}
     <button type="button" className="od-secondary"
       disabled={busy||!ready} onClick={()=>pending.current&&void send(pending.current)}>
       {t('proofRequest.retry')}
     </button>
   </div>}
   {ready&&<div className="od-manual-forms">
     <div className="od-contract">
       <h4>{t('proofRequest.sources')}</h4>
       {page?.items.map(item=><article className="od-contract" key={item.receipt_id}>
         <strong>Receipt: {item.receipt_id}</strong>
         <small>Shop: {item.shop_id}</small>
         <span>Internal source amount ৳{minorToTaka(item.received_minor)}</span>
         {item.request_id?<small>AWAITING_EXTERNAL_PROOF · Request: {item.request_id}</small>:
           <button type="button" className="od-secondary"
             disabled={busy||loading||isPending}
             onClick={()=>{setSelected(item.receipt_id);setReason('');setConfirmed(false);}}>
             {t('proofRequest.open')}
           </button>}
       </article>)}
       {!page?.items.length&&<p>{t('proofRequest.empty')}</p>}
       {page?.hasNext&&<button type="button" className="od-secondary"
         disabled={busy||loading||isPending} onClick={()=>void loadMore()}>
         {loading?'লোড হচ্ছে…':'t('proofRequest.more')'}
       </button>}
     </div>
     <form className="od-action-form od-contract" onSubmit={submit}>
       <h4>{t('proofRequest.form')}</h4>
       <label>{t('proofRequest.selected')}
         <input required readOnly value={selected} placeholder={t('proofRequest.pick')}/>
       </label>
       <label>{t('proofRequest.reason')}
         <textarea required minLength={8} maxLength={500}
           disabled={busy||isPending} value={reason}
           onChange={e=>setReason(e.target.value)}/>
       </label>
       <label className="od-confirm"><input type="checkbox" checked={confirmed}
         disabled={busy||isPending} onChange={e=>setConfirmed(e.target.checked)}/> {t('proofRequest.confirm')}</label>
       <button type="submit" className="od-primary"
         disabled={!selected||!confirmed||busy||loading||isPending}>
         {t('proofRequest.submit')}
       </button>
     </form>
   </div>}
 </section>;
}
