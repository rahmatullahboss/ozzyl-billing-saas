import React,{useEffect,useRef,useState} from 'react';
import {fingerprintEvidence} from './manual-evidence-admin-api.js';
import {minorToTaka} from './dealer-contract-draft.js';
import {
  loadManualAllocationCandidates,type AllocationRow
} from './manual-allocation-admin-api.js';
import {
  loadApprovedReceivingAccounts,loadManualClearingCandidates,
  submitManualClearingCandidate,
  type AccountRow,type ClearingInput,type ClearingPage
} from './manual-clearing-admin-api.js';

export function ManualClearingCandidatePanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string;
}){
  const [ready,setReady]=useState(false);
  const [allocations,setAllocations]=useState<AllocationRow[]>([]);
  const [accounts,setAccounts]=useState<AccountRow[]>([]);
  const [previous,setPrevious]=useState<ClearingPage|null>(null);
  const [selected,setSelected]=useState('');
  const [accountId,setAccountId]=useState('');
  const [statementHash,setStatementHash]=useState('');
  const [observedTime,setObservedTime]=useState('');
  const [reason,setReason]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [revision,setRevision]=useState(0);
  const fileRevision=useRef(0);
  const pending=useRef<ClearingInput|null>(null);
  const pendingNow=pending.current!==null;
  useEffect(()=>{
    let alive=true;
    setReady(false);setAllocations([]);setAccounts([]);setPrevious(null);
    setSelected('');setAccountId('');setConfirmed(false);setStatementHash('');
    setError('');setSuccess('');
    if(!enabled)return ()=>{alive=false;};
    void Promise.all([
      loadManualAllocationCandidates(),loadApprovedReceivingAccounts(),
      loadManualClearingCandidates()
    ]).then(([source,approved,already])=>{
      if(alive){setAllocations(source.items);setAccounts(approved.items);
        setPrevious(already);setReady(true);}
    }).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Clearing authority যাচাই হয়নি');});
    return ()=>{alive=false;};
  },[enabled,sessionScope]);
  useEffect(()=>{
    if(!pendingNow)return;
    const beforeUnload=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',beforeUnload);
    return ()=>window.removeEventListener('beforeunload',beforeUnload);
  },[pendingNow,revision]);
  const source=allocations.find(a=>a.id===selected);
  const approvedAccounts=accounts.filter(a=>a.payment_channel===source?.payment_channel);
  async function pickFile(e:React.ChangeEvent<HTMLInputElement>){
    const revision=++fileRevision.current;
    setStatementHash('');setError('');
    const file=e.target.files?.[0];if(!file)return;
    setBusy(true);
    try{
      const digest=await fingerprintEvidence(file);
      if(revision===fileRevision.current)setStatementHash(digest);
    }catch(error){
      if(revision===fileRevision.current)setError(
        error instanceof Error?error.message:'Statement যাচাই হয়নি');
    }finally{if(revision===fileRevision.current)setBusy(false);}
  }
  async function refresh(){
    const [source,accounts,already]=await Promise.all([
      loadManualAllocationCandidates(),loadApprovedReceivingAccounts(),
      loadManualClearingCandidates()
    ]);
    setAllocations(source.items);setAccounts(accounts.items);setPrevious(already);
  }
  async function send(body:ClearingInput){
    setBusy(true);setError('');setSuccess('');
    try{
      await submitManualClearingCandidate(body);
      pending.current=null;setRevision(v=>v+1);
      setSuccess('শুধু manual clearing candidate সংরক্ষিত; external payment verification, আয় বা কমিশন হয়নি।');
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:'Clearing status অনিশ্চিত; একই key দিয়ে Retry করুন');}
    finally{setBusy(false);}
  }
  function submit(event:React.FormEvent){
    event.preventDefault();
    if(!enabled||!ready||pendingNow||busy||!source||!confirmed||
      !statementHash||reason.trim().length<8)return;
    if(!approvedAccounts.find(a=>a.id===accountId)){
      setError('অনুমোদিত ও একই payment-channel receiving account নির্বাচন করুন।');return;
    }
    const at=new Date(observedTime);
    if(!Number.isFinite(at.getTime())||at.getTime()>Date.now()+5*60000){
      setError('Statement-এর clearing সময় ভবিষ্যতের হতে পারে না।');return;
    }
    const body:ClearingInput={
      allocationCandidateId:source.id,receivingAccountId:accountId,
      statementSha256:statementHash,observedSettledAt:at.toISOString(),
      reason:reason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current=body;setRevision(v=>v+1);
    void send(body);
  }
  return <section className="od-private od-manual-evidence"
    aria-label="Independent SaaS manual clearing candidate">
    <h4>স্বতন্ত্র Manual Clearing — শুধু প্রমাণের প্রস্তাব</h4>
    <p className="od-unavailable">
      আগের claim maker, evidence checker, Finance attester বা allocation operator
      এই clearing করতে পারবেন না। শুধু owner-অনুমোদিত masked receiving account নির্বাচন করা যাবে।
      সরকারি/PSP verified payment, subscription renewal, Dealer earning বা payout এখানে নেই।
    </p>
    {!enabled&&<p role="status">Clearing permission gate বন্ধ।</p>}
    {error&&<p role="alert" className="od-error">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {pendingNow&&<div role="status" className="od-warning">
      আগের ফল অনিশ্চিত। নতুন অনুরোধ বন্ধ; একই requestKey দিয়ে Retry করুন।
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void send(pending.current)}>একই Clearing অনুরোধ Retry</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <div className="od-contract">
        <h4>Finance allocation প্রমাণ</h4>
        {allocations.map(a=><article className="od-contract" key={a.id}>
          <strong>{a.external_reference}</strong>
          <small>Shop: {a.shop_id}</small>
          <span>দাবিকৃত ৳{minorToTaka(a.amount_minor)}</span>
          <small>{a.payment_channel} · {a.subscription_from} — {a.subscription_to}</small>
          <button className="od-secondary" type="button" disabled={pendingNow||busy||
            previous?.items.some(p=>p.allocation_candidate_id===a.id)}
            onClick={()=>{setSelected(a.id);setAccountId('');setStatementHash('');
              setObservedTime('');setReason('');setConfirmed(false);}}>
            স্বাধীন Clearing-এর জন্য নির্বাচন
          </button>
        </article>)}
        {allocations.length===0&&<p>কোনো Finance allocation পাওয়া যায়নি।</p>}
        <h4>অপরিবর্তনীয় Clearing candidates</h4>
        {previous?.items.map(p=><article className="od-contract" key={p.id}>
          <strong>{p.external_reference}</strong>
          <span>৳{minorToTaka(p.gross_minor)}</span>
          <small>Shop: {p.shop_id} · Received নয়, payable নয়</small>
        </article>)}
        {previous?.items.length===0&&<p>এখনো কোনো clearing প্রস্তাব নেই।</p>}
      </div>
      <form className="od-action-form od-contract" onSubmit={submit}>
        <h4>স্বাধীন statement মিলিয়ে প্রস্তাব দিন</h4>
        <label>নির্বাচিত Allocation UUID
          <input required readOnly value={selected} placeholder="বামের allocation নির্বাচন করুন"/>
        </label>
        <label>Owner-অনুমোদিত receiving account
          <select required disabled={busy||pendingNow||!source} value={accountId}
            onChange={e=>setAccountId(e.target.value)}>
            <option value="">সঠিক receiving account নির্বাচন করুন</option>
            {approvedAccounts.map(a=><option value={a.id} key={a.id}>{a.masked_label}</option>)}
          </select>
        </label>
        <label>নিজে দেখা official bank/bKash statement PNG/JPG/PDF (≤5 MB)
          <input type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
            disabled={busy||pendingNow} onChange={e=>void pickFile(e)}/>
        </label>
        {statementHash&&<small>শুধু স্থানীয় SHA-256: <code className="od-hash">{statementHash}</code></small>}
        <label>Statement-এ দেখা settlement timestamp
          <input type="datetime-local" required value={observedTime}
            disabled={busy||pendingNow} onChange={e=>setObservedTime(e.target.value)}/>
        </label>
        <label>স্বতন্ত্র clearing check ও audit কারণ
          <textarea required minLength={8} maxLength={500} value={reason}
            disabled={busy||pendingNow} onChange={e=>setReason(e.target.value)}/>
        </label>
        <p>Shop, reference ও টাকার অঙ্ক এখানে পরিবর্তন করা যাবে না। Statement bytes সার্ভারে upload নয়; শুধু SHA-256 মিলবে।</p>
        <label className="od-confirm"><input type="checkbox" checked={confirmed}
          disabled={busy||pendingNow} onChange={e=>setConfirmed(e.target.checked)}/>
          আমি আগের চার ধাপের operator নই। এটি paid receipt বা commission posting নয়।
        </label>
        <button type="submit" className="od-primary"
          disabled={!selected||!accountId||!statementHash||!observedTime||
            !confirmed||pendingNow||busy}>
          শুধু Clearing candidate সংরক্ষণ
        </button>
      </form>
    </div>}
  </section>;
}
