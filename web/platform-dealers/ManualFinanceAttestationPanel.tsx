import React,{useEffect,useRef,useState} from 'react';
import {
  loadFinanceCapability,loadFinanceQueue,loadFinanceAttestations,
  submitFinanceAttestation,fingerprintEvidence,takaToMinor,
  type FinanceAttestationBody,type FinanceQueue,type FinancePage
} from './manual-finance-admin-api.js';
import {minorToTaka} from './dealer-contract-draft.js';
import {useLanguage} from '../i18n.js';
import {safeDealerDisplayError} from './dealer-display-error.js';

type Pending={claimId:string;body:FinanceAttestationBody};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function ManualFinanceAttestationPanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string;
}){
  const {t}=useLanguage();
  const [eligible,setEligible]=useState(false);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [queue,setQueue]=useState<FinanceQueue|null>(null);
  const [history,setHistory]=useState<FinancePage|null>(null);
  const [claimId,setClaimId]=useState('');
  const [reference,setReference]=useState('');
  const [amount,setAmount]=useState('');
  const [statementHash,setStatementHash]=useState('');
  const [statementAt,setStatementAt]=useState('');
  const [reason,setReason]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [version,setVersion]=useState(0);
  const pending=useRef<Pending|null>(null);
  const fileRevision=useRef(0);
  const pendingNow=pending.current!==null;
  useEffect(()=>{
    let active=true;
    setEligible(false);setQueue(null);setHistory(null);setError('');setSuccess('');
    if(!enabled)return ()=>{active=false;};
    setLoading(true);
    void loadFinanceCapability().then(async capability=>{
      if(!active)return;
      if(!capability.eligible){
        setError(t('financeAttest.denied'));
        return;
      }
      const [next,already]=await Promise.all([loadFinanceQueue(),loadFinanceAttestations()]);
      if(active){setEligible(true);setQueue(next);setHistory(already);}
    }).catch(e=>{if(active)setError(safeDealerDisplayError(e,t,'financeAttest.permissionError'));})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[enabled,sessionScope]);
  useEffect(()=>{
    if(!pendingNow)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[pendingNow,version]);
  async function refresh(){
    if(!eligible)return;
    const [next,already]=await Promise.all([loadFinanceQueue(),loadFinanceAttestations()]);
    setQueue(next);setHistory(already);
  }
  async function hashFile(event:React.ChangeEvent<HTMLInputElement>){
    const file=event.target.files?.[0];const rev=++fileRevision.current;
    setStatementHash('');setError('');
    if(!file)return;
    setBusy(true);
    try{
      const hash=await fingerprintEvidence(file);
      if(rev===fileRevision.current)setStatementHash(hash);
    }catch(e){if(rev===fileRevision.current)setError(safeDealerDisplayError(e,t,'financeAttest.fileError'));}
    finally{if(rev===fileRevision.current)setBusy(false);}
  }
  async function send(original:Pending){
    setBusy(true);setError('');setSuccess('');
    try{
      await submitFinanceAttestation(original.claimId,original.body);
      pending.current=null;setVersion(v=>v+1);
      setSuccess(t('financeAttest.success'));
      await refresh();
    }catch(e){setError(safeDealerDisplayError(e,t,'financeAttest.uncertain'));}
    finally{setBusy(false);}
  }
  function submit(event:React.FormEvent){
    event.preventDefault();
    if(!eligible||busy||pendingNow||!confirmed||!uuid.test(claimId))return;
    const candidate=queue?.items.find(x=>x.id===claimId);
    const minor=takaToMinor(amount);
    const dateValue=new Date(statementAt);
    if(!candidate||!minor||minor==='0'||!statementHash||
      !Number.isFinite(dateValue.getTime())||reason.trim().length<8||
      candidate.external_reference!==reference.trim().toUpperCase()||
      candidate.amount_minor!==minor||
      candidate.reviewed_statement_sha256!==statementHash){
      setError(t('financeAttest.mismatch'));return;
    }
    const body:FinanceAttestationBody={
      settlementReference:reference.trim().toUpperCase(),
      grossReceivedMinor:minor,statementSha256:statementHash,
      statementCheckedAt:dateValue.toISOString(),reason:reason.trim(),
      requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current={claimId,body};setVersion(v=>v+1);
    void send(pending.current);
  }
  return <section className="od-private od-manual-evidence" aria-label={t('financeAttest.section')}>
    <h4>{t('financeAttest.title')}</h4>
    <p className="od-unavailable">{t('financeAttest.disclaimer')}</p>
    {!enabled&&<p role="status">{t('financeAttest.gateOff')}</p>}
    {loading&&<p role="status">{t('financeAttest.checking')}</p>}
    {error&&<p className="od-error" role="alert">{error}</p>}
    {success&&<p className="od-success" role="status">{success}</p>}
    {pendingNow&&<div className="od-warning" role="status">
      {t('financeAttest.pending')}
      <button type="button" className="od-secondary" disabled={busy||!eligible}
        onClick={()=>pending.current&&void send(pending.current)}>{t('financeAttest.retry')}</button>
    </div>}
    {eligible&&<div className="od-manual-forms">
      <div className="od-contract">
        <h4>{t('financeAttest.queue')}</h4>
        {queue?.items.length===0&&<p>{t('financeAttest.noQueue')}</p>}
        {queue?.items.map(item=><article key={item.id} className="od-contract">
          <strong>{item.payment_channel==='BKASH_MERCHANT'?'bKash Merchant':'Bank'} · {item.external_reference}</strong>
          <small>{t('financeAttest.shop')}: {item.shop_id}</small>
          <span>৳ {minorToTaka(item.amount_minor)}</span>
          <small>{t('financeAttest.statementHash')}: {item.reviewed_statement_sha256}</small>
          <button className="od-secondary" type="button" disabled={busy||pendingNow}
            onClick={()=>{setClaimId(item.id);setReference('');setAmount('');
              setStatementHash('');setStatementAt('');setReason('');setConfirmed(false);}}>
            {t('financeAttest.choose')}
          </button>
        </article>)}
        {queue?.hasNext&&<button className="od-secondary" disabled={busy} type="button"
          onClick={()=>void loadFinanceQueue(queue.nextCursor??undefined).then(next=>{
            setQueue(old=>old?{...old,items:[...old.items,...next.items],
              hasNext:next.hasNext,nextCursor:next.nextCursor}:next);
          }).catch(e=>setError(safeDealerDisplayError(e,t,'financeAttest.queueError')))}>{t('financeAttest.more')}</button>}
        <h4>{t('financeAttest.history')}</h4>
        {history?.items.map(x=><p key={x.id}>
          <strong>{x.settlement_reference}</strong> · ৳{minorToTaka(x.gross_received_minor)}
          <small> · {t('financeAttest.notIncome')}</small>
        </p>)}
      </div>
      <form className="od-action-form od-contract" onSubmit={submit}>
        <h4>{t('financeAttest.formTitle')}</h4>
        <label>{t('financeAttest.claimId')}
          <input value={claimId} required disabled={busy||pendingNow} readOnly
            placeholder={t('financeAttest.pickClaim')}/>
        </label>
        <label>{t('financeAttest.reference')}
          <input value={reference} required maxLength={64} disabled={busy||pendingNow}
            onChange={e=>setReference(e.target.value)}/>
        </label>
        <label>{t('financeAttest.amount')}
          <input value={amount} required inputMode="decimal" disabled={busy||pendingNow}
            onChange={e=>setAmount(e.target.value)}/>
        </label>
        <label>{t('financeAttest.file')}
          <input type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
            disabled={busy||pendingNow} onChange={e=>void hashFile(e)}/>
        </label>
        {statementHash&&<small>{t('financeAttest.localHash')}: <code className="od-hash">{statementHash}</code></small>}
        <label>{t('financeAttest.checkedAt')}
          <input type="datetime-local" required disabled={busy||pendingNow}
            value={statementAt} onChange={e=>setStatementAt(e.target.value)}/>
        </label>
        <label>{t('financeAttest.reason')}
          <textarea value={reason} required minLength={8} maxLength={500}
            disabled={busy||pendingNow} onChange={e=>setReason(e.target.value)}/>
        </label>
        <label className="od-confirm"><input type="checkbox" checked={confirmed}
          disabled={busy||pendingNow} onChange={e=>setConfirmed(e.target.checked)}/>
          {t('financeAttest.confirm')}
        </label>
        <button type="submit" className="od-primary"
          disabled={busy||pendingNow||!confirmed||!claimId||!statementHash}>
          {t('financeAttest.submit')}
        </button>
      </form>
    </div>}
  </section>;
}
