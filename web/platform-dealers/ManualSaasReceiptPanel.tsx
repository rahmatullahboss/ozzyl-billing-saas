import React,{useEffect,useRef,useState} from 'react';
import {minorToTaka} from './dealer-contract-draft.js';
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
        if(live)setError(e instanceof Error?e.message:'Owner settlement permission যাচাই হয়নি');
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
      if(result.status!=='INTERNAL_MANUAL_SAAS_RECEIPT')throw new Error('Receipt status invalid');
      pending.current=null;setRevision(v=>v+1);
      setSuccess('Owner-certified manual SaaS collection receipt সংরক্ষিত। Subscription renewal, dealer commission ও payout হয়নি।');
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:'Receipt অনিশ্চিত—একই key দিয়ে Retry করুন');}
    finally{setBusy(false);}
  }
  function submit(e:React.FormEvent){
    e.preventDefault();
    if(!enabled||!ready||busy||pendingNow||!confirmed||reason.trim().length<8)return;
    const source=sources.find(x=>x.id===selected);
    if(!source||receipts?.items.some(x=>x.certificate_id===selected)){
      setError('স্বাধীন owner-approved certificate পাওয়া যায়নি বা ইতিমধ্যে পোস্ট হয়েছে।');return;
    }
    const body:ManualReceiptInput={
      certificateId:source.id,clearingCandidateId:source.clearing_candidate_id,
      reason:reason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current=body;setRevision(x=>x+1);
    void send(body);
  }
  return <section className="od-private od-manual-evidence" aria-label="Owner-certified SaaS manual receipts">
    <h4>Owner-certified SaaS Collection — Internal Receipt</h4>
    <p className="od-unavailable">
      Owner-প্রস্তুত মূল bank/bKash Merchant statement certificate ছাড়া এখানে কোনো receipt
      তৈরি করা যাবে না। এটি হাতে যাচাই করা internal SaaS collection, gateway API-confirmed
      payment নয়। এটি VAT/EFD invoice নয়। Subscription renewal, dealer earnings বা payout
      এই form কখনো করবে না।
    </p>
    {!enabled&&<p role="status">Internal receipt permission gate বন্ধ।</p>}
    {error&&<p role="alert" className="od-error">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {pendingNow&&<div className="od-warning" role="status">
      আগের posting অনিশ্চিত। নতুন receipt নিষিদ্ধ; একই requestKey দিয়ে Retry করুন।
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void send(pending.current)}>একই SaaS Receipt Retry</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <div className="od-contract">
        <h4>Owner-approved provider statement certificates</h4>
        {sources.map(s=><article className="od-contract" key={s.id}>
          <strong>{s.payment_channel} · {s.external_reference}</strong>
          <small>Shop: {s.shop_id} · {s.receiving_account_label}</small>
          <span>মূল statement থেকে owner নথিভুক্ত: ৳{minorToTaka(s.received_minor)}</span>
          <small>Source settled time: {s.verified_settled_at}</small>
          <button className="od-secondary" type="button"
            disabled={pendingNow||busy||receipts?.items.some(r=>r.certificate_id===s.id)}
            onClick={()=>{setSelected(s.id);setConfirmed(false);setReason('');setError('');}}>
            Final independent Finance posting-এর জন্য নির্বাচন
          </button>
        </article>)}
        {sources.length===0&&<p>Owner-certified external settlement certificate নেই—receipt posting অসম্ভব।</p>}
        <h4>Posted internal manual SaaS receipts</h4>
        {receipts?.items.map(r=><article className="od-contract" key={r.id}>
          <strong>{r.external_reference}</strong>
          <span>৳{minorToTaka(r.received_minor)}</span>
          <small>Shop: {r.shop_id} · {r.subscription_from} — {r.subscription_to}</small>
          <small>Subscription active নয়, commission/payout নয়।</small>
        </article>)}
        {receipts?.items.length===0&&<p>কোনো internal receipt পোস্ট হয়নি।</p>}
      </div>
      <form className="od-action-form od-contract" onSubmit={submit}>
        <h4>স্বাধীন Final Finance posting</h4>
        <label>নির্বাচিত Owner-certificate UUID
          <input required readOnly value={selected} placeholder="বামের certificate নির্বাচন করুন"/>
        </label>
        <label>Original statement reconciliation ও audit কারণ
          <textarea required value={reason} minLength={8} maxLength={500}
            disabled={busy||pendingNow} onChange={e=>setReason(e.target.value)}/>
        </label>
        <p>Shop, receiving account, reference, verified amount ও service period এখানে পরিবর্তনযোগ্য নয়। Receipt পোস্ট হওয়ার পরও Shop entitlement আলাদাভাবে অনুমোদন করতে হবে।</p>
        <label className="od-confirm"><input type="checkbox" checked={confirmed}
          disabled={busy||pendingNow} onChange={e=>setConfirmed(e.target.checked)}/>
          আমি আগের maker, reviewer, Finance attester, allocation/clearing operator বা certificate issuer নই; আসল statement নিজে মিলিয়েছি।
        </label>
        <button className="od-primary" type="submit"
          disabled={!selected||!confirmed||busy||pendingNow}>
          শুধু Internal SaaS Receipt সংরক্ষণ
        </button>
      </form>
    </div>}
  </section>;
}
