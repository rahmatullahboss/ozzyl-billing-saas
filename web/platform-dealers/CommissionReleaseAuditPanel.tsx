import React,{useEffect,useRef,useState}from'react';
import{z}from'zod';
import{useLanguage}from'../i18n.js';

const BLOCKERS=[
 'PROVIDER_AUTHENTICATED_SETTLEMENT_MISSING',
 'APPROVED_SNAPSHOT_ROUNDING_AND_POLICY_MISSING',
 'ACTIVATED_SUBSCRIPTION_MISSING',
 'SIGNED_ATTRIBUTION_MISSING',
 'SETTLEMENT_ATTRIBUTION_RECHECK_FAILED',
 'REFUND_REVIEW_AND_REVERSAL_REQUIRED',
 'NO_NET_RECEIVED_AFTER_REFUNDS'
]as const;
const blocker=z.enum(BLOCKERS);
const uuid=z.uuid();
const money=z.string().regex(/^(0|[1-9]\d{0,14})$/);
const item=z.strictObject({
 receiptId:uuid,shopId:uuid,dealerId:uuid.nullable(),
 grossMinor:money,refundedMinor:money,netMinor:money,
 settledAt:z.iso.datetime({offset:true}),
 provisionalCommissionFloorMinor:money.nullable(),
 commissionRateBps:z.number().int().min(0).max(10000).nullable(),
 fractionalPaisaBps:z.number().int().min(0).max(9999),
 blockers:z.array(blocker).min(2).max(BLOCKERS.length),
 disposition:z.literal('BLOCKED_NOT_EARNED'),
 providerAuthenticated:z.literal(false),
 earningPosted:z.literal(false),payoutAuthorized:z.literal(false)
});
const counts=z.record(blocker,z.number().int().min(0).max(20));
const pageSchema=z.strictObject({
 items:z.array(item).max(20),hasNext:z.boolean(),nextCursor:uuid.nullable(),
 blockingCounts:counts,sourceStatus:z.literal('OWNER_REVIEWED_STATEMENT_ONLY'),
 certifiedProviderSettlement:z.literal(false),eligibleForPosting:z.literal(0),
 earningPosted:z.literal(false),payoutAuthorized:z.literal(false)
}).superRefine((p,ctx)=>{
 if(p.hasNext!==Boolean(p.nextCursor))ctx.addIssue({code:'custom',message:'INVALID_CURSOR'});
 if(p.items.some(i=>i.blockers[0]!==BLOCKERS[0]||i.blockers[1]!==BLOCKERS[1]))
  ctx.addIssue({code:'custom',message:'MISSING_MANDATORY_BLOCKERS'});
 for(const reason of BLOCKERS){
  if(p.blockingCounts[reason]!==p.items.filter(i=>i.blockers.includes(reason)).length)
   ctx.addIssue({code:'custom',message:'INCONSISTENT_BLOCKER_COUNTS'});
 }
});
type AuditPage=z.infer<typeof pageSchema>;
const descriptions:Record<(typeof BLOCKERS)[number],[string,string]>={
 PROVIDER_AUTHENTICATED_SETTLEMENT_MISSING:['Provider-এর সত্যায়িত settlement নেই','Provider-authenticated settlement missing'],
 APPROVED_SNAPSHOT_ROUNDING_AND_POLICY_MISSING:['স্বাক্ষরিত কমিশন/rounding policy snapshot নেই','Signed policy and rounding snapshot missing'],
 ACTIVATED_SUBSCRIPTION_MISSING:['Subscription activation evidence নেই','Subscription activation evidence missing'],
 SIGNED_ATTRIBUTION_MISSING:['স্বাক্ষরিত Dealer attribution অনুপস্থিত','Signed Dealer attribution missing'],
 SETTLEMENT_ATTRIBUTION_RECHECK_FAILED:['Settlement সময়ে attribution মেলেনি','Attribution did not match settlement time'],
 REFUND_REVIEW_AND_REVERSAL_REQUIRED:['Refund reversal/approval review বাকি','Refund review and reversal required'],
 NO_NET_RECEIVED_AFTER_REFUNDS:['Refund শেষে net receipt শূন্য','No net receipt after refunds']
};
const taka=(minor:string)=>'৳'+(BigInt(minor)/100n).toString()+'.'+
 (BigInt(minor)%100n).toString().padStart(2,'0');
async function getPage(cursor?:string):Promise<AuditPage>{
 const search=new URLSearchParams({limit:'20'});if(cursor)search.set('cursor',cursor);
 const r=await fetch('/api/platform/dealer-commission-release-audit?'+search,{
  credentials:'same-origin',cache:'no-store',redirect:'error',
  headers:{Accept:'application/json','x-ozzyl-client':'1'}});
 if(!r.ok)throw Error('COMMISSION_AUDIT_NOT_AVAILABLE');
 return pageSchema.parse(await r.json());
}
/** Finance-only internal-source blockers, not an earnings/Paid dashboard. */
export function CommissionReleaseAuditPanel({enabled,sessionScope}:{
 enabled:boolean;sessionScope:string
}){
 const {language}=useLanguage(),bn=language==='bn';
 const [page,setPage]=useState<AuditPage|null>(null);
 const [loading,setLoading]=useState(false),[error,setError]=useState('');
 const live=useRef(true),seq=useRef(0);
 useEffect(()=>{live.current=true;return()=>{live.current=false;seq.current++;};},[]);
 async function load(cursor?:string){
  const current=++seq.current;
  setLoading(true);setError('');
  try{
   const received=await getPage(cursor);
   if(!live.current||current!==seq.current)return;
   setPage(prior=>cursor&&prior?{
    ...received,items:[...prior.items,...received.items.filter(x=>
      !prior.items.some(p=>p.receiptId===x.receiptId))]
   }:received);
  }catch{
   if(live.current&&current===seq.current){setPage(null);
    setError(bn?'Read-only Finance audit যাচাই করা যায়নি; permission বা feature OFF থাকতে পারে।':
      'Finance audit unavailable or not permitted. No payable data can be confirmed.');}
  }finally{if(live.current&&current===seq.current)setLoading(false);}
 }
 useEffect(()=>{setPage(null);setError('');if(enabled)void load();},[enabled,sessionScope]);
 return <section className="od-private od-manual-evidence"
   aria-label={bn?'কমিশন রিলিজ বাধা পরীক্ষা':'Commission release blockers'}>
  <h4>{bn?'কমিশন পোস্ট করার আগে বাধা যাচাই':'Commission posting blockers'}</h4>
  <p className="od-unavailable">{bn?
   'শুধু Owner-reviewed internal receipt ও পুরোনো contract preview। এটি যাচাইকৃত PSP receipt, অর্জিত কমিশন বা Payout নয়।':
   'Read-only owner-reviewed internal receipts. Not provider-verified money, earned commission, or payout.'}</p>
  {!enabled&&<p role="status">{bn?'Admin permission যাচাই হয়নি।':'Admin authorization unavailable.'}</p>}
  {error&&<p role="alert" className="od-error">{error}</p>}
  {loading&&<p role="status">{bn?'Source যাচাই হচ্ছে…':'Checking sources…'}</p>}
  {page&&<div className="od-manual-forms">
   <div className="od-contract">
    <p><strong>{bn?'অর্জিত/পোস্টযোগ্য কমিশন':'Earned / postable commission'}: 0</strong></p>
    <p>{bn?'Provider verified':'Provider verified'}: {bn?'না':'No'} ·
       {bn?' Payout অনুমোদিত':' Payout authorized'}: {bn?'না':'No'}</p>
    <button type="button" className="od-secondary" disabled={loading}
      onClick={()=>void load()}>{bn?'রিফ্রেশ':'Refresh'}</button>
   </div>
   <div className="od-contract">
    {page.items.map(receipt=><article className="od-contract" key={receipt.receiptId}>
     <strong>{bn?'Receipt':'Receipt'} {receipt.receiptId}</strong>
     <small>{bn?'দোকান':'Shop'}: {receipt.shopId} · {bn?'ডিলার':'Dealer'}: {receipt.dealerId??'—'}</small>
     <p>{bn?'মোট':'Gross'}: {taka(receipt.grossMinor)} ·
       {bn?' ফেরত':' Refunded'}: {taka(receipt.refundedMinor)} ·
       {bn?' নিট':' Net'}: {taka(receipt.netMinor)}</p>
     <p>{bn?'অস্থায়ী কমিশন প্রিভিউ (পাওনা নয়)':'Provisional commission preview (not payable)'}:
       {receipt.provisionalCommissionFloorMinor===null?'—':taka(receipt.provisionalCommissionFloorMinor)}</p>
     <ul>{receipt.blockers.map(b=><li key={b}>{descriptions[b][bn?0:1]}</li>)}</ul>
    </article>)}
    {!page.items.length&&<p>{bn?'এখনো কোনো internal receipt নেই।':'No internal receipt evidence yet.'}</p>}
    {page.nextCursor&&<button type="button" disabled={loading} className="od-secondary"
     onClick={()=>void load(page.nextCursor??undefined)}>{bn?'আরও দেখুন':'Load more'}</button>}
   </div>
  </div>}
 </section>;
}
