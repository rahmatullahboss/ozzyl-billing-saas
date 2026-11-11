import React,{useEffect,useRef,useState} from 'react';
import {
  createManualClaim,loadManualClaims,reviewManualEvidence,fingerprintEvidence,takaToMinor,minorToTaka,
  type ManualClaimBody,type ManualReviewBody,type ManualClaimsPage
} from './manual-evidence-admin-api.js';

type Pending={
  kind:'claim'|'review';claimId?:string;body:ManualClaimBody|ManualReviewBody;
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function localIso(value:string){
  const d=new Date(value);return Number.isFinite(d.getTime())?d.toISOString():'';
}
const description=(status:string)=>({
  PENDING:'অপেক্ষমাণ প্রমাণ (টাকা যাচাই হয়নি)',
  EVIDENCE_CHECKED:'দ্বিতীয় Admin প্রমাণ মিলিয়েছেন (সংগ্রহ যাচাই নয়)',
  REJECTED:'প্রমাণ প্রত্যাখ্যাত'
})[status]??'অজানা';
export function ManualEvidenceAdminPanel({enabled,sessionScope}:{
  enabled:boolean;sessionScope:string
}){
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
    }).catch(e=>{if(live)setError(e instanceof Error?e.message:'প্রমাণ তালিকা লোড হয়নি');});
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
    }catch(e){setError(e instanceof Error?e.message:'তালিকা লোড হয়নি');}
    finally{setBusy(false);}
  }
  async function refresh(){
    setError('');
    try{const data=await loadManualClaims();setReady(true);setPage(data);}
    catch(e){setReady(false);setError(e instanceof Error?e.message:'তালিকা লোড হয়নি');}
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
    }catch(e){if(rev===fileVersion.current)setError(e instanceof Error?e.message:'ফাইল অনুমোদিত নয়');}
    finally{if(rev===fileVersion.current)setBusy(false);}
  }
  async function run(operation:Pending){
    setBusy(true);setError('');setSuccess('');
    try{
      if(operation.kind==='claim'){
        const result=await createManualClaim(operation.body as ManualClaimBody);
        if(result.status!=='PENDING')throw new Error('দাবির ফল যাচাই করা যায়নি');
        setSuccess('Payment evidence PENDING হিসেবে নথিভুক্ত হয়েছে। টাকা পাওয়া নিশ্চিত নয়।');
      }else{
        const result=await reviewManualEvidence(operation.claimId!,operation.body as ManualReviewBody);
        if(result.status!==(operation.body as ManualReviewBody).decision)
          throw new Error('Review ফল যাচাই করা যায়নি');
        setSuccess('শুধু evidence review সংরক্ষিত হয়েছে। কোনো revenue, subscription renewal, commission বা payout হয়নি।');
      }
      pending.current=null;setPendingVersion(v=>v+1);
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:'ফল অনিশ্চিত; একই requestKey দিয়ে আবার চেষ্টা করুন');}
    finally{setBusy(false);}
  }
  function capture(event:React.FormEvent){
    event.preventDefault();
    if(!ready||!enabled||busy||pending.current||!claimConfirmed||!uuid.test(shopId))return;
    const minor=takaToMinor(amount);
    if(!minor||minor==='0'||!claimHash||!paidAt||!periodFrom||!periodTo||
      !(periodFrom<periodTo)||claimReason.trim().length<8){setError('দোকান, টাকা, reference, মেয়াদ ও evidence যাচাই করুন।');return;}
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
      setError('স্বাধীন statement, reference, amount ও সিদ্ধান্তের কারণ দিন।');return;
    }
    const body:ManualReviewBody={
      decision:reviewDecision,confirmedExternalReference:reviewRef.trim().toUpperCase(),
      confirmedAmountMinor:minor,reviewedStatementSha256:reviewHash,
      reason:reviewReason.trim(),requestKey:crypto.randomUUID().replaceAll('-','')
    };
    pending.current={kind:'review',claimId:reviewTarget,body};setPendingVersion(v=>v+1);
    void run(pending.current);
  }
  return <section className="od-private od-manual-evidence" aria-label="ম্যানুয়াল SaaS payment evidence">
    <h4>ম্যানুয়াল bKash Merchant / ব্যাংক payment evidence</h4>
    <p className="od-unavailable">এখানে শুধু payment claim ও দুই-Admin evidence review হবে। QR, transaction ID, screenshot বা renewal-ই টাকা পাওয়ার চূড়ান্ত প্রমাণ নয়। কমিশন, subscription renewal এবং payout সম্পূর্ণ বন্ধ।</p>
    {!enabled&&<p role="status">ম্যানুয়াল প্রমাণ কার্যক্রমের অনুমতি বন্ধ।</p>}
    {error&&<p className="od-error" role="alert">{error}</p>}
    {success&&<p role="status" className="od-success">{success}</p>}
    {enabled&&!ready&&!error&&<p role="status">ম্যানুয়াল প্রমাণের অনুমতি যাচাই হচ্ছে…</p>}
    {pendingNow&&<div className="od-warning" role="status">
      সার্ভারের ফল নিশ্চিত না হওয়া পর্যন্ত অন্য কোনো পরিবর্তন করবেন না।
      <button type="button" className="od-secondary" disabled={busy||!ready}
        onClick={()=>pending.current&&void run(pending.current)}>একই অনুরোধ Retry</button>
    </div>}
    {ready&&page&&<div className="od-contract">
      <strong>Admin evidence inbox (অর্থনৈতিক হিসাব নয়)</strong>
      {page.items.length===0&&<p>এখনো কোনো দাবি নেই।</p>}
      {page.items.map(item=><article className="od-contract" key={item.id}>
        <strong>{item.payment_channel==='BKASH_MERCHANT'?'bKash Merchant':'Bank'} · {item.external_reference}</strong>
        <small>Shop ID: {item.shop_id}</small>
        <span>৳ {minorToTaka(item.amount_minor)} · {description(item.status)}</span>
        <small>Subscription সময়: {item.subscription_from} থেকে {item.subscription_to}</small>
        {item.status==='PENDING'&&<button type="button" className="od-secondary"
          disabled={!enabled||pendingNow} onClick={()=>{
            setReviewTarget(item.id);setReviewRef('');setReviewAmount('');
            setReviewHash('');setReviewConfirmed(false);setReviewReason('');
          }}>স্বাধীন Admin review নির্বাচন</button>}
      </article>)}
      {page.hasNext&&<button className="od-secondary" type="button"
        disabled={busy} onClick={()=>void more()}>আরও দাবি দেখুন</button>}
      <button type="button" className="od-secondary" disabled={busy}
        onClick={()=>void refresh()}>প্রমাণ তালিকা রিফ্রেশ</button>
    </div>}
    {ready&&<div className="od-manual-forms">
      <form className="od-action-form od-contract" onSubmit={capture}>
        <h4>নতুন payment evidence দাবি</h4>
        <label>দোকানের যাচাইকৃত Shop UUID
          <input required value={shopId} disabled={busy||pendingNow}
            placeholder="Shop UUID" onChange={e=>setShopId(e.target.value)} />
        </label>
        <label>পেমেন্ট চ্যানেল
          <select value={channel} disabled={busy||pendingNow}
            onChange={e=>setChannel(e.target.value as typeof channel)}>
            <option value="BKASH_MERCHANT">bKash Merchant QR (ম্যানুয়াল)</option>
            <option value="BANK_TRANSFER">ব্যাংক ট্রান্সফার</option>
          </select>
        </label>
        <label>Transaction/reference নম্বর
          <input required value={externalRef} maxLength={64} disabled={busy||pendingNow}
            onChange={e=>setExternalRef(e.target.value)}/>
        </label>
        <label>দাবিকৃত SaaS subscription টাকা (৳)
          <input required inputMode="decimal" value={amount} disabled={busy||pendingNow}
            onChange={e=>setAmount(e.target.value)}/>
        </label>
        <label>পেমেন্টের দাবিকৃত সময়
          <input type="datetime-local" required value={paidAt} disabled={busy||pendingNow}
            onChange={e=>setPaidAt(e.target.value)}/>
        </label>
        <label>Subscription শুরু
          <input type="date" required value={periodFrom} disabled={busy||pendingNow}
            onChange={e=>setPeriodFrom(e.target.value)}/>
        </label>
        <label>Subscription শেষ
          <input type="date" required value={periodTo} disabled={busy||pendingNow}
            onChange={e=>setPeriodTo(e.target.value)}/>
        </label>
        <label>আসল প্রমাণ PNG/JPG/PDF (সর্বোচ্চ ৫ MB)
          <input type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
            disabled={busy||pendingNow} onChange={e=>void hashFile(e,'claim')}/>
        </label>
        {claimHash&&<small>Local SHA-256: <code className="od-hash">{claimHash}</code></small>}
        <label>জমার কারণ
          <textarea required minLength={8} maxLength={500} value={claimReason}
            disabled={busy||pendingNow} onChange={e=>setClaimReason(e.target.value)}/>
        </label>
        <label className="od-confirm"><input type="checkbox" checked={claimConfirmed}
          disabled={busy||pendingNow} onChange={e=>setClaimConfirmed(e.target.checked)}/>
          এটি কেবল যাচাইবিহীন দাবি, প্রাপ্ত আয় নয়—বুঝেছি।
        </label>
        <button className="od-primary" type="submit"
          disabled={busy||pendingNow||!claimConfirmed||!claimHash}>PENDING প্রমাণ জমা দিন</button>
      </form>
      <form className="od-action-form od-contract" onSubmit={review}>
        <h4>অন্য অনুমোদিত Admin-এর প্রমাণ review</h4>
        <p>নিজের জমা দেওয়া দাবি নিজে review করা যাবে না। স্বাধীন statement যাচাই করে নিশ্চিত তথ্য নতুন করে লিখতে হবে।</p>
        <label>দাবির Claim UUID
          <input required value={reviewTarget} disabled={busy||pendingNow}
            onChange={e=>setReviewTarget(e.target.value)}/>
        </label>
        <label>Statement-এ দেখা transaction reference
          <input required value={reviewRef} disabled={busy||pendingNow}
            onChange={e=>setReviewRef(e.target.value)}/>
        </label>
        <label>Statement-এ দেখা amount (৳)
          <input required inputMode="decimal" value={reviewAmount} disabled={busy||pendingNow}
            onChange={e=>setReviewAmount(e.target.value)}/>
        </label>
        <label>স্বাধীনভাবে দেখা statement PNG/JPG/PDF
          <input type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
            disabled={busy||pendingNow} onChange={e=>void hashFile(e,'review')}/>
        </label>
        {reviewHash&&<small>Review statement SHA-256: <code className="od-hash">{reviewHash}</code></small>}
        <label>সিদ্ধান্ত
          <select value={reviewDecision} disabled={busy||pendingNow}
            onChange={e=>setReviewDecision(e.target.value as typeof reviewDecision)}>
            <option value="EVIDENCE_CHECKED">প্রমাণের তথ্য মেলানো হয়েছে (আয় নয়)</option>
            <option value="REJECTED">প্রমাণ প্রত্যাখ্যান</option>
          </select>
        </label>
        <label>Review কারণ
          <textarea required minLength={8} maxLength={500} value={reviewReason}
            disabled={busy||pendingNow} onChange={e=>setReviewReason(e.target.value)}/>
        </label>
        <label className="od-confirm"><input type="checkbox" checked={reviewConfirmed}
          disabled={busy||pendingNow} onChange={e=>setReviewConfirmed(e.target.checked)}/>
          স্বাধীনভাবে reference ও amount মিলিয়েছি; এটি collection verification নয়।
        </label>
        <button className="od-primary" type="submit"
          disabled={busy||pendingNow||!reviewConfirmed||!reviewHash}>
          শুধু evidence review সংরক্ষণ
        </button>
      </form>
    </div>}
  </section>;
}
