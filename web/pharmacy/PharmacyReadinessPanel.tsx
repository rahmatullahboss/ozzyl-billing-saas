import React,{useEffect,useState} from 'react';
import type {PharmacyCheckId,PharmacyReadinessCheck} from '../../src/pharmacy/activation-readiness.js';
type Report={
 shopId:string;mode:'READ_ONLY_ACTIVATION_DIAGNOSTICS';activationAuthorized:false;saleAllowed:false;noWrites:true;
 checks:PharmacyReadinessCheck[];
 counts:{referenceRows:number;reviewedOtcProducts:number;independentlyApprovedOperators:number;provenancedSellableLots:number};
};
const labels:Record<PharmacyCheckId,{bn:string;en:string}>={
 DEPLOYMENT_FLAG:{bn:'Pharmacy সার্ভার সক্রিয়করণ',en:'Pharmacy server activation'},
 GLOBAL_APPROVAL:{bn:'স্বতন্ত্র Pharmacy অনুমোদন',en:'Independent pharmacy approval'},
 APPROVED_HMS_SOURCE:{bn:'HMS উৎসের লাইসেন্স ও অনুমোদন',en:'HMS source licence and authorization'},
 REFERENCE_CATALOG:{bn:'HMS ওষুধ রেফারেন্স ডেটা',en:'HMS medicine reference data'},
 VERIFIED_OTC_PRODUCTS:{bn:'পরীক্ষিত OTC পণ্য',en:'Independently verified OTC products'},
 INDEPENDENT_OPERATOR:{bn:'স্বতন্ত্রভাবে অনুমোদিত অপারেটর',en:'Independently approved operators'},
 G16_AUTHORITY:{bn:'শাখাভিত্তিক স্টক কর্তৃত্ব',en:'Location inventory authority'},
 LOCATION_STOCK:{bn:'প্রমাণিত GRN ও MRP-সহ ব্যাচ',en:'Provenanced GRN and printed-MRP batches'}
};
function valid(data:unknown,shopId:string):data is Report{
 if(!data||typeof data!=='object')return false;
 const r=data as Partial<Report>;
 if(r.shopId!==shopId||r.mode!=='READ_ONLY_ACTIVATION_DIAGNOSTICS'||
    r.activationAuthorized!==false||r.saleAllowed!==false||r.noWrites!==true||
    !Array.isArray(r.checks)||r.checks.length!==8||
    !r.checks.every(c=>c&&Object.hasOwn(labels,c.id)&&
      ['PASS','BLOCKED','EXTERNAL_REVIEW_REQUIRED'].includes(c.state)))return false;
 const counts=r.counts;
 return !!counts&&Object.values(counts).length===4&&
  Object.values(counts).every(v=>Number.isSafeInteger(v)&&v>=0);
}
export function PharmacyReadinessPanel({shopId,language='bn'}:
  Readonly<{shopId:string;language?:'bn'|'en'}>){
 const [report,setReport]=useState<Report|null>(null),[error,setError]=useState('');
 const [loading,setLoading]=useState(true),[retry,setRetry]=useState(0);
 const bn=language==='bn';
 useEffect(()=>{
  let active=true;const controller=new AbortController();
  setReport(null);setError('');setLoading(true);
  void fetch('/api/shops/'+encodeURIComponent(shopId)+'/pharmacy/activation-readiness',{
   credentials:'same-origin',headers:{'x-ozzyl-client':'1'},signal:controller.signal
  }).then(async response=>{
   if(!response.ok){
    if(response.status===401||response.status===403)throw Error('OWNER_ACCESS_REQUIRED');
    throw Error('PHARMACY_READINESS_UNAVAILABLE');
   }
   const data:unknown=await response.json();
   if(!valid(data,shopId))throw Error('PHARMACY_READINESS_INVALID_REPLY');
   if(active)setReport(data);
  }).catch(e=>{if(active)setError(String((e as Error).message??'PHARMACY_READINESS_UNAVAILABLE'));})
   .finally(()=>{if(active)setLoading(false);});
  return ()=>{active=false;controller.abort();};
 },[shopId,retry]);
 return <section className="panel" aria-label={bn?'Pharmacy প্রস্তুতির অবস্থা':'Pharmacy readiness'}>
   <h3>{bn?'Pharmacy চালুর প্রস্তুতি':'Pharmacy activation readiness'}</h3>
   <p role="status">{bn?'শুধু পর্যবেক্ষণ। এখান থেকে ওষুধ বিক্রি, দাম পরিবর্তন বা অনুমোদন দেওয়া যাবে না।':
    'Read-only. This page cannot enable dispensing, change prices, or approve operators.'}</p>
   {loading&&<p role="status">{bn?'যাচাই হচ্ছে…':'Checking readiness…'}</p>}
   {error&&<p role="alert">{error==='OWNER_ACCESS_REQUIRED'
    ?(bn?'শুধু অনুমোদিত দোকানমালিক এই তথ্য দেখতে পারবেন।':'Only the shop owner can view this report.')
    :(bn?'সার্ভারের প্রস্তুতির তথ্য পাওয়া যায়নি। বিক্রয় চালু হয়েছে ধরে নেবেন না।':'Readiness could not be verified. Do not assume pharmacy is enabled.')}</p>}
   {report&&<>
    <p role="status"><strong>{bn?'Pharmacy dispensing: বন্ধ / অননুমোদিত':'Pharmacy dispensing: OFF / not authorized'}</strong></p>
    <ul>{report.checks.map(check=><li key={check.id}>
     <strong>{bn?labels[check.id].bn:labels[check.id].en}</strong>
     {' — '}{check.state==='PASS'?(bn?'প্রযুক্তিগত তথ্য আছে':'Technical evidence present'):
       check.state==='BLOCKED'?(bn?'বাকি / বন্ধ':'Blocked / pending'):
       (bn?'বাহ্যিক অনুমোদন যাচাই বাকি':'External authorization not recorded')}
    </li>)}</ul>
    <p><small>{bn?'HMS রেফারেন্স: ':'HMS references: '}{report.counts.referenceRows}
     {' · '}{bn?'যাচাইকৃত OTC: ':'Verified OTC: '}{report.counts.reviewedOtcProducts}
     {' · '}{bn?'অপারেটর: ':'Operators: '}{report.counts.independentlyApprovedOperators}
     {' · '}{bn?'GRN ব্যাচ: ':'GRN lots: '}{report.counts.provenancedSellableLots}</small></p>
    <p><small>{bn?'এটি আইনগত লাইসেন্স বা বিক্রয়ের অনুমোদন নয়; প্রতিটি বিক্রয়ে server নতুন করে যাচাই করে।':
     'This report is not regulatory approval; each sale is revalidated independently.'}</small></p>
   </>}
   <button className="secondary" type="button" disabled={loading} onClick={()=>setRetry(v=>v+1)}>
    {bn?'আবার যাচাই করুন':'Refresh readiness'}
   </button>
 </section>;
}
