import React,{useEffect,useRef,useState} from 'react';
import {loadFinanceAttestations,type FinanceRecord} from './manual-finance-admin-api.js';
import {minorToTaka} from './dealer-contract-draft.js';
import {
  loadManualAllocationCandidates,submitManualAllocationCandidate,
  type AllocationCommand,type AllocationPage
} from './manual-allocation-admin-api.js';

/** Staged Finance allocation, never a real paid receipt or renewal. */
export function ManualAllocationCandidatePanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string;
}){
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
      }).catch(e=>{if(live)setError(e instanceof Error?e.message:'Allocation permission যাচাই হয়নি');});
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
      setSuccess('Source-derived allocation candidate সংরক্ষিত; paid collection, renewal বা commission হয়নি।');
      await refresh();
    }catch(e){
      setError(e instanceof Error?e.message:'অনুরোধ অনিশ্চিত; একই key দিয়ে Retry করুন');
    }finally{setBusy(false);}
  }
  function submit(event:React.FormEvent){
    event.preventDefault();
    if(!ready||!enabled||busy||pendingNow||!confirmed||reason.trim().length<8)return;
    const record=history.find(r=>r.id===selected);
    if(!record||candidates?.items.some(c=>c.finance_attestation_id===record.id)){
      setError('নির্বাচিত Finance attestation ইতিমধ্যে বরাদ্দ হয়েছে অথবা পাওয়া যায়নি।');
      return;
    }
    const body:AllocationCommand={
      financeAttestationId:record.id,reason:reason.trim(),
      requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current=body;setPendingRevision(v=>v+1);
    void send(body);
  }
  return <section className="od-private od-manual-evidence" aria-label="SaaS subscription allocation candidates">
    <h4>SaaS subscription allocation — শুধু প্রস্তাব</h4>
    <p className="od-unavailable">তৃতীয় Finance attestation-এর পরে নির্দিষ্ট Shop, payment reference, পরিমাণ ও subscription period-এর immutable snapshot রাখা হবে। এটি paid receipt, subscription extension, ৫০% commission বা payout নয়।</p>
    {!enabled&&<p role="status">Allocation-এর Admin অনুমতি বন্ধ।</p>}
    {error&&<p role="alert" className="od-error">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {pendingNow&&<div role="status" className="od-warning">
      আগের অনুরোধের ফল অনিশ্চিত। একই requestKey দিয়ে Retry করুন; নতুন allocation নিষিদ্ধ।
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void send(pending.current)}>একই Allocation অনুরোধ Retry</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <div className="od-contract">
        <h4>আগে থেকে Finance-attested settlement</h4>
        {history.length===0&&<p>কোনো Finance statement attestation পাওয়া যায়নি।</p>}
        {history.map(f=><article key={f.id} className="od-contract">
          <strong>{f.settlement_reference}</strong>
          <small>Shop: {f.shop_id}</small>
          <span>৳{minorToTaka(f.gross_received_minor)}</span>
          <button type="button" className="od-secondary"
            disabled={pendingNow||busy||candidates?.items.some(c=>c.finance_attestation_id===f.id)}
            onClick={()=>{
              setSelected(f.id);setReason('');setConfirmed(false);setError('');
            }}>Allocation-এর জন্য নির্বাচন</button>
        </article>)}
        <h4>Immutable allocation candidates</h4>
        {candidates?.items.map(c=><article className="od-contract" key={c.id}>
          <strong>{c.external_reference}</strong>
          <span>৳{minorToTaka(c.amount_minor)} · {c.subscription_from} — {c.subscription_to}</span>
          <small>Shop: {c.shop_id} · Paid/commission নয়</small>
        </article>)}
        {candidates?.items.length===0&&<p>এখনো কোনো allocation candidate নেই।</p>}
      </div>
      <form className="od-action-form od-contract" onSubmit={submit}>
        <h4>Exact source allocation</h4>
        <label>নির্বাচিত Finance attestation ID
          <input readOnly required value={selected} placeholder="বামের তালিকা থেকে নির্বাচন করুন"/>
        </label>
        <label>Allocation-এর Audit কারণ
          <textarea required minLength={8} maxLength={500} value={reason}
            disabled={pendingNow||busy} onChange={e=>setReason(e.target.value)}/>
        </label>
        <p>Shop, amount, reference এবং মেয়াদ এই ফর্ম থেকে পরিবর্তন করা যাবে না। Server ও PostgreSQL নিজে মূল Finance attestation থেকে নেবে।</p>
        <label className="od-confirm"><input type="checkbox" checked={confirmed}
          disabled={pendingNow||busy} onChange={e=>setConfirmed(e.target.checked)}/>
          এটি শুধু allocation candidate; paid receipt ও কমিশন চালু করবে না।
        </label>
        <button type="submit" className="od-primary"
          disabled={!selected||!confirmed||pendingNow||busy}>Allocation candidate সংরক্ষণ</button>
      </form>
    </div>}
  </section>;
}
