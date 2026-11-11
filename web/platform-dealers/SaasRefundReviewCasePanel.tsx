import React,{useEffect,useRef,useState} from 'react';
import {minorToTaka} from './dealer-contract-draft.js';
import {
 loadRefundCaseSources,openRefundReviewCase,
 type RefundCaseCommand,type RefundCasePage
} from './saas-refund-review-case-api.js';

export function SaasRefundReviewCasePanel({enabled,sessionScope}:{
 enabled:boolean;sessionScope:string
}){
 const [page,setPage]=useState<RefundCasePage|null>(null);
 const [ready,setReady]=useState(false);
 const [loading,setLoading]=useState(false);
 const [busy,setBusy]=useState(false);
 const [selected,setSelected]=useState('');
 const [reason,setReason]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 const [error,setError]=useState('');
 const [success,setSuccess]=useState('');
 const [revision,setRevision]=useState(0);
 const pending=useRef<RefundCaseCommand|null>(null);
 const isPending=pending.current!==null;
 useEffect(()=>{
   let active=true;
   pending.current=null;setRevision(n=>n+1);
   setPage(null);setReady(false);setLoading(false);setBusy(false);
   setSelected('');setReason('');setConfirmed(false);setError('');setSuccess('');
   if(!enabled)return ()=>{active=false;};
   void loadRefundCaseSources().then(result=>{
     if(active){setPage(result);setReady(true);}
   }).catch(e=>{if(active)setError(e instanceof Error?e.message:'Review source unavailable.');});
   return ()=>{active=false;};
 },[enabled,sessionScope]);
 useEffect(()=>{
   if(!isPending)return;
   const handler=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
   window.addEventListener('beforeunload',handler);
   return ()=>window.removeEventListener('beforeunload',handler);
 },[isPending,revision]);
 async function reload(){
   const next=await loadRefundCaseSources();
   setPage(next);setSelected('');setReason('');setConfirmed(false);
 }
 async function loadMore(){
   if(loading||busy||isPending||!page?.hasNext||!page.nextCursor)return;
   setLoading(true);setError('');
   try{
     const next=await loadRefundCaseSources(page.nextCursor);
     setPage(previous=>previous?{...next,items:[
       ...previous.items,...next.items.filter(item=>
         !previous.items.some(old=>old.refund_id===item.refund_id))
     ]}:next);
   }catch(e){setError(e instanceof Error?e.message:'More refund cases unavailable.');}
   finally{setLoading(false);}
 }
 async function send(body:RefundCaseCommand){
   setBusy(true);setError('');setSuccess('');
   try{
     await openRefundReviewCase(body);
     pending.current=null;setRevision(v=>v+1);
     setSuccess('Refund review case খোলা হয়েছে। Policy decision, subscription suspension, commission বা payout হয়নি।');
     await reload();
   }catch(e){
     setError(e instanceof Error?e.message:'Result uncertain; original requestKey পুনরায় দিন।');
   }finally{setBusy(false);}
 }
 function submit(e:React.FormEvent){
   e.preventDefault();
   if(!enabled||!ready||busy||loading||isPending||!confirmed||
      reason.trim().length<8)return;
   const source=page?.items.find(item=>item.refund_id===selected);
   if(!source||source.case_id!==null){
     setError('সংশ্লিষ্ট posted refund পাওয়া যায়নি অথবা case আগে থেকেই আছে।');return;
   }
   const command={refundId:selected,reason:reason.trim(),
     requestKey:crypto.randomUUID().replaceAll('-','')};
   pending.current=command;setRevision(v=>v+1);
   void send(command);
 }
 return <section className="od-private od-manual-evidence"
   aria-label="Independent SaaS refund review case intake">
   <h4>CP74 — Independent Finance Refund Case Intake</h4>
   <p className="od-unavailable">
     এটি শুধু posted refund থেকে একটি immutable case খোলে।
     Owner-reviewed statement এখনও payment-provider API verification নয়।
     Case status সবসময় AWAITING_POLICY; final decision, subscription বন্ধ,
     ৫০% Dealer commission বা payout এখানে সম্ভব নয়।
   </p>
   {!enabled&&<p role="status">Refund case intake feature gate বন্ধ।</p>}
   {error&&<p role="alert" className="od-error">{error}</p>}
   {success&&<p role="status" className="od-success">{success}</p>}
   {isPending&&<div className="od-warning" role="status">
     আগের case-opening result অনিশ্চিত। নতুন case বন্ধ; একই key দিয়ে Retry করুন।
     <button type="button" className="od-secondary" disabled={busy||!ready}
       onClick={()=>pending.current&&void send(pending.current)}>
       একই Refund Case Retry
     </button>
   </div>}
   {ready&&<div className="od-manual-forms">
     <div className="od-contract">
       <h4>Posted refund sources</h4>
       {page?.items.map(item=><article className="od-contract" key={item.refund_id}>
         <strong>Refund: {item.refund_id}</strong>
         <small>Receipt: {item.receipt_id} · Shop: {item.shop_id}</small>
         <span>Refund ৳{minorToTaka(item.refund_minor)}</span>
         {item.case_id?<small>AWAITING_POLICY · Case: {item.case_id}</small>:
           <button type="button" className="od-secondary"
             disabled={busy||loading||isPending}
             onClick={()=>{setSelected(item.refund_id);setReason('');setConfirmed(false);}}>
             স্বাধীন Finance Case খুলুন
           </button>}
       </article>)}
       {!page?.items.length&&<p>কোনো activated subscription-এর posted refund নেই।</p>}
       {page?.hasNext&&<button type="button" className="od-secondary"
         disabled={loading||busy||isPending} onClick={()=>void loadMore()}>
         {loading?'লোড হচ্ছে…':'আরও Refund দেখুন'}
       </button>}
     </div>
     <form className="od-action-form od-contract" onSubmit={submit}>
       <h4>Independent case intake</h4>
       <label>Selected posted Refund UUID
         <input required readOnly value={selected}
           placeholder="বাম থেকে posted refund নির্বাচন করুন"/>
       </label>
       <label>Finance reviewer-এর audit কারণ
         <textarea required minLength={8} maxLength={500}
           value={reason} disabled={busy||isPending}
           onChange={e=>setReason(e.target.value)}/>
       </label>
       <label className="od-confirm"><input type="checkbox" checked={confirmed}
         disabled={busy||isPending} onChange={e=>setConfirmed(e.target.checked)}/>
         আমি সংশ্লিষ্ট refund poster, evidence issuer, original receipt poster,
         price issuer বা subscription activator নই। এখানে কোনো refund decision হবে না।
       </label>
       <button type="submit" className="od-primary"
         disabled={!selected||!confirmed||busy||loading||isPending}>
         AWAITING_POLICY Case Open
       </button>
     </form>
   </div>}
 </section>;
}
