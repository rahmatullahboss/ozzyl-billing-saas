import React,{useEffect,useRef,useState} from 'react';
type Review={status:'TRADE_NAME_MATCH_REVIEW_REQUIRED'|'TRADE_NAME_MISMATCH';display:string;darCandidate:string;version:string;tradeNameMatch:boolean;productIdentityVerified:false;currentRegistrationVerified:false;registrationWriteAllowed:false;pricePublicationAllowed:false;dispensingAllowed:false};
const validCode=/^[0-9]{3}-[0-9]{4}-[0-9]{3}--[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function DgdaReferenceReview({shopId,medicineId,bn}:{shopId:string;medicineId:string;bn:boolean}){
 const [code,setCode]=useState(''),[result,setResult]=useState<Review|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 const reset=()=>{pending.current?.abort();pending.current=null;setBusy(false);setError('');setResult(null)};
 async function review(){
  reset();
  if(!validCode.test(code.trim()))return;
  const controller=new AbortController();pending.current=controller;setBusy(true);
  try{
   const response=await fetch('/api/shops/'+shopId+'/pharmacy/medicines/dgda-review',{
    method:'POST',credentials:'same-origin',signal:controller.signal,headers:{'Content-Type':'application/json','x-ozzyl-client':'1'},
    body:JSON.stringify({medicineId,code:code.trim()})
   });
   const data=await response.json() as Review;
   if(!response.ok||!['TRADE_NAME_MATCH_REVIEW_REQUIRED','TRADE_NAME_MISMATCH'].includes(data.status)||
    data.productIdentityVerified!==false||data.currentRegistrationVerified!==false||data.registrationWriteAllowed!==false||
    data.pricePublicationAllowed!==false||data.dispensingAllowed!==false)throw Error('unavailable');
   if(!controller.signal.aborted)setResult(data);
  }catch{if(!controller.signal.aborted)setError(bn?'সরকারি যাচাই এখন সম্ভব হয়নি। এটি অনিবন্ধিত হওয়ার প্রমাণ নয়।':'Official review unavailable. This does not establish non-registration.')}
  finally{if(!controller.signal.aborted)setBusy(false)}
 }
 return <details className="ozzyl-dgda-review" onToggle={e=>{if(!e.currentTarget.open)reset()}}>
  <summary>{bn?'DGDA কোড যাচাই':'Review DGDA code'}</summary>
  <div className="ozzyl-dgda-review-body">
   <a href="https://adr.dgdagov.info/medicines" target="_blank" rel="noopener noreferrer">{bn?'সরকারি ওষুধ অনুসন্ধান':'Official medicine search'}</a>
   <small>{bn?'সরকারি উৎস থেকে সম্পূর্ণ FHIR code কপি করুন। শুধু DAR নম্বর বা নাম দিয়ে অনুমান নয়।':'Copy the exact FHIR code from the official source. Do not guess from a DAR number or name.'}</small>
   <label>{bn?'সম্পূর্ণ DGDA code':'Exact DGDA code'}<input value={code} maxLength={160} placeholder="000-0000-000--trade-name" autoComplete="off" onChange={e=>{reset();setCode(e.target.value)}}/></label>
   <button type="button" className="secondary" disabled={busy||!validCode.test(code.trim())} onClick={()=>void review()}>{busy?(bn?'যাচাই হচ্ছে...':'Checking...'):(bn?'সরকারি কোড মিলিয়ে দেখুন':'Check official code')}</button>
   {error&&<small role="alert">{error}</small>}
   {result&&<div className="ozzyl-dgda-review-result" role="status">
    <strong>{result.tradeNameMatch?(bn?'নাম মিলেছে — পূর্ণ যাচাই বাকি':'Trade name matches — review required'):(bn?'নাম মেলেনি':'Trade name mismatch')}</strong>
    <small>{bn?'সরকারি নাম':'Official display'}: {result.display} · {bn?'সংস্করণ':'Version'}: {result.version}</small>
    <small>{bn?'সম্ভাব্য DAR (সংরক্ষিত নয়)':'Candidate DAR (not saved)'}: {result.darCandidate}</small>
    <small>{bn?'প্রস্তুতকারক, মাত্রা, ধরন ও বর্তমান নিবন্ধন আলাদাভাবে যাচাই করুন। এটি বিক্রি বা নিবন্ধনের অনুমোদন নয়।':'Independently verify manufacturer, strength, form and current registration. This does not authorize sale or certify registration.'}</small>
   </div>}
  </div>
 </details>
}
