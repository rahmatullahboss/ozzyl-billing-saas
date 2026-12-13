import React,{useEffect,useState} from 'react';
import './pharmacy-batch-custody.css';

type Batch={
 id:string;product_id:string;batch_number:string;expires_on:string;
 saleable_pieces:string;quarantined_pieces:string;recalled:boolean;
 custody_status:string;near_expiry:boolean;purchase_receipt_line_id:string|null;
 location_name?:string|null;location_proven?:boolean;location_hold_required?:boolean;
};
type Product={id:string;name:string;legal_class:string;enabled:boolean;provenanced_saleable_base:string;low_stock:boolean};
type BatchReport={products:Product[];batches:Batch[];truncated:boolean;nearExpiryDays:number;scope:'SHOP_ONLY'|'ORIGINAL_LOCATION_PROVENANCE'};
type Filter='ALL'|'ATTENTION'|'NEAR_EXPIRY';
const issue=(b:Batch)=>b.recalled||['EXPIRED','RECALLED','NO_ORIGINAL_GRN','QUARANTINED'].includes(b.custody_status);
function valid(value:unknown):value is BatchReport{
 if(!value||typeof value!=='object')return false;
 const v=value as Partial<BatchReport>;
 return Array.isArray(v.products)&&v.products.length<=100&&Array.isArray(v.batches)&&v.batches.length<=250&&
  typeof v.truncated==='boolean'&&typeof v.nearExpiryDays==='number'&&
  (v.scope==='SHOP_ONLY'||v.scope==='ORIGINAL_LOCATION_PROVENANCE')&&
  v.batches.every(x=>x&&typeof x.id==='string'&&typeof x.product_id==='string'&&
    typeof x.batch_number==='string'&&typeof x.expires_on==='string'&&
    typeof x.saleable_pieces==='string'&&typeof x.quarantined_pieces==='string'&&
    typeof x.custody_status==='string'&&typeof x.near_expiry==='boolean'&&typeof x.recalled==='boolean')&&
  v.products.every(x=>x&&typeof x.id==='string'&&typeof x.name==='string');
}
export function PharmacyBatchCustodyPanel({shopId}:{shopId:string}){
 const [expanded,setExpanded]=useState(false),[report,setReport]=useState<BatchReport|null>(null),[loading,setLoading]=useState(false);
 const [error,setError]=useState(''),[refresh,setRefresh]=useState(0),[filter,setFilter]=useState<Filter>('ATTENTION');
 useEffect(()=>{
  if(!expanded)return;
  const ctrl=new AbortController();
  setReport(null);setError('');setLoading(true);
  void fetch('/api/shops/'+encodeURIComponent(shopId)+'/pharmacy/batches',{
    credentials:'same-origin',cache:'no-store',redirect:'error',signal:ctrl.signal,
    headers:{Accept:'application/json','x-ozzyl-client':'1'}
  }).then(async response=>{
    if(response.status===404)throw Error('PHARMACY_NOT_ACTIVATED');
    if(response.status===401||response.status===403)throw Error('OWNER_ACCESS_REQUIRED');
    if(!response.ok)throw Error('BATCH_UNAVAILABLE');
    const data:unknown=await response.json();
    if(!valid(data))throw Error('UNTRUSTED_BATCH_RESPONSE');
    if(!ctrl.signal.aborted)setReport(data);
  }).catch(e=>{if(!ctrl.signal.aborted)setError((e as Error).message??'BATCH_UNAVAILABLE')})
   .finally(()=>{if(!ctrl.signal.aborted)setLoading(false)});
  return()=>ctrl.abort();
 },[shopId,expanded,refresh]);
 const productNames=new Map(report?.products.map(p=>[p.id,p.name])??[]);
 const shown=report?.batches.filter(b=>filter==='ALL'||(filter==='ATTENTION'?issue(b):b.near_expiry))??[];
 return <section className="panel pharmacy-batch-custody" aria-label="Pharmacy batch and expiry review">
  <div className="pharmacy-batch-header">
   <div><h2>Pharmacy Batch ও Expiry</h2><p>Owner-only read-only custody: GRN, expiry, recall ও quarantine অবস্থা।</p></div>
   <button type="button" className="secondary" aria-expanded={expanded} onClick={()=>setExpanded(x=>!x)}>{expanded?'বন্ধ করুন':'ব্যাচ দেখুন'}</button>
  </div>
  {expanded&&<>
   <p className="pharmacy-batch-warning" role="status">এই তালিকা বিক্রয়/dispensing approval নয়। পুরোনো MRP, অসম্পূর্ণ GRN বা অনিশ্চিত নিবন্ধন দিয়ে বিক্রি নয়।</p>
   {loading&&<p role="status">ব্যাচ যাচাই হচ্ছে…</p>}
   {error&&<p role="alert">{error==='PHARMACY_NOT_ACTIVATED'
     ?'Pharmacy custody মডিউল এই Production-এ সক্রিয় নয়। Medicine Master আলাদাভাবে reference-only পাওয়া যাবে।':
      error==='OWNER_ACCESS_REQUIRED'?'শুধু অনুমোদিত দোকানমালিক ব্যাচ দেখতে পারবেন।':
      'ব্যাচের নির্ভরযোগ্য তথ্য পাওয়া যায়নি। কোনো স্টক বা মেয়াদ অনুমান করবেন না।'}</p>}
   {report&&<>
    <div className="pharmacy-batch-counts">
     <strong>{report.batches.length}টি ব্যাচ</strong>
     <span>{report.batches.filter(issue).length}টি যাচাই প্রয়োজন</span>
     <span>{report.batches.filter(b=>b.near_expiry).length}টি {report.nearExpiryDays} দিনের মধ্যে Expiry</span>
     <span>{report.scope==='ORIGINAL_LOCATION_PROVENANCE'?'Location-provenanced':'Shop-level only'}</span>
    </div>
    <div className="pharmacy-batch-filters" role="group" aria-label="Batch filter">
     {([['ATTENTION','যাচাই প্রয়োজন'],['NEAR_EXPIRY','মেয়াদ আসন্ন'],['ALL','সব ব্যাচ']] as const).map(([id,label])=>
      <button key={id} type="button" className={filter===id?'primary':'secondary'} aria-pressed={filter===id}
       onClick={()=>setFilter(id)}>{label}</button>)}
     <button type="button" className="secondary" disabled={loading} onClick={()=>setRefresh(x=>x+1)}>Refresh</button>
    </div>
    <div className="pharmacy-batch-list">
     {shown.map(b=><article key={b.id} className="pharmacy-batch-row">
      <div><strong>{productNames.get(b.product_id)??'Unlisted catalog product'}</strong><span>Lot: {b.batch_number}</span></div>
      <div><span>Expiry: {b.expires_on}</span><strong>{b.custody_status}</strong></div>
      <div><span>Saleable base: {b.saleable_pieces}</span><span>Quarantined: {b.quarantined_pieces}</span></div>
      <small>{b.purchase_receipt_line_id?'Original GRN linked':'Original GRN unverified'}
       {b.location_name?' · '+b.location_name:''}
       {b.location_proven===false?' · Location unverified':''}</small>
     </article>)}
     {!shown.length&&<p>নির্বাচিত শ্রেণিতে কোনো ব্যাচ নেই। এটি সব পণ্য বিক্রয়যোগ্য হওয়ার প্রমাণ নয়।</p>}
    </div>
    {report.truncated&&<p role="status">তালিকা সীমিত (সর্বোচ্চ ২৫০ ব্যাচ)। সম্পূর্ণ stock audit নয়।</p>}
   </>}
  </>}
 </section>;
}
