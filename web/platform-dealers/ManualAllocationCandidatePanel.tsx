import React,{useEffect,useRef,useState} from 'react';
import {loadFinanceAttestations,type FinanceRecord} from './manual-finance-admin-api.js';
import {minorToTaka} from './dealer-contract-draft.js';
import {useLanguage} from '../i18n.js';
import {safeDealerDisplayError} from './dealer-display-error.js';
import {
  loadManualAllocationCandidates,submitManualAllocationCandidate,
  type AllocationCommand,type AllocationPage
} from './manual-allocation-admin-api.js';

/** Staged Finance allocation, never a real paid receipt or renewal. */
export function ManualAllocationCandidatePanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string;
}){
  const {t}=useLanguage();
  const [history,setHistory]=useState<FinanceRecord[]>([]);
  const [candidates,setCandidates]=useState<AllocationPage|null>(null);
  const [ready,setReady]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [selected,setSelected]=useState('');
  const [reason,setReason]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [pendingRevision,setPendingRevision]=useState(0);
  const pending=useRef<AllocationCommand|null>(null);
  const pendingNow=pending.current!==null;
  useEffect(()=>{
    let live=true;
    setReady(false);setHistory([]);setCandidates(null);
    setError('');setSuccess('');setSelected('');setConfirmed(false);
    if(!enabled)return ()=>{live=false;};
    void Promise.all([loadFinanceAttestations(),loadManualAllocationCandidates()])
      .then(([attested,already])=>{
        if(live){setHistory(attested.items);setCandidates(already);setReady(true);}
      }).catch(e=>{if(live)setError(safeDealerDisplayError(e,t,'allocation.authorizationError'));});
    return ()=>{live=false;};
  },[enabled,sessionScope]);
  useEffect(()=>{
    if(!pendingNow)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[pendingNow,pendingRevision]);
  async function refresh(){
    const [attested,already]=await Promise.all([
      loadFinanceAttestations(),loadManualAllocationCandidates()
    ]);
    setHistory(attested.items);setCandidates(already);
  }
  async function send(body:AllocationCommand){
    setBusy(true);setError('');setSuccess('');
    try{
      const receipt=await submitManualAllocationCandidate(body);
      if(receipt.status!=='ALLOCATION_CANDIDATE')throw new Error('Allocation status যাচাই হয়নি');
      pending.current=null;setPendingRevision(v=>v+1);
      setSuccess(t('allocation.saved'));
      await refresh();
    }catch(e){
      setError(safeDealerDisplayError(e,t,'allocation.uncertain'));
    }finally{setBusy(false);}
  }
  function submit(event:React.FormEvent){
    event.preventDefault();
    if(!ready||!enabled||busy||pendingNow||!confirmed||reason.trim().length<8)return;
    const record=history.find(r=>r.id===selected);
    if(!record||candidates?.items.some(c=>c.finance_attestation_id===record.id)){
      setError(t('allocation.missing'));
      return;
    }
    const body:AllocationCommand={
      financeAttestationId:record.id,reason:reason.trim(),
      requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current=body;setPendingRevision(v=>v+1);
    void send(body);
  }
  return <section className="od-private od-manual-evidence" aria-label={t('allocation.aria')}>
    <h4>{t('allocation.title')}</h4>
    <p className="od-unavailable">{t('allocation.disclaimer')}</p>
    {!enabled&&<p role="status">{t('allocation.gateOff')}</p>}
    {error&&<p role="alert" className="od-error">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {pendingNow&&<div role="status" className="od-warning">
      {t('allocation.pending')}
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void send(pending.current)}>{t('allocation.retry')}</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <div className="od-contract">
        <h4>{t('allocation.history')}</h4>
        {history.length===0&&<p>{t('allocation.noSources')}</p>}
        {history.map(f=><article key={f.id} className="od-contract">
          <strong>{f.settlement_reference}</strong>
          <small>{t('allocation.shop')}: {f.shop_id}</small>
          <span>৳{minorToTaka(f.gross_received_minor)}</span>
          <button type="button" className="od-secondary"
            disabled={pendingNow||busy||candidates?.items.some(c=>c.finance_attestation_id===f.id)}
            onClick={()=>{
              setSelected(f.id);setReason('');setConfirmed(false);setError('');
            }}>{t('allocation.choose')}</button>
        </article>)}
        <h4>{t('allocation.candidates')}</h4>
        {candidates?.items.map(c=><article className="od-contract" key={c.id}>
          <strong>{c.external_reference}</strong>
          <span>৳{minorToTaka(c.amount_minor)} · {c.subscription_from} — {c.subscription_to}</span>
          <small>{t('allocation.shop')}: {c.shop_id} · {t('allocation.notPaid')}</small>
        </article>)}
        {candidates?.items.length===0&&<p>{t('allocation.empty')}</p>}
      </div>
      <form className="od-action-form od-contract" onSubmit={submit}>
        <h4>{t('allocation.formTitle')}</h4>
        <label>{t('allocation.selected')}
          <input readOnly required value={selected} placeholder={t('allocation.pick')}/>
        </label>
        <label>{t('allocation.reason')}
          <textarea required minLength={8} maxLength={500} value={reason}
            disabled={pendingNow||busy} onChange={e=>setReason(e.target.value)}/>
        </label>
        <p>{t('allocation.readonly')}</p>
        <label className="od-confirm"><input type="checkbox" checked={confirmed}
          disabled={pendingNow||busy} onChange={e=>setConfirmed(e.target.checked)}/>
          {t('allocation.confirm')}
        </label>
        <button type="submit" className="od-primary"
          disabled={!selected||!confirmed||pendingNow||busy}>{t('allocation.save')}</button>
      </form>
    </div>}
  </section>;
}
