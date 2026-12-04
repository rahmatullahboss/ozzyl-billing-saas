import React,{useEffect,useRef,useState} from 'react';
import type {G15Draft,G15Catalog,G15Identity} from './g15-offline-store.js';
import {
  G15DraftSyncCoordinator,g15StatusText,type G15Review
} from './g15-draft-sync.js';
import './g15-offline-panel.css';

/**
 * Shared React/Capacitor presentation, integration-ready but NOT mounted.
 * The operator initiates every read/review/sync; connectivity events do nothing.
 * A00 owns adding this to the existing BillingWorkspace behind a default-OFF gate.
 */
export function G15OfflineDraftPanel(props:{
  coordinator:G15DraftSyncCoordinator;
  /** Increment when parent saves a local draft in this authenticated scope. */
  refreshRevision?:number;
  /** Authenticated actor/shop scope; A00 must update on every session switch. */
  identity:G15Identity|null;
  catalog:G15Catalog|null;
  catalogStale:boolean;
  online:boolean;
  language:'bn'|'en';
}){
  const {coordinator,identity,catalog,catalogStale,online,language,refreshRevision=0}=props;
  const bn=language==='bn';
  const scope=identity?identity.shopId+':'+identity.actorId:'';
  const [draftSnapshot,setDraftSnapshot]=useState<{scope:string;items:G15Draft[]}>({scope:'',items:[]});
  const [reviewSnapshot,setReviewSnapshot]=useState<{scope:string;item:G15Review|null}>({scope:'',item:null});
  // Render-time fence stops A→B→A stale async completions, even before effects.
  const session=useRef({scope,generation:0});
  if(session.current.scope!==scope)
    session.current={scope,generation:session.current.generation+1};
  const generation=session.current.generation;
  const isCurrent=()=>session.current.scope===scope&&
    session.current.generation===generation;
  const drafts=scope&&draftSnapshot.scope===scope?draftSnapshot.items:[];
  const review=scope&&reviewSnapshot.scope===scope?reviewSnapshot.item:null;
  const [confirmed,setConfirmed]=useState(false);
  const [acceptedPrice,setAcceptedPrice]=useState(false);
  const [loading,setLoading]=useState(false);
  const [problem,setProblem]=useState('');
  const setDrafts=(items:G15Draft[])=>{
    if(!isCurrent())return;
    if(items.some(item=>item.shopId!==identity?.shopId||item.actorId!==identity?.actorId)){
      setDraftSnapshot({scope,items:[]});
      setProblem(bn?'অন্য অ্যাকাউন্টের খসড়া প্রত্যাখ্যান করা হয়েছে।':
        'Mismatched account drafts rejected.');
      return;
    }
    setDraftSnapshot({scope,items});
  };
  const setReview=(item:G15Review|null)=>{
    if(isCurrent())setReviewSnapshot({scope,item});
  };
  const refresh=async()=>{
    if(!isCurrent())return;
    try{
      const rows=await coordinator.list();
      if(isCurrent())setDrafts(rows);
    }catch{
      if(isCurrent())setProblem(bn?'লোকাল খসড়া পড়া যায়নি; বিল তৈরি হয়নি।':
        'Cannot read local drafts; no invoice was created.');
    }
  };
  useEffect(()=>{
    let active=true;
    setDrafts([]);setReview(null);setConfirmed(false);setAcceptedPrice(false);
    setProblem('');setLoading(false);
    if(identity){
      void coordinator.list().then(rows=>{if(active&&isCurrent())setDrafts(rows);})
        .catch(()=>{if(active&&isCurrent())setProblem(bn?'সংরক্ষিত খসড়া পড়া যায়নি।':'Stored drafts unavailable.');});
    }
    return ()=>{active=false;};
  },[coordinator,scope,bn,refreshRevision]);
  const call=async(action:()=>Promise<void>)=>{
    if(loading||!isCurrent())return;
    setLoading(true);setProblem('');
    try{
      await action();
      if(isCurrent())await refresh();
    }catch{
      if(isCurrent())setProblem(bn?'অনুরোধ নিশ্চিত হয়নি। পুনরায় যাচাই করুন।':
        'Request not confirmed. Review the original draft.');
    }finally{if(isCurrent())setLoading(false);}
  };
  const scopedCatalog=identity&&catalog?.shopId===identity.shopId?catalog:null;
  const names=new Map(scopedCatalog?.products.map(p=>[p.id,p.name])??[]);
  return <section className="g15-offline-panel" aria-label={bn?'অফলাইন খসড়া':'Offline drafts'}>
    <header>
      <h3>{bn?'অফলাইন কার্ট খসড়া':'Offline cart drafts'}</h3>
      <p role="status">{!online?(bn?'অফলাইন — কোনো বিক্রি হয়নি':'Offline — no sale has been posted'):
        (bn?'সংযোগ আছে — সিঙ্ক শুধু আপনার অনুমতিতে':'Online — sync requires your confirmation')}</p>
      <small>{catalogStale?(bn?'ক্যাটালগ পুরোনো; মূল্য ও স্টক যাচাই করতে হবে':
        'Catalog stale: price and stock must be rechecked'):
        (bn?'ক্যাটালগ কেবল রেফারেন্স; সার্ভারই কর্তৃপক্ষ':
        'Catalog is advisory; the server remains authoritative')}</small>
    </header>
    <p className="g15-warning">
      {bn?'খসড়ার অর্থ বিল, পেমেন্ট, স্টক কাটানো বা ডেলিভারি নয়।':
        'Drafts are not invoices, payments, stock deductions or deliveries.'}
    </p>
    <div className="g15-offline-list">
      {drafts.length===0&&<p>{bn?'এই অ্যাকাউন্টে কোনো সংরক্ষিত খসড়া নেই।':
        'No stored drafts for this account.'}</p>}
      {drafts.map(draft=><article key={draft.operationId}>
        <div>
          <strong>{g15StatusText(draft.state,language)}</strong>
          <small>{draft.lines.length} {bn?'পণ্য':'items'} · v{draft.revision}</small>
          <ul>{draft.lines.map(line=><li key={line.rowId}>
            {names.get(line.productId)??(bn?'অজানা পণ্য':'Unknown product')}
            {' · '}{line.quantity} {line.unitCode}
            {line.sellingUnitId&&<> · MUS {line.sellingUnitId} (v{line.sellingUnitRevision})</>}
          </li>)}</ul>
          <small>{bn?'লোকাল অপারেশন':'Local operation'}: {draft.operationId}</small>
        </div>
        <div className="g15-actions">
          {['UNSYNCED','REVIEW_REQUIRED','FAILED'].includes(draft.state)&&
            <button type="button" disabled={!online||loading} onClick={()=>void call(async()=>{
              setReview(await coordinator.prepareReview(draft.operationId));
              setConfirmed(false);setAcceptedPrice(false);
            })}>{bn?'পর্যালোচনা':'Review'}</button>}
          {draft.state==='SYNC_OUTCOME_UNKNOWN'&&
            <button type="button" disabled={!online||loading} onClick={()=>void call(async()=>{
              await coordinator.resolveUnknown(draft.operationId);
              setReview(null);
            })}>{bn?'একই অপারেশন যাচাই':'Reconcile original ID'}</button>}
          {draft.state==='SYNC_OUTCOME_UNKNOWN'&&
            <button type="button" disabled={!online||loading} onClick={()=>{
              const approved=window.confirm(bn
                ?'একই UUID ও অভিন্ন যাচাইকৃত কার্টে শুধু G12 Hold পুনরুদ্ধারের চেষ্টা করবেন? এতে কোনো বিল বা পেমেন্ট হবে না।'
                :'Recover the original G12 Hold with the SAME UUID and exact verified editor? No invoice or payment will be created.');
              if(approved)void call(async()=>{
                await coordinator.recoverUnknownSameId(draft.operationId,true);
                setReview(null);
              });
            }}>{bn?'একই ID-তে নিরাপদ পুনরুদ্ধার':'Recover same ID — Hold only'}</button>}
          {draft.state!=='SYNC_OUTCOME_UNKNOWN'&&
            <button type="button" disabled={loading} onClick={()=>void call(async()=>{
              await coordinator.discard(draft.operationId);
              setReview(null);
            })}>{draft.state==='CONFIRMED_SERVER_DRAFT'
              ?(bn?'শুধু লোকাল কপি সরান':'Clear local copy — server Hold remains')
              :draft.state==='TERMINALLY_RETIRED'
                ?(bn?'বাতিল হওয়া Hold-এর লোকাল কপি সরান':'Clear discarded Hold local copy')
                :(bn?'খসড়া মুছুন':'Discard local draft')}</button>}
        </div>
      </article>)}
    </div>
    {review&&<aside className="g15-review">
      <h4>{bn?'সার্ভারে Hold সেভের আগে যাচাই':'Review before saving server Hold'}</h4>
      <p>{bn?'এই কাজেও বিল/পেমেন্ট তৈরি হবে না। Customer ও Discount অনলাইনে আবার পূরণ করুন।':
        'This is not checkout. Re-enter customer and discounts online.'}</p>
      <p><strong>{bn?'সার্ভার থেকে সদ্য পাওয়া পণ্যের মূল্য':'Fresh server product prices'}</strong></p>
      <ul>{review.editor.rows.map(row=><li key={row.id}>
        {row.description} · {row.quantity} × ৳{row.price}
        {bn?' (একক বর্তমান মূল্য)':' (current unit price)'}
      </li>)}</ul>
      <ul>{review.issues.map((issue,i)=><li key={issue+'-'+i}>{issue.replaceAll('_',' ')}</li>)}</ul>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
        {bn?'আমি এই খসড়া যাচাই করেছি; শুধু Hold হিসেবে সেভ করব':
          'I reviewed this cart; save as server Hold only'}</label>
      {review.issues.some(issue=>issue==='PRICE_CHANGED'||issue==='PRICE_RECHECK_REQUIRED')&&<label>
        <input type="checkbox" checked={acceptedPrice} onChange={e=>setAcceptedPrice(e.target.checked)}/>
        {bn?'সার্ভার থেকে সদ্য পাওয়া মূল্য দেখেছি এবং এই Hold-এর জন্য গ্রহণ করছি; লোকালে আগের মূল্য সংরক্ষিত নেই।':
          'I reviewed and accept the fresh server price for this Hold; prior prices are not stored offline.'}</label>}
      <button type="button" disabled={!online||loading||!confirmed||review.blocking||
        (review.issues.some(issue=>issue==='PRICE_CHANGED'||issue==='PRICE_RECHECK_REQUIRED')&&!acceptedPrice)}
        onClick={()=>void call(async()=>{
          await coordinator.confirmServerDraft(review.operationId,review.reviewToken,{
            operatorConfirmed:true,priceChangeAcknowledged:acceptedPrice});
          setReview(null);setConfirmed(false);
        })}>{bn?'শুধু Hold হিসেবে সার্ভারে সেভ':'Save server Hold — no sale'}</button>
      <button type="button" disabled={loading} onClick={()=>setReview(null)}>
        {bn?'বাতিল':'Cancel'}</button>
    </aside>}
    {problem&&<p role="alert" className="g15-problem">{problem}</p>}
  </section>;
}
