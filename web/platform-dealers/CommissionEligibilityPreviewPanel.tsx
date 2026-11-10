import React,{useEffect,useRef,useState} from 'react';
import {
  loadCommissionPreviews,createCommissionPreview,
  type CommissionPreviewRequest,type CommissionPreviewPage
} from './commission-eligibility-preview-api.js';
import {
  loadManualAllocationCandidates,type AllocationRow
} from './manual-allocation-admin-api.js';
import {minorToTaka} from './dealer-contract-draft.js';
import {loadNetCommissionReadiness,type NetCommissionReadinessPage}
  from './net-commission-readiness-api.js';

export function CommissionEligibilityPreviewPanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string;
}){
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
      }).catch(e=>{if(active)setError(e instanceof Error?e.message:'প্রিভিউ অনুমতি যাচাই হয়নি');});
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
      setError(e instanceof Error?e.message:'Net receipt readiness দেখা যাচ্ছে না');
    }finally{setNetBusy(false);}
  }
  async function send(body:CommissionPreviewRequest){
    setBusy(true);setError('');setSuccess('');
    try{
      const response=await createCommissionPreview(body);
      if(response.status!=='ELIGIBILITY_PREVIEW')throw new Error('Preview status invalid');
      pending.current=null;setRevision(v=>v+1);
      setSuccess('শুধু সম্ভাব্য ৫০% যোগ্যতা যাচাই হয়েছে—কোনো কমিশন অর্জিত বা payable হয়নি।');
      await refresh();
    }catch(e){
      setError(e instanceof Error?e.message:'প্রিভিউ অনিশ্চিত; একই requestKey দিয়ে Retry করুন');
    }finally{setBusy(false);}
  }
  function submit(event:React.FormEvent){
    event.preventDefault();
    if(!ready||!enabled||busy||pendingNow||!confirm||reason.trim().length<8)return;
    if(!sources.find(a=>a.id===selected)){
      setError('অনুমোদিত allocation candidate খুঁজে পাওয়া যায়নি।');return;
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
    <h4>Dealer কমিশন যোগ্যতা — শুধুমাত্র প্রিভিউ</h4>
    <p className="od-unavailable">
      এটি দাবিকৃত payment সময়ের SIGNED contract ও Shop attribution দেখে ৫০% gross সম্ভাব্য অঙ্ক দেখায়।
      আসল টাকা পাওয়া, কর/withholding, refund, earned commission বা payout নিশ্চিত করে না।
      অর্ধ পয়সা থাকলে তা আলাদাভাবে দেখাবে; rounding/payout policy অনুমোদিত নয়।
    </p>
    {!enabled&&<p role="status">কমিশন যোগ্যতা প্রিভিউর অনুমতি বন্ধ।</p>}
    {error&&<p role="alert" className="od-error">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {pendingNow&&<div className="od-warning" role="status">
      আগের ফল অনিশ্চিত। নতুন আরেকটি প্রিভিউর আগে একই requestKey দিয়ে Retry করুন।
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void send(pending.current)}>একই Preview Retry</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <div className="od-contract">
        <h4>Finance allocation candidates</h4>
        {sources.map(a=><article className="od-contract" key={a.id}>
          <strong>{a.external_reference}</strong>
          <small>Shop: {a.shop_id}</small>
          <span>দাবিকৃত ৳{minorToTaka(a.amount_minor)}</span>
          <button type="button" className="od-secondary"
            disabled={busy||pendingNow||previews?.items.some(p=>p.allocation_candidate_id===a.id)}
            onClick={()=>{setSelected(a.id);setReason('');setConfirm(false);setError('');}}>
            সম্ভাব্য Dealer যোগ্যতা নির্বাচন
          </button>
        </article>)}
        {sources.length===0&&<p>কোনো Finance allocation candidate নেই।</p>}
        <h4>CP73 — Net collection source-readiness</h4>
        <p className="od-unavailable">
          শুধু owner-reviewed internal receipt ও posted refunds-এর ভিত্তিতে
          প্রাথমিক reconciliation। Signed attribution পুনরায় settlement timestamp-এ
          মিলানো হয়। এখানে দেখানো কোনো অঙ্কই externally verified collection,
          earned Dealer commission বা payout নয়।
        </p>
        <button type="button" className="od-secondary"
          disabled={busy||pendingNow||netBusy}
          onClick={()=>void checkInternalNet()}>
          {netBusy?'যাচাই চলছে…':'CP73 Net source যাচাই'}
        </button>
        {netPage&&<div role="region" aria-label="CP73 internal net readiness">
          {netPage.items.map(item=><article className="od-contract" key={item.receiptId}>
            <strong>Receipt: {item.receiptId}</strong>
            <small>Shop: {item.shopId} · Dealer: {item.dealerId??'Unknown'}</small>
            <span>
              Gross ৳{minorToTaka(item.grossMinor)} —
              refund ৳{minorToTaka(item.refundedMinor)} =
              internal net ৳{minorToTaka(item.netMinor)}
            </span>
            <span>
              Provisional 50% floor ৳{minorToTaka(item.provisionalHalfFloorMinor)}
              {item.fractionalPaisaBps===5000?' + অর্ধ পয়সা (unrounded)':''}
            </span>
            <small>
              {item.attributionAtSettlementMatches?'Settlement timestamp-এ attribution মেলে':
                'Settlement timestamp-এ attribution নিশ্চিত নয়'}।
              {item.refundReviewRequired?' Refund review প্রয়োজন।':''}
              PSP verified: NO · Payable: NO
            </small>
          </article>)}
          {netPage.items.length===0&&<p>কোনো owner-reviewed receipt পাওয়া যায়নি।</p>}
          {netPage.hasNext&&netPage.nextCursor&&
            <button type="button" className="od-secondary"
              disabled={netBusy||busy||pendingNow}
              onClick={()=>void checkInternalNet(netPage.nextCursor!)}>
              আরও CP73 source দেখুন
            </button>}
        </div>}
        <h4>পূর্বের সম্ভাব্য ৫০% হিসাব</h4>
        {previews?.items.map(p=><article className="od-contract" key={p.id}>
          <strong>Dealer: {p.dealer_id}</strong>
          <small>Shop: {p.shop_id}</small>
          <span>দাবিকৃত ৳{minorToTaka(p.candidate_gross_minor)} থেকে পূর্ণ পয়সার অর্ধেক ৳{minorToTaka(p.gross_half_floor_minor)}</span>
          <small>{p.fractional_paisa_bps===5000?'অবশিষ্ট অর্ধ পয়সা — rounding সিদ্ধান্ত হয়নি':'অতিরিক্ত ভগ্নাংশ নেই'}; অর্থপ্রাপ্তি বা payable নয়</small>
        </article>)}
        {previews?.items.length===0&&<p>এখনো কোনো যোগ্যতা প্রিভিউ নেই।</p>}
      </div>
      <form className="od-action-form od-contract" onSubmit={submit}>
        <h4>SIGNED attribution যাচাই</h4>
        <label>নির্বাচিত Allocation candidate UUID
          <input readOnly required value={selected} placeholder="বামের allocation নির্বাচন করুন"/>
        </label>
        <label>Audit কারণ
          <textarea required minLength={8} maxLength={500} value={reason}
            disabled={busy||pendingNow} onChange={e=>setReason(e.target.value)}/>
        </label>
        <p>Dealer, Shop, payment amount, ৫০% হার ও তারিখ এই ফর্মে পরিবর্তন করা যায় না। Server ও PostgreSQL মূল প্রমাণ থেকে হিসাব করবে।</p>
        <label className="od-confirm"><input type="checkbox" checked={confirm}
          disabled={busy||pendingNow} onChange={e=>setConfirm(e.target.checked)}/>
          এটি কেবল সম্ভাব্য হিসাব; প্রাপ্ত collection বা কমিশন payable নয়।
        </label>
        <button type="submit" className="od-primary"
          disabled={!selected||!confirm||pendingNow||busy}>যোগ্যতার প্রিভিউ সংরক্ষণ</button>
      </form>
    </div>}
  </section>;
}
