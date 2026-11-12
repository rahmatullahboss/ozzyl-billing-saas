import React,{useEffect,useRef,useState} from 'react';
import {
  createManualClaim,loadManualClaims,reviewManualEvidence,fingerprintEvidence,takaToMinor,minorToTaka,
  type ManualClaimBody,type ManualReviewBody,type ManualClaimsPage
} from './manual-evidence-admin-api.js';
import {useLanguage,translate,getStoredLanguage,type TranslationKey} from '../i18n.js';
import {safeDealerDisplayError} from './dealer-display-error.js';

type Pending={
  kind:'claim'|'review';claimId?:string;body:ManualClaimBody|ManualReviewBody;
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function localIso(value:string){
  const d=new Date(value);return Number.isFinite(d.getTime())?d.toISOString():'';
}
const description=(status:string)=>{
  const keys:Record<string,TranslationKey>={PENDING:'evidence.pendingStatus',EVIDENCE_CHECKED:'evidence.checkedStatus',REJECTED:'evidence.rejectedStatus'};
  return translate(keys[status]??'evidence.unknown',getStoredLanguage());
};
export function ManualEvidenceAdminPanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string
}){
  const {t}=useLanguage();
  const [ready,setReady]=useState(false);
  const [page,setPage]=useState<ManualClaimsPage|null>(null);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [busy,setBusy]=useState(false);
  const [pendingVersion,setPendingVersion]=useState(0);
  const pending=useRef<Pending|null>(null);
  const [shopId,setShopId]=useState('');
  const [channel,setChannel]=useState<'BKASH_MERCHANT'|'BANK_TRANSFER'>('BKASH_MERCHANT');
  const [externalRef,setExternalRef]=useState('');
  const [amount,setAmount]=useState('');
  const [paidAt,setPaidAt]=useState('');
  const [periodFrom,setPeriodFrom]=useState('');
  const [periodTo,setPeriodTo]=useState('');
  const [claimHash,setClaimHash]=useState('');
  const [claimReason,setClaimReason]=useState('');
  const [claimConfirmed,setClaimConfirmed]=useState(false);
  const [reviewTarget,setReviewTarget]=useState('');
  const [reviewRef,setReviewRef]=useState('');
  const [reviewAmount,setReviewAmount]=useState('');
  const [reviewHash,setReviewHash]=useState('');
  const [reviewReason,setReviewReason]=useState('');
  const [reviewDecision,setReviewDecision]=useState<'EVIDENCE_CHECKED'|'REJECTED'>('EVIDENCE_CHECKED');
  const [reviewConfirmed,setReviewConfirmed]=useState(false);
  const fileVersion=useRef(0);
  const pendingNow=pending.current!==null;

  useEffect(()=>{
    let live=true;
    setPage(null);setReady(false);setError('');setSuccess('');
    if(!enabled)return ()=>{live=false;};
    void loadManualClaims().then(value=>{
      if(live){setReady(true);setPage(value);}
    }).catch(e=>{if(live)setError(safeDealerDisplayError(e,t,'evidence.loadError'));});
    return ()=>{live=false;};
  },[enabled,sessionScope]);
  useEffect(()=>{
    if(!pendingNow)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[pendingNow,pendingVersion]);
  async function more(){
    if(!page?.hasNext||!page.nextCursor||busy||!ready)return;
    const cursor=page.nextCursor;setBusy(true);setError('');
    try{
      const next=await loadManualClaims(cursor);
      setPage(previous=>previous?{
        ...previous,items:[...previous.items,...next.items],
        hasNext:next.hasNext,nextCursor:next.nextCursor
      }:next);
    }catch(e){setError(safeDealerDisplayError(e,t,'evidence.listError'));}
    finally{setBusy(false);}
  }
  async function refresh(){
    setError('');
    try{const data=await loadManualClaims();setReady(true);setPage(data);}
    catch(e){setReady(false);setError(safeDealerDisplayError(e,t,'evidence.listError'));}
  }
  async function hashFile(event:React.ChangeEvent<HTMLInputElement>,kind:'claim'|'review'){
    const file=event.target.files?.[0];const rev=++fileVersion.current;
    if(kind==='claim')setClaimHash('');else setReviewHash('');
    if(!file)return;
    setBusy(true);setError('');
    try{
      const fingerprint=await fingerprintEvidence(file);
      if(rev===fileVersion.current){
        if(kind==='claim')setClaimHash(fingerprint);else setReviewHash(fingerprint);
      }
    }catch(e){if(rev===fileVersion.current)setError(safeDealerDisplayError(e,t,'evidence.fileError'));}
    finally{if(rev===fileVersion.current)setBusy(false);}
  }
  async function run(operation:Pending){
    setBusy(true);setError('');setSuccess('');
    try{
      if(operation.kind==='claim'){
        const result=await createManualClaim(operation.body as ManualClaimBody);
        if(result.status!=='PENDING')throw new Error(t('evidence.claimError'));
        setSuccess(t('evidence.claimSaved'));
      }else{
        const result=await reviewManualEvidence(operation.claimId!,operation.body as ManualReviewBody);
        if(result.status!==(operation.body as ManualReviewBody).decision)
          throw new Error(t('evidence.reviewError'));
        setSuccess(t('evidence.reviewSaved'));
      }
      pending.current=null;setPendingVersion(v=>v+1);
      await refresh();
    }catch(e){setError(safeDealerDisplayError(e,t,'evidence.uncertain'));}
    finally{setBusy(false);}
  }
  function capture(event:React.FormEvent){
    event.preventDefault();
    if(!ready||!enabled||busy||pending.current||!claimConfirmed||!uuid.test(shopId))return;
    const minor=takaToMinor(amount);
    if(!minor||minor==='0'||!claimHash||!paidAt||!periodFrom||!periodTo||
      !(periodFrom<periodTo)||claimReason.trim().length<8){setError(t('evidence.claimInvalid'));return;}
    const body:ManualClaimBody={
      shopId,paymentChannel:channel,externalReference:externalRef.trim().toUpperCase(),
      amountMinor:minor,paidAt:localIso(paidAt),
      subscriptionFrom:periodFrom,subscriptionTo:periodTo,
      statementSha256:claimHash,reason:claimReason.trim(),
      requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current={kind:'claim',body};setPendingVersion(v=>v+1);
    void run(pending.current);
  }
  function review(event:React.FormEvent){
    event.preventDefault();
    if(!ready||!enabled||busy||pending.current||!reviewConfirmed||!uuid.test(reviewTarget))return;
    const minor=takaToMinor(reviewAmount);
    if(!minor||minor==='0'||!reviewHash||reviewReason.trim().length<8){
      setError(t('evidence.reviewInvalid'));return;
    }
    const body:ManualReviewBody={
      decision:reviewDecision,confirmedExternalReference:reviewRef.trim().toUpperCase(),
      confirmedAmountMinor:minor,reviewedStatementSha256:reviewHash,
      reason:reviewReason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current={kind:'review',claimId:reviewTarget,body};setPendingVersion(v=>v+1);
    void run(pending.current);
  }
  return <section className="od-private od-manual-evidence" aria-label={t('evidence.section')}>
    <h4>{t('evidence.title')}</h4>
    <p className="od-unavailable">{t('evidence.disclaimer')}</p>
    {!enabled&&<p role="status">{t('evidence.disabled')}</p>}
    {error&&<p className="od-error" role="alert">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {enabled&&!ready&&!error&&<p role="status">{t('evidence.checking')}</p>}
    {pendingNow&&<div className="od-warning" role="status">
      {t('evidence.pending')}
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void run(pending.current)}>{t('evidence.retry')}</button>
    </div>}
    {ready&&page&&<div className="od-contract">
      <strong>{t('evidence.inbox')}</strong>
      {page.items.length===0&&<p>{t('evidence.noClaims')}</p>}
      {page.items.map(item=><article className="od-contract" key={item.id}>
        <strong>{item.payment_channel==='BKASH_MERCHANT'?'bKash Merchant':'Bank'} · {item.external_reference}</strong>
        <small>{t('evidence.shopId')}: {item.shop_id}</small>
        <span>৳ {minorToTaka(item.amount_minor)} · {description(item.status)}</span>
        <small>{t('evidence.period')}: {item.subscription_from} {t('evidence.from')} {item.subscription_to}</small>
        {item.status==='PENDING'&&<button type="button" className="od-secondary"
          disabled={!enabled||pendingNow} onClick={()=>{
            setReviewTarget(item.id);setReviewRef('');setReviewAmount('');
            setReviewHash('');setReviewConfirmed(false);setReviewReason('');
          }}>{t('evidence.selectReview')}</button>}
      </article>)}
      {page.hasNext&&<button className="od-secondary" type="button"
        disabled={busy} onClick={()=>void more()}>{t('evidence.more')}</button>}
      <button type="button" className="od-secondary" disabled={busy}
        onClick={()=>void refresh()}>{t('evidence.refresh')}</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <form className="od-action-form od-contract" onSubmit={capture}>
        <h4>{t('evidence.newClaim')}</h4>
        <label>{t('evidence.verifiedShop')}
          <input required value={shopId} disabled={busy||pendingNow}
            placeholder="Shop UUID" onChange={e=>setShopId(e.target.value)} />
        </label>
        <label>{t('evidence.channel')}
          <select value={channel} disabled={busy||pendingNow}
            onChange={e=>setChannel(e.target.value as typeof channel)}>
            <option value="BKASH_MERCHANT">{t('evidence.bkash')}</option>
            <option value="BANK_TRANSFER">{t('evidence.bank')}</option>
          </select>
        </label>
        <label>{t('evidence.reference')}
          <input required value={externalRef} maxLength={64} disabled={busy||pendingNow}
            onChange={e=>setExternalRef(e.target.value)}/>
        </label>
        <label>{t('evidence.claimedAmount')}
          <input required inputMode="decimal" value={amount} disabled={busy||pendingNow}
            onChange={e=>setAmount(e.target.value)}/>
        </label>
        <label>{t('evidence.claimedTime')}
          <input type="datetime-local" required value={paidAt} disabled={busy||pendingNow}
            onChange={e=>setPaidAt(e.target.value)}/>
        </label>
        <label>{t('evidence.start')}
          <input type="date" required value={periodFrom} disabled={busy||pendingNow}
            onChange={e=>setPeriodFrom(e.target.value)}/>
        </label>
        <label>{t('evidence.end')}
          <input type="date" required value={periodTo} disabled={busy||pendingNow}
            onChange={e=>setPeriodTo(e.target.value)}/>
        </label>
        <label>{t('evidence.originalFile')}
          <input type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
            disabled={busy||pendingNow} onChange={e=>void hashFile(e,'claim')}/>
        </label>
        {claimHash&&<small>{t('evidence.localHash')}: <code className="od-hash">{claimHash}</code></small>}
        <label>{t('evidence.claimReason')}
          <textarea required minLength={8} maxLength={500} value={claimReason}
            disabled={busy||pendingNow} onChange={e=>setClaimReason(e.target.value)}/>
        </label>
        <label className="od-confirm"><input type="checkbox" checked={claimConfirmed}
          disabled={busy||pendingNow} onChange={e=>setClaimConfirmed(e.target.checked)}/>
          {t('evidence.claimConfirm')}
        </label>
        <button className="od-primary" type="submit"
          disabled={busy||pendingNow||!claimConfirmed||!claimHash}>{t('evidence.claimSubmit')}</button>
      </form>
      <form className="od-action-form od-contract" onSubmit={review}>
        <h4>{t('evidence.reviewTitle')}</h4>
        <p>{t('evidence.reviewDisclaimer')}</p>
        <label>{t('evidence.claimUuid')}
          <input required value={reviewTarget} disabled={busy||pendingNow}
            onChange={e=>setReviewTarget(e.target.value)}/>
        </label>
        <label>{t('evidence.statementRef')}
          <input required value={reviewRef} disabled={busy||pendingNow}
            onChange={e=>setReviewRef(e.target.value)}/>
        </label>
        <label>{t('evidence.statementAmount')}
          <input required inputMode="decimal" value={reviewAmount} disabled={busy||pendingNow}
            onChange={e=>setReviewAmount(e.target.value)}/>
        </label>
        <label>{t('evidence.reviewFile')}
          <input type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
            disabled={busy||pendingNow} onChange={e=>void hashFile(e,'review')}/>
        </label>
        {reviewHash&&<small>{t('evidence.reviewHash')}: <code className="od-hash">{reviewHash}</code></small>}
        <label>{t('evidence.decision')}
          <select value={reviewDecision} disabled={busy||pendingNow}
            onChange={e=>setReviewDecision(e.target.value as typeof reviewDecision)}>
            <option value="EVIDENCE_CHECKED">{t('evidence.checkedOption')}</option>
            <option value="REJECTED">{t('evidence.rejectedOption')}</option>
          </select>
        </label>
        <label>{t('evidence.reviewReason')}
          <textarea required minLength={8} maxLength={500} value={reviewReason}
            disabled={busy||pendingNow} onChange={e=>setReviewReason(e.target.value)}/>
        </label>
        <label className="od-confirm"><input type="checkbox" checked={reviewConfirmed}
          disabled={busy||pendingNow} onChange={e=>setReviewConfirmed(e.target.checked)}/>
          {t('evidence.reviewConfirm')}
        </label>
        <button className="od-primary" type="submit"
          disabled={busy||pendingNow||!reviewConfirmed||!reviewHash}>
          {t('evidence.reviewSubmit')}
        </button>
      </form>
    </div>}
  </section>;
}
