import React,{useEffect,useRef,useState} from 'react';
import {minorToTaka} from './dealer-contract-draft.js';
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
      if(live)setError(e instanceof Error?e.message:'SaaS refund permission যাচাই হয়নি');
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
      if(result.status!=='INTERNAL_MANUAL_SAAS_REFUND')throw new Error('Refund reply invalid');
      pending.current=null;setRevision(x=>x+1);
      setSuccess('Original SaaS receipt অপরিবর্তিত রেখে compensating refund/chargeback সংরক্ষিত। Net collection হালনাগাদ; subscription ও Dealer payout অপরিবর্তিত।');
      await refresh();
    }catch(e){
      setError(e instanceof Error?e.message:'Refund result অনিশ্চিত—একই key দিয়ে Retry করুন');
    }finally{setBusy(false);}
  }
  function submit(e:React.FormEvent){
    e.preventDefault();
    if(!enabled||!ready||busy||pendingNow||!confirmed||reason.trim().length<8)return;
    const c=certificates.find(c=>c.id===selected);
    if(!c||history?.items.some(r=>r.certificate_id===c.id)){
      setError('স্বাধীন owner-certified refund source অনুপস্থিত অথবা আগে পোস্ট হয়েছে।');return;
    }
    const body:ManualRefundCommand={
      certificateId:c.id,receiptId:c.receipt_id,
      reason:reason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current=body;setRevision(x=>x+1);
    void send(body);
  }
  return <section className="od-private od-manual-evidence"
    aria-label="Manual SaaS refund and net reconciliation">
    <h4>SaaS Refund/Chargeback এবং Net Collection</h4>
    <p className="od-unavailable">
      কেবল মূল bank/bKash Merchant refund বা chargeback statement owner-certified
      হলে পৃথক Finance actor internal compensating entry দিতে পারবেন। এটি প্রকৃত ব্যাংক/MFS
      থেকে টাকা ফেরত পাঠায় না বা PSP API-verified নয়। Merchant POS customer refund নয়।
      Subscription মেয়াদ, Dealer commission ও payout এখান থেকে বদলাবে না।
    </p>
    {!enabled&&<p role="status">SaaS refund permission gate বন্ধ।</p>}
    {error&&<p role="alert" className="od-error">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {pendingNow&&<div role="status" className="od-warning">
      আগের refund posting অনিশ্চিত। নতুন অনুরোধ বন্ধ; একই requestKey দিয়ে Retry করুন।
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void send(pending.current)}>একই SaaS Refund Retry</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <div className="od-contract">
        <h4>Owner-certified refund/chargeback statements</h4>
        {certificates.map(c=><article className="od-contract" key={c.id}>
          <strong>{c.refund_kind} · {c.refund_reference}</strong>
          <small>Original SaaS receipt: {c.receipt_id} · Shop: {c.shop_id}</small>
          <small>Original receiving account: {c.receiving_account_label}</small>
          <span>Refund evidence: ৳{minorToTaka(c.refund_minor)} · Original ৳{minorToTaka(c.original_received_minor)}</span>
          <small>Verified provider statement timestamp: {c.verified_refunded_at}</small>
          <button type="button" className="od-secondary"
            disabled={pendingNow||busy||history?.items.some(r=>r.certificate_id===c.id)}
            onClick={()=>{setSelected(c.id);setReason('');setConfirmed(false);setError('');}}>
            স্বাধীন Refund posting-এর জন্য নির্বাচন
          </button>
        </article>)}
        {certificates.length===0&&<p>কোনো owner-reviewed original refund statement certificate নেই।</p>}
        <h4>Internal compensation history</h4>
        {history?.items.map(r=><article className="od-contract" key={r.id}>
          <strong>{r.refund_kind} · {r.refund_reference}</strong>
          <span>−৳{minorToTaka(r.refund_minor)}</span>
          <small>Original receipt: {r.receipt_id} · {r.verified_refunded_at}</small>
        </article>)}
        {history?.items.length===0&&<p>কোনো internal refund পোস্ট হয়নি।</p>}
        <h4>Net SaaS collection reconciliation (প্রতি receipt)</h4>
        {net?.items.map(r=><article className="od-contract" key={r.receipt_id}>
          <strong>Receipt: {r.external_reference}</strong>
          <span>Gross ৳{minorToTaka(r.received_minor)} − Refunded ৳{minorToTaka(r.refunded_minor)} = Net ৳{minorToTaka(r.net_minor)}</span>
          <small>Refund events: {r.refund_events} · Shop: {r.shop_id}</small>
          <small>এটি subscription renewal, tax return বা Dealer payable নয়।</small>
        </article>)}
        {net?.items.length===0&&<p>Reconciliation-এর জন্য কোনো posted SaaS receipt নেই।</p>}
      </div>
      <form className="od-action-form od-contract" onSubmit={submit}>
        <h4>স্বাধীন Finance refund posting</h4>
        <label>নির্বাচিত Refund certificate UUID
          <input readOnly required value={selected} placeholder="বামের certificate নির্বাচন করুন"/>
        </label>
        <label>Original statement reconciliation এবং audit কারণ
          <textarea required value={reason} minLength={8} maxLength={500}
            disabled={busy||pendingNow} onChange={e=>setReason(e.target.value)}/>
        </label>
        <p>Original receipt, refund অঙ্ক, provider reference ও event date এখানে বদলানো যাবে না। Remaining balance ও concurrency database lock দিয়ে পরীক্ষা হবে।</p>
        <label className="od-confirm"><input type="checkbox" checked={confirmed}
          disabled={busy||pendingNow} onChange={e=>setConfirmed(e.target.checked)}/>
          আমি original receipt maker বা refund certificate issuer নই; source নিজে মিলিয়েছি এবং এটি শুধু SaaS collection compensation।
        </label>
        <button type="submit" className="od-primary"
          disabled={!selected||!confirmed||busy||pendingNow}>
          শুধু Internal SaaS Refund সংরক্ষণ
        </button>
      </form>
    </div>}
  </section>;
}
