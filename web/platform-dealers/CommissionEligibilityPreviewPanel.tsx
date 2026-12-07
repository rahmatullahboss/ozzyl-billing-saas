import React,{useEffect,useRef,useState} from 'react';
import {
  loadCommissionPreviews,createCommissionPreview,
  type CommissionPreviewRequest,type CommissionPreviewPage
} from './commission-eligibility-preview-api.js';
import {
  loadManualAllocationCandidates,type AllocationRow
} from './manual-allocation-admin-api.js';
import {minorToTaka} from './dealer-contract-draft.js';
import {useLanguage} from '../i18n.js';
import {safeDealerDisplayError} from './dealer-display-error.js';
import {loadNetCommissionReadiness,type NetCommissionReadinessPage}
  from './net-commission-readiness-api.js';

export function CommissionEligibilityPreviewPanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string;
}){
  const {t}=useLanguage();
  const [ready,setReady]=useState(false);
  const [sources,setSources]=useState<AllocationRow[]>([]);
  const [previews,setPreviews]=useState<CommissionPreviewPage|null>(null);
  const [netPage,setNetPage]=useState<NetCommissionReadinessPage|null>(null);
  const [netBusy,setNetBusy]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [selected,setSelected]=useState('');
  const [reason,setReason]=useState('');
  const [confirm,setConfirm]=useState(false);
  const pending=useRef<CommissionPreviewRequest|null>(null);
  const [revision,setRevision]=useState(0);
  const pendingNow=pending.current!==null;
  useEffect(()=>{
    let active=true;
    setReady(false);setSources([]);setPreviews(null);setNetPage(null);
    setError('');setSuccess('');
    setSelected('');setConfirm(false);
    if(!enabled)return ()=>{active=false;};
    void Promise.all([loadManualAllocationCandidates(),loadCommissionPreviews()])
      .then(([allocations,existing])=>{
        if(active){setSources(allocations.items);setPreviews(existing);setReady(true);}
      }).catch(e=>{if(active)setError(safeDealerDisplayError(e,t,'commissionPreview.accessError'));});
    return ()=>{active=false;};
  },[enabled,sessionScope]);
  useEffect(()=>{
    if(!pendingNow)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[pendingNow,revision]);
  async function refresh(){
    const [allocations,existing]=await Promise.all([
      loadManualAllocationCandidates(),loadCommissionPreviews()
    ]);
    setSources(allocations.items);setPreviews(existing);
  }
  async function checkInternalNet(cursor?:string){
    if(netBusy||busy||pendingNow||!enabled)return;
    setNetBusy(true);setError('');
    try{
      const result=await loadNetCommissionReadiness(cursor);
      setNetPage(previous=>cursor&&previous?{
        ...result,items:[...previous.items,...result.items.filter(row=>
          !previous.items.some(old=>old.receiptId===row.receiptId))]
      }:result);
    }catch(e){
      setError(safeDealerDisplayError(e,t,'commissionPreview.netError'));
    }finally{setNetBusy(false);}
  }
  async function send(body:CommissionPreviewRequest){
    setBusy(true);setError('');setSuccess('');
    try{
      const response=await createCommissionPreview(body);
      if(response.status!=='ELIGIBILITY_PREVIEW')throw new Error(t('commissionPreview.invalidStatus'));
      pending.current=null;setRevision(v=>v+1);
      setSuccess(t('commissionPreview.success'));
      await refresh();
    }catch(e){
      setError(safeDealerDisplayError(e,t,'commissionPreview.uncertain'));
    }finally{setBusy(false);}
  }
  function submit(event:React.FormEvent){
    event.preventDefault();
    if(!ready||!enabled||busy||pendingNow||!confirm||reason.trim().length<8)return;
    if(!sources.find(a=>a.id===selected)){
      setError(t('commissionPreview.missingAllocation'));return;
    }
    const body:CommissionPreviewRequest={
      allocationCandidateId:selected,
      reason:reason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current=body;setRevision(v=>v+1);
    void send(body);
  }
  return <section className="od-private od-manual-evidence"
    aria-label="Dealer commission eligibility preview">
    <h4>{t('commissionPreview.title')}</h4>
    <p className="od-unavailable">{t('commissionPreview.explanation')}</p>
    {!enabled&&<p role="status">{t('commissionPreview.disabled')}</p>}
    {error&&<p role="alert" className="od-error">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {pendingNow&&<div className="od-warning" role="status">
      {t('commissionPreview.pending')}
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void send(pending.current)}>{t('commissionPreview.retry')}</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <div className="od-contract">
        <h4>{t('commissionPreview.candidates')}</h4>
        {sources.map(a=><article className="od-contract" key={a.id}>
          <strong>{a.external_reference}</strong>
          <small>{t('commissionPreview.shop')}: {a.shop_id}</small>
          <span>{t('commissionPreview.claimed')} ৳{minorToTaka(a.amount_minor)}</span>
          <button type="button" className="od-secondary"
            disabled={busy||pendingNow||previews?.items.some(p=>p.allocation_candidate_id===a.id)}
            onClick={()=>{setSelected(a.id);setReason('');setConfirm(false);setError('');}}>
            {t('commissionPreview.choose')}
          </button>
        </article>)}
        {sources.length===0&&<p>{t('commissionPreview.noCandidates')}</p>}
        <h4>{t('commissionPreview.netHeading')}</h4>
        <p className="od-unavailable">{t('commissionPreview.netNote')}</p>
        <button type="button" className="od-secondary"
          disabled={busy||pendingNow||netBusy}
          onClick={()=>void checkInternalNet()}>
          {t(netBusy?'commissionPreview.checking':'commissionPreview.checkNet')}
        </button>
        {netPage&&<div role="region" aria-label="CP73 internal net readiness">
          {netPage.items.map(item=><article className="od-contract" key={item.receiptId}>
            <strong>{t('commissionPreview.receipt')}: {item.receiptId}</strong>
            <small>{t('commissionPreview.shop')}: {item.shopId} · {t('commissionPreview.dealer')}: {item.dealerId??t('commissionPreview.unknown')}</small>
            <span>
              {t('commissionPreview.gross')} ৳{minorToTaka(item.grossMinor)} —
              {t('commissionPreview.refund')} ৳{minorToTaka(item.refundedMinor)} =
              {t('commissionPreview.internalNet')} ৳{minorToTaka(item.netMinor)}
            </span>
            <span>
              {t('commissionPreview.provisional')} {item.commissionRateBps===null?'—':(item.commissionRateBps/100).toString()+'% · ৳'+minorToTaka(item.provisionalCommissionFloorMinor!)}
              {item.commissionFractionalBps!==null&&item.commissionFractionalBps>0?' · fractional poisha '+item.commissionFractionalBps+'/10000':''}
            </span>
            <small>
              {t(item.attributionAtSettlementMatches?'commissionPreview.matched':'commissionPreview.unmatched')}।
              {item.refundReviewRequired?t('commissionPreview.refundReview'):''}
              {t('commissionPreview.notPayable')}
            </small>
          </article>)}
          {netPage.items.length===0&&<p>{t('commissionPreview.noReceipts')}</p>}
          {netPage.hasNext&&netPage.nextCursor&&
            <button type="button" className="od-secondary"
              disabled={netBusy||busy||pendingNow}
              onClick={()=>void checkInternalNet(netPage.nextCursor!)}>
              {t('commissionPreview.moreNet')}
            </button>}
        </div>}
        <h4>{t('commissionPreview.past')}</h4>
        {previews?.items.map(p=><article className="od-contract" key={p.id}>
          <strong>{t('commissionPreview.dealer')}: {p.dealer_id}</strong>
          <small>{t('commissionPreview.shop')}: {p.shop_id}</small>
          <span>{t('commissionPreview.claimed')} ৳{minorToTaka(p.candidate_gross_minor)} · কমিশন {p.commission_rate_bps/100}% · ৳{minorToTaka(p.commission_floor_minor)}</span>
          <small>{p.commission_fractional_bps>0?'Fractional poisha '+p.commission_fractional_bps+'/10000; ':''}{t('commissionPreview.notEarned')}</small>
        </article>)}
        {previews?.items.length===0&&<p>{t('commissionPreview.noPreviews')}</p>}
      </div>
      <form className="od-action-form od-contract" onSubmit={submit}>
        <h4>{t('commissionPreview.signed')}</h4>
        <label>{t('commissionPreview.selected')}
          <input readOnly required value={selected} placeholder={t('commissionPreview.chooseLeft')}/>
        </label>
        <label>{t('commissionPreview.reason')}
          <textarea required minLength={8} maxLength={500} value={reason}
            disabled={busy||pendingNow} onChange={e=>setReason(e.target.value)}/>
        </label>
        <p>{t('commissionPreview.immutable')}</p>
        <label className="od-confirm"><input type="checkbox" checked={confirm}
          disabled={busy||pendingNow} onChange={e=>setConfirm(e.target.checked)}/>
          {t('commissionPreview.confirm')}
        </label>
        <button type="submit" className="od-primary"
          disabled={!selected||!confirm||pendingNow||busy}>{t('commissionPreview.submit')}</button>
      </form>
    </div>}
  </section>;
}
