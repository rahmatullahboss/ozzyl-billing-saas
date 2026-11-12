import React,{useEffect,useRef,useState} from 'react';
import {minorToTaka} from './dealer-contract-draft.js';
import {useLanguage} from '../i18n.js';
import {safeDealerDisplayError} from './dealer-display-error.js';
import {
  loadRefundCertificates,loadPostedRefunds,loadSaasNetReconciliation,
  postManualSaasRefund,type RefundCertificate,type PostedRefundPage,
  type NetReceiptPage,type ManualRefundCommand
} from './manual-saas-refund-admin-api.js';

/** Internal SaaS compensation entry ONLY. No payment gateway refund API.
 * Original receipt remains immutable; dealer earnings/entitlements untouched.
 */
export function ManualSaasRefundPanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string
}){
  const {t}=useLanguage();
  const [ready,setReady]=useState(false);
  const [certificates,setCertificates]=useState<RefundCertificate[]>([]);
  const [history,setHistory]=useState<PostedRefundPage|null>(null);
  const [net,setNet]=useState<NetReceiptPage|null>(null);
  const [selected,setSelected]=useState('');
  const [reason,setReason]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [revision,setRevision]=useState(0);
  const pending=useRef<ManualRefundCommand|null>(null);
  const pendingNow=pending.current!==null;
  useEffect(()=>{
    let live=true;
    setReady(false);setCertificates([]);setHistory(null);setNet(null);
    setSelected('');setConfirmed(false);setReason('');setError('');setSuccess('');
    if(!enabled)return ()=>{live=false;};
    void Promise.all([
      loadRefundCertificates(),loadPostedRefunds(),loadSaasNetReconciliation()
    ]).then(([certs,refunds,reconciled])=>{
      if(live){setCertificates(certs.items);setHistory(refunds);setNet(reconciled);setReady(true);}
    }).catch(e=>{
      if(live)setError(safeDealerDisplayError(e,t,'saasRefund.authError'));
    });
    return ()=>{live=false;};
  },[enabled,sessionScope]);
  useEffect(()=>{
    if(!pendingNow)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[pendingNow,revision]);
  async function refresh(){
    const [certs,refunds,reconciled]=await Promise.all([
      loadRefundCertificates(),loadPostedRefunds(),loadSaasNetReconciliation()
    ]);
    setCertificates(certs.items);setHistory(refunds);setNet(reconciled);
  }
  async function send(body:ManualRefundCommand){
    setBusy(true);setError('');setSuccess('');
    try{
      const result=await postManualSaasRefund(body);
      if(result.status!=='INTERNAL_MANUAL_SAAS_REFUND')throw new Error(t('saasRefund.invalidStatus'));
      pending.current=null;setRevision(x=>x+1);
      setSuccess(t('saasRefund.saved'));
      await refresh();
    }catch(e){
      setError(safeDealerDisplayError(e,t,'saasRefund.uncertain'));
    }finally{setBusy(false);}
  }
  function submit(e:React.FormEvent){
    e.preventDefault();
    if(!enabled||!ready||busy||pendingNow||!confirmed||reason.trim().length<8)return;
    const c=certificates.find(c=>c.id===selected);
    if(!c||history?.items.some(r=>r.certificate_id===c.id)){
      setError(t('saasRefund.certificateMissing'));return;
    }
    const body:ManualRefundCommand={
      certificateId:c.id,receiptId:c.receipt_id,
      reason:reason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current=body;setRevision(x=>x+1);
    void send(body);
  }
  return <section className="od-private od-manual-evidence"
    aria-label={t('saasRefund.section')}>
    <h4>{t('saasRefund.title')}</h4>
    <p className="od-unavailable">{t('saasRefund.disclaimer')}</p>
    {!enabled&&<p role="status">{t('saasRefund.disabled')}</p>}
    {error&&<p role="alert" className="od-error">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {pendingNow&&<div role="status" className="od-warning">
      {t('saasRefund.pending')}
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void send(pending.current)}>{t('saasRefund.retry')}</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <div className="od-contract">
        <h4>{t('saasRefund.certificates')}</h4>
        {certificates.map(c=><article className="od-contract" key={c.id}>
          <strong>{c.refund_kind} · {c.refund_reference}</strong>
          <small>{t('saasRefund.originalReceipt')}: {c.receipt_id} · {t('saasRefund.shop')}: {c.shop_id}</small>
          <small>{t('saasRefund.receiving')}: {c.receiving_account_label}</small>
          <span>{t('saasRefund.evidence')}: ৳{minorToTaka(c.refund_minor)} · {t('saasRefund.original')} ৳{minorToTaka(c.original_received_minor)}</span>
          <small>{t('saasRefund.verifiedAt')}: {c.verified_refunded_at}</small>
          <button type="button" className="od-secondary"
            disabled={pendingNow||busy||history?.items.some(r=>r.certificate_id===c.id)}
            onClick={()=>{setSelected(c.id);setReason('');setConfirmed(false);setError('');}}>
            {t('saasRefund.choose')}
          </button>
        </article>)}
        {certificates.length===0&&<p>{t('saasRefund.noCertificates')}</p>}
        <h4>{t('saasRefund.history')}</h4>
        {history?.items.map(r=><article className="od-contract" key={r.id}>
          <strong>{r.refund_kind} · {r.refund_reference}</strong>
          <span>−৳{minorToTaka(r.refund_minor)}</span>
          <small>{t('saasRefund.originalReceipt')}: {r.receipt_id} · {r.verified_refunded_at}</small>
        </article>)}
        {history?.items.length===0&&<p>{t('saasRefund.noRefunds')}</p>}
        <h4>{t('saasRefund.netTitle')}</h4>
        {net?.items.map(r=><article className="od-contract" key={r.receipt_id}>
          <strong>{t('saasRefund.receipt')}: {r.external_reference}</strong>
          <span>{t('saasRefund.gross')} ৳{minorToTaka(r.received_minor)} − {t('saasRefund.refunded')} ৳{minorToTaka(r.refunded_minor)} = {t('saasRefund.net')} ৳{minorToTaka(r.net_minor)}</span>
          <small>{t('saasRefund.refundEvents')}: {r.refund_events} · {t('saasRefund.shop')}: {r.shop_id}</small>
          <small>{t('saasRefund.notPayable')}</small>
        </article>)}
        {net?.items.length===0&&<p>{t('saasRefund.noNet')}</p>}
      </div>
      <form className="od-action-form od-contract" onSubmit={submit}>
        <h4>{t('saasRefund.formTitle')}</h4>
        <label>{t('saasRefund.selected')}
          <input readOnly required value={selected} placeholder={t('saasRefund.pick')}/>
        </label>
        <label>{t('saasRefund.reason')}
          <textarea required value={reason} minLength={8} maxLength={500}
            disabled={busy||pendingNow} onChange={e=>setReason(e.target.value)}/>
        </label>
        <p>{t('saasRefund.immutable')}</p>
        <label className="od-confirm"><input type="checkbox" checked={confirmed}
          disabled={busy||pendingNow} onChange={e=>setConfirmed(e.target.checked)}/>
          {t('saasRefund.confirm')}
        </label>
        <button type="submit" className="od-primary"
          disabled={!selected||!confirmed||busy||pendingNow}>
          {t('saasRefund.submit')}
        </button>
      </form>
    </div>}
  </section>;
}
