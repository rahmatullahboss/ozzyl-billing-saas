import React,{useEffect,useRef,useState} from 'react';
import {minorToTaka} from './dealer-contract-draft.js';
import {useLanguage} from '../i18n.js';
import {safeDealerDisplayError} from './dealer-display-error.js';
import {
  loadOwnerCertificates,loadManualSaasReceipts,postManualSaasReceipt,
  type OwnerCertificate,type ManualReceiptPage,type ManualReceiptInput
} from './manual-saas-receipt-admin-api.js';

/** Owner-certified manual source, not payment-gateway verification.
 * No subscription activation, Dealer earned amount, or payout in this view.
 */
export function ManualSaasReceiptPanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string
}){
  const {t}=useLanguage();
  const [ready,setReady]=useState(false);
  const [sources,setSources]=useState<OwnerCertificate[]>([]);
  const [receipts,setReceipts]=useState<ManualReceiptPage|null>(null);
  const [selected,setSelected]=useState('');
  const [reason,setReason]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [revision,setRevision]=useState(0);
  const pending=useRef<ManualReceiptInput|null>(null);
  const pendingNow=pending.current!==null;
  useEffect(()=>{
    let live=true;
    setReady(false);setSources([]);setReceipts(null);setSelected('');
    setError('');setSuccess('');setConfirmed(false);
    if(!enabled)return ()=>{live=false;};
    void Promise.all([loadOwnerCertificates(),loadManualSaasReceipts()])
      .then(([cert,posted])=>{
        if(live){setSources(cert.items);setReceipts(posted);setReady(true);}
      }).catch(e=>{
        if(live)setError(safeDealerDisplayError(e,t,'ownerReceipt.authError'));
      });
    return ()=>{live=false;};
  },[enabled,sessionScope]);
  useEffect(()=>{
    if(!pendingNow)return;
    const onLeave=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',onLeave);
    return ()=>window.removeEventListener('beforeunload',onLeave);
  },[pendingNow,revision]);
  async function refresh(){
    const [cert,posted]=await Promise.all([loadOwnerCertificates(),loadManualSaasReceipts()]);
    setSources(cert.items);setReceipts(posted);
  }
  async function send(body:ManualReceiptInput){
    setBusy(true);setError('');setSuccess('');
    try{
      const result=await postManualSaasReceipt(body);
      if(result.status!=='INTERNAL_MANUAL_SAAS_RECEIPT')throw new Error(t('ownerReceipt.statusInvalid'));
      pending.current=null;setRevision(v=>v+1);
      setSuccess(t('ownerReceipt.saved'));
      await refresh();
    }catch(e){setError(safeDealerDisplayError(e,t,'ownerReceipt.uncertain'));}
    finally{setBusy(false);}
  }
  function submit(e:React.FormEvent){
    e.preventDefault();
    if(!enabled||!ready||busy||pendingNow||!confirmed||reason.trim().length<8)return;
    const source=sources.find(x=>x.id===selected);
    if(!source||receipts?.items.some(x=>x.certificate_id===selected)){
      setError(t('ownerReceipt.invalidSource'));return;
    }
    const body:ManualReceiptInput={
      certificateId:source.id,clearingCandidateId:source.clearing_candidate_id,
      reason:reason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current=body;setRevision(x=>x+1);
    void send(body);
  }
  return <section className="od-private od-manual-evidence" aria-label={t('ownerReceipt.section')}>
    <h4>{t('ownerReceipt.title')}</h4>
    <p className="od-unavailable">{t('ownerReceipt.disclaimer')}</p>
    {!enabled&&<p role="status">{t('ownerReceipt.gateOff')}</p>}
    {error&&<p role="alert" className="od-error">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {pendingNow&&<div className="od-warning" role="status">
      {t('ownerReceipt.pending')}
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void send(pending.current)}>{t('ownerReceipt.retry')}</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <div className="od-contract">
        <h4>{t('ownerReceipt.certificates')}</h4>
        {sources.map(s=><article className="od-contract" key={s.id}>
          <strong>{s.payment_channel} · {s.external_reference}</strong>
          <small>{t('ownerReceipt.shop')}: {s.shop_id} · {s.receiving_account_label}</small>
          <span>{t('ownerReceipt.amount')}: ৳{minorToTaka(s.received_minor)}</span>
          <small>{t('ownerReceipt.settled')}: {s.verified_settled_at}</small>
          <button className="od-secondary" type="button"
            disabled={pendingNow||busy||receipts?.items.some(r=>r.certificate_id===s.id)}
            onClick={()=>{setSelected(s.id);setConfirmed(false);setReason('');setError('');}}>
            {t('ownerReceipt.choose')}
          </button>
        </article>)}
        {sources.length===0&&<p>{t('ownerReceipt.noCert')}</p>}
        <h4>{t('ownerReceipt.posted')}</h4>
        {receipts?.items.map(r=><article className="od-contract" key={r.id}>
          <strong>{r.external_reference}</strong>
          <span>৳{minorToTaka(r.received_minor)}</span>
          <small>{t('ownerReceipt.shop')}: {r.shop_id} · {r.subscription_from} — {r.subscription_to}</small>
          <small>{t('ownerReceipt.notEntitled')}</small>
        </article>)}
        {receipts?.items.length===0&&<p>{t('ownerReceipt.noReceipts')}</p>}
      </div>
      <form className="od-action-form od-contract" onSubmit={submit}>
        <h4>{t('ownerReceipt.formTitle')}</h4>
        <label>{t('ownerReceipt.selected')}
          <input required readOnly value={selected} placeholder={t('ownerReceipt.pick')}/>
        </label>
        <label>{t('ownerReceipt.reason')}
          <textarea required value={reason} minLength={8} maxLength={500}
            disabled={busy||pendingNow} onChange={e=>setReason(e.target.value)}/>
        </label>
        <p>{t('ownerReceipt.immutable')}</p>
        <label className="od-confirm"><input type="checkbox" checked={confirmed}
          disabled={busy||pendingNow} onChange={e=>setConfirmed(e.target.checked)}/>
          {t('ownerReceipt.confirm')}
        </label>
        <button className="od-primary" type="submit"
          disabled={!selected||!confirmed||busy||pendingNow}>
          {t('ownerReceipt.submit')}
        </button>
      </form>
    </div>}
  </section>;
}
