import React,{useEffect,useRef,useState} from 'react';
import {minorToTaka,takaToMinor} from './dealer-contract-draft.js';
import {useLanguage} from '../i18n.js';
import {safeDealerDisplayError} from './dealer-display-error.js';
import {
  digestLocalStatement,loadEvidenceQueue,submitEvidence,
  type EvidenceInput,type EvidenceQueue
} from './saas-settlement-evidence-api.js';

export function SaasSettlementEvidencePanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string
}){
 const {t}=useLanguage();
 const [page,setPage]=useState<EvidenceQueue|null>(null);
 const [selected,setSelected]=useState('');
 const [amount,setAmount]=useState('');
 const [channel,setChannel]=useState<'BKASH_MERCHANT'|'BANK_TRANSFER'>('BANK_TRANSFER');
 const [reference,setReference]=useState('');
 const [settledAt,setSettledAt]=useState('');
 const [custodyRef,setCustodyRef]=useState('');
 const [reason,setReason]=useState('');
 const [file,setFile]=useState<File|null>(null);
 const [checked,setChecked]=useState(false);
 const [ready,setReady]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [revision,setRevision]=useState(0);
 const pending=useRef<EvidenceInput|null>(null);
 const hasPending=pending.current!==null;
 useEffect(()=>{
   let active=true;
   pending.current=null;setRevision(x=>x+1);setReady(false);setBusy(false);
   setPage(null);setSelected('');setAmount('');setReference('');setSettledAt('');
   setCustodyRef('');setReason('');setFile(null);setChecked(false);
   setError('');setNotice('');setChannel('BANK_TRANSFER');
   if(!enabled)return ()=>{active=false;};
   void loadEvidenceQueue().then(data=>{
     if(active){setPage(data);setReady(true);}
   }).catch(e=>{if(active)setError(safeDealerDisplayError(e,t,'settEvidence.queueError'));});
   return ()=>{active=false;};
 },[enabled,sessionScope]);
 useEffect(()=>{
   if(!hasPending)return;
   const blocker=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
   window.addEventListener('beforeunload',blocker);
   return ()=>window.removeEventListener('beforeunload',blocker);
 },[hasPending,revision]);
 async function send(command:EvidenceInput){
   setBusy(true);setError('');setNotice('');
   try{
     const result=await submitEvidence(command);
     pending.current=null;setRevision(x=>x+1);
     setNotice(t('settEvidence.saved')+' '+
       t(result.amountMatches&&result.channelMatches&&result.referenceMatches&&result.settledAtMatches?'settEvidence.match':'settEvidence.mismatch')+
       ' '+t('settEvidence.noEffect'));
     const updated=await loadEvidenceQueue();
     setPage(updated);setSelected('');setReason('');setFile(null);
     setAmount('');setReference('');setSettledAt('');setCustodyRef('');setChecked(false);
   }catch(e){
     setError(safeDealerDisplayError(e,t,'settEvidence.uncertain'));
   }finally{setBusy(false);}
 }
 async function submit(e:React.FormEvent){
   e.preventDefault();
   const row=page?.items.find(item=>item.request_id===selected);
   const minor=takaToMinor(amount);
   if(!enabled||!ready||busy||hasPending||!row||row.submission_count>=10||
      !checked||!file||!minor||!/^[1-9]\d{0,14}$/.test(minor)||
      !settledAt||!Number.isFinite(new Date(settledAt).getTime()))return;
   setBusy(true);setError('');setNotice('');
   try{
     // File contents remain local; only the resulting integrity fingerprint
     // is passed to the API. The file MUST already be in approved private custody.
     const hash=await digestLocalStatement(file);
     const command:EvidenceInput={
       proofRequestId:row.request_id,observedAmountMinor:minor,
       observedPaymentChannel:channel,
       observedExternalReference:reference.trim().toUpperCase(),
       observedSettledAt:new Date(settledAt).toISOString(),
       evidenceSha256:hash,privateCustodyReference:custodyRef.trim().toUpperCase(),
       reason:reason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
     };
     pending.current=command;setRevision(x=>x+1);
     await send(command);
   }catch(e){
     setError(safeDealerDisplayError(e,t,'settEvidence.invalid'));
     setBusy(false);
   }
 }
 return <section className="od-private od-manual-evidence"
   aria-label={t('settEvidence.section')}>
   <h4>{t('settEvidence.title')}</h4>
   <p className="od-unavailable">{t('settEvidence.disclaimer')}</p>
   {!enabled&&<p role="status">{t('settEvidence.gateOff')}</p>}
   {error&&<p role="alert" className="od-error">{error}</p>}
   {notice&&<p role="status" className="od-success">{notice}</p>}
   {hasPending&&<div role="status" className="od-warning">
     {t('settEvidence.pending')}
     <button type="button" className="od-secondary" disabled={busy||!ready}
       onClick={()=>pending.current&&void send(pending.current)}>
       {t('settEvidence.retry')}
     </button>
   </div>}
   {ready&&<div className="od-manual-forms">
     <div className="od-contract">
       <h4>{t('settEvidence.queue')}</h4>
       <button type="button" className="od-secondary"
         disabled={busy||hasPending}
         onClick={()=>void loadEvidenceQueue().then(setPage).catch(e=>
           setError(safeDealerDisplayError(e,t,'settEvidence.refreshError')))}>
         {t('settEvidence.refresh')}
       </button>
       {page?.items.map(item=><article className="od-contract" key={item.request_id}>
         <strong>{t('settEvidence.proof')}: {item.request_id}</strong>
         <small>{t('settEvidence.receipt')}: {item.receipt_id} · {t('settEvidence.shop')}: {item.shop_id}</small>
         <span>{t('settEvidence.original')} ৳{minorToTaka(item.original_received_minor)}</span>
         <small>{item.submission_count} {t('settEvidence.quarantined')}, {item.metadata_matches_count} {t('settEvidence.matches')}</small>
         <button type="button" className="od-secondary"
           disabled={busy||hasPending||item.submission_count>=10}
           onClick={()=>{setSelected(item.request_id);setReason('');setChecked(false);}}>
           {t('settEvidence.choose')}
         </button>
       </article>)}
       {!page?.items.length&&<p>{t('settEvidence.empty')}</p>}
       {page?.hasNext&&<button type="button" className="od-secondary"
         disabled={busy||hasPending}
         onClick={()=>void(async()=>{
           try{
             const next=await loadEvidenceQueue(page.nextCursor??undefined);
             setPage(prev=>prev?{...next,items:[...prev.items,...next.items.filter(item=>
               !prev.items.some(old=>old.request_id===item.request_id))]}:next);
           }catch(e){setError(safeDealerDisplayError(e,t,'settEvidence.pageError'));}
         })()}>
         {t('settEvidence.more')}
       </button>}
     </div>
     <form className="od-action-form od-contract" onSubmit={e=>void submit(e)}>
       <h4>{t('settEvidence.handoff')}</h4>
       <label>{t('settEvidence.selected')}
         <input readOnly required value={selected}
           placeholder={t('settEvidence.pick')}/>
       </label>
       <label>{t('settEvidence.gross')}
         <input required value={amount} onChange={e=>setAmount(e.target.value)}
           disabled={busy||hasPending} placeholder="123.45"/>
       </label>
       <label>{t('settEvidence.channel')}
         <select value={channel} disabled={busy||hasPending}
           onChange={e=>setChannel(e.target.value as typeof channel)}>
           <option value="BANK_TRANSFER">{t('settEvidence.bank')}</option>
           <option value="BKASH_MERCHANT">bKash Merchant</option>
         </select>
       </label>
       <label>{t('settEvidence.ref')}
         <input required value={reference} disabled={busy||hasPending}
           onChange={e=>setReference(e.target.value)} placeholder="BANKREF2026"/>
       </label>
       <label>{t('settEvidence.time')}
         <input required type="datetime-local" value={settledAt} disabled={busy||hasPending}
           onChange={e=>setSettledAt(e.target.value)}/>
       </label>
       <label>{t('settEvidence.custody')}
         <input required minLength={12} maxLength={80}
           value={custodyRef} disabled={busy||hasPending}
           onChange={e=>setCustodyRef(e.target.value)} placeholder="ARCHIVE_PROOF_2026"/>
       </label>
       <label>{t('settEvidence.file')}
         <input required type="file" accept=".pdf,.csv,application/pdf,text/csv"
           disabled={busy||hasPending}
           onChange={e=>setFile(e.target.files?.[0]??null)}/>
       </label>
       <label>{t('settEvidence.reason')}
         <textarea required minLength={8} maxLength={500} value={reason}
           disabled={busy||hasPending} onChange={e=>setReason(e.target.value)}/>
       </label>
       <label className="od-confirm">
         <input type="checkbox" checked={checked} disabled={busy||hasPending}
           onChange={e=>setChecked(e.target.checked)}/>
         {t('settEvidence.confirm')}
       </label>
       <button type="submit" className="od-primary"
         disabled={busy||hasPending||!selected||!file||!checked}>
         {t('settEvidence.submit')}
       </button>
     </form>
   </div>}
 </section>;
}
