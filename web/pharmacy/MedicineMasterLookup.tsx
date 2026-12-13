import React,{useEffect,useState} from 'react';
import {Search,ShieldAlert} from 'lucide-react';
import {useLanguage} from '../i18n.js';
import './medicine-lookup.css';
import {ShopMedicineEvidenceForm,type RevisionSeed} from './ShopMedicineEvidenceForm.js';
import {ShopMedicineEvidenceHistory} from './ShopMedicineEvidenceHistory.js';
import {DgdaReferenceReview} from './DgdaReferenceReview.js';

type MedicineIdentity={
  id?:string;source:'HMS'|'DGDA'|'MEDEX'|'BDMEDDATA'|'SHOP_EVIDENCE';sourceKey:string;
  brandName:string;genericName:string|null;strength:string|null;
  dosageForm:string|null;manufacturer:string|null;packSize?:string|null;
  mrpMinor?:string|null;sourceVerified?:boolean;referenceUpdatedAt?:string;
  priceBasis?:'PACK'|'UNIT'|null;registrationNo?:string|null;evidenceReference?:string;
  evidenceKind?:RevisionSeed['evidenceKind'];revisionNo?:number;
};
type LookupResult={
  medicines:MedicineIdentity[];externalCandidates:MedicineIdentity[];
  fallbackStatus:string;saleAllowed:false;catalogHasData?:boolean;
  shopEvidence?:MedicineIdentity[];evidenceCaptureAvailable?:boolean;
};

/** Owner-facing reference preview within existing Product Catalog, never a second POS. */
export function MedicineMasterLookup({shopId}:{shopId:string}){
  const {language}=useLanguage();
  const bn=language==='bn';
  const [term,setTerm]=useState('');
  const [result,setResult]=useState<LookupResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [externalAttempt,setExternalAttempt]=useState(0);
  const [lookupRevision,setLookupRevision]=useState(0);
  const [notice,setNotice]=useState('');
  const [message,setMessage]=useState('');
  const query=term.trim();
  useEffect(()=>{
    setResult(null);setMessage('');
    if(query.length<2){setBusy(false);return;}
    setBusy(true);
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try{
        const response=await fetch('/api/shops/'+shopId+'/pharmacy/medicines?q='+encodeURIComponent(query)+(externalAttempt>0?'&external=1':''),{
          credentials:'same-origin',signal:controller.signal,
          headers:{'x-ozzyl-client':'1'}
        });
        const body=await response.json() as LookupResult&{message?:string;code?:string};
        if(!response.ok)throw Error(body.code==='HMS_MEDICINE_CATALOG_NOT_READY'
          ?(bn?'HMS Medicine Master-এর অনুমোদিত ডেটা এখনো import হয়নি।':
            'The approved HMS Medicine Master import is not available yet.')
          :(body.message||(bn?'Medicine Search সম্ভব হয়নি':'Medicine search failed')));
        if(!controller.signal.aborted){setResult(body);setMessage('');}
      }catch(e){
        if(!controller.signal.aborted){setResult(null);setMessage((e as Error).message);}
      }finally{if(!controller.signal.aborted)setBusy(false);}
    },250);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[shopId,query,bn,externalAttempt,lookupRevision]);
  const localMedicines=[...(result?.medicines??[]),...(result?.shopEvidence??[])];
  const medicines=[...localMedicines,...(result?.externalCandidates??[])];
  const price=(v:string|null|undefined)=>{
    if(typeof v!=='string'||!/^[1-9][0-9]{0,10}$/.test(v))return null;
    const n=BigInt(v);if(n>10000000000n)return null;
    return '৳'+(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');
  };
  const recordDate=(v:string|undefined)=>{
    if(!v)return null;const d=new Date(v);if(!Number.isFinite(d.getTime()))return null;
    return new Intl.DateTimeFormat(bn?'bn-BD':'en-GB',{timeZone:'Asia/Dhaka',dateStyle:'medium'}).format(d);
  };
  return <section className="panel ozzyl-medicine-preview" aria-label={bn?'ওষুধের রেফারেন্স':'Medicine reference lookup'}>
    <header>
      <h2>{bn?'ওষুধের রেফারেন্স ডাটাবেজ':'Medicine Master'}</h2>
      <p>{bn?'প্রথমে নিজস্ব ডাটাবেজে Brand/Generic দিয়ে খুঁজুন। না পেলে বাইরের উৎস যাচাই করুন।':
        'Search the local medicine reference first. Check external sources only if no local match is found.'}</p>
    </header>
    <label className="ozzyl-medicine-query">
      <Search size={18} aria-hidden="true"/>
      <input type="search" value={term} maxLength={80} onChange={e=>{const next=e.target.value;if(next.trim()!==query){setResult(null);setMessage('');setNotice('');setExternalAttempt(0);}setTerm(next);}}
        aria-label={bn?'ওষুধের নাম':'Medicine name'}
        placeholder={bn?'কমপক্ষে ২ অক্ষর লিখুন':'Enter at least 2 characters'}/>
    </label>
    <div className="ozzyl-medicine-advisory" role="note"><ShieldAlert size={19}/>
      <span>{bn?'এটি শুধুই ওষুধ শনাক্ত করার রেফারেন্স। এই স্ক্রিন থেকে বিক্রি, প্রেসক্রিপশন অনুমোদন বা স্টক পরিবর্তন করা যায় না।':
      'Reference-only lookup. This screen does not authorize dispensing, validate prescriptions or change stock.'}</span>
    </div>
    {notice&&<p role="status">{notice}</p>}
    {busy&&<p role="status">{bn?'খোঁজা হচ্ছে...':'Searching...'}</p>}
    {!busy&&message&&<p role="status" className="ozzyl-medicine-error">{message}</p>}
    {!busy&&query.length>=2&&result&&medicines.length===0&&<p role="status">
      {result.catalogHasData===false?(bn?'রেফারেন্স ডাটাবেজে এখনো কোনো ওষুধ import করা হয়নি।':'The reference catalog has not been populated yet.'):(bn?'নিজস্ব ডাটাবেজে এই নামে কোনো ওষুধ পাওয়া যায়নি।':'No medicine matched in the local catalog.')}
    </p>}
    {!busy&&medicines.length>0&&<div className="ozzyl-medicine-results" role="region" aria-label={bn?'ওষুধের ফলাফল':'Medicine matches'}>
      {medicines.map(m=><article key={m.source+'-'+m.sourceKey} className="ozzyl-medicine-result">
        <div className="ozzyl-medicine-main">
          <strong>{m.brandName} {m.strength??''} {m.dosageForm??''}</strong>
          <small>{m.genericName||'—'} · {m.manufacturer||'—'}</small>
          {m.id&&<div className="ozzyl-medicine-price-info">
            <span>{bn?'রেফারেন্স মূল্য':'Reference price'}: <strong>{price(m.mrpMinor)??(bn?'অজানা':'Unknown')}</strong></span>
            {m.priceBasis&&<small>{bn?'মূল্যের ভিত্তি':'Price basis'}: {m.priceBasis==='PACK'?(bn?'প্যাক':'Pack'):(bn?'ইউনিট':'Unit')}</small>}
            {m.packSize&&<small>{bn?'উৎসের প্যাক':'Source pack'}: {m.packSize}</small>}
            {recordDate(m.referenceUpdatedAt)&&<small>{bn?'রেকর্ড পরিবর্তন':'Record updated'}: {recordDate(m.referenceUpdatedAt)}</small>}
            <small>{bn?'ব্যাচের MRP বা বর্তমান বাজারমূল্যের নিশ্চয়তা নয়।':'Not a verified batch MRP or current market price.'}</small>
          </div>}
          {m.source==='BDMEDDATA'&&<><small>{bn?'BDMedData — নিবন্ধন, প্যাক ও বর্তমান MRP স্বাধীনভাবে যাচাই করুন।':'BDMedData — independently verify registration, pack and current MRP.'}</small>{m.id&&<DgdaReferenceReview key={shopId+'|'+m.id} shopId={shopId} medicineId={m.id} bn={bn}/>}</>}
          {m.source==='SHOP_EVIDENCE'&&<><small>{bn?'মালিকের দেওয়া প্রাথমিক প্রমাণ — স্বাধীনভাবে যাচাইকৃত নয়।':'Owner-attested primary evidence — not independently verified.'}</small>{m.registrationNo&&<small>DAR: {m.registrationNo}</small>}{m.evidenceReference&&<small>{bn?'প্রমাণ নম্বর':'Evidence reference'}: {m.evidenceReference}</small>}</>}
          {m.source==='SHOP_EVIDENCE'&&m.id&&typeof m.revisionNo==='number'&&m.genericName&&m.strength&&m.dosageForm&&m.manufacturer&&m.packSize&&m.evidenceKind&&m.evidenceReference&&<>
            <details><summary>{bn?'মূল্য ও প্রমাণ সংশোধন':'Revise price and evidence'}</summary>
              <ShopMedicineEvidenceForm key={m.id+'-'+m.revisionNo} shopId={shopId} query={query} bn={bn}
                revision={{id:m.id,revisionNo:m.revisionNo,brandName:m.brandName,genericName:m.genericName,strength:m.strength,dosageForm:m.dosageForm,manufacturer:m.manufacturer,packSize:m.packSize,registrationNo:m.registrationNo??null,mrpMinor:m.mrpMinor??null,priceBasis:m.priceBasis??null,evidenceKind:m.evidenceKind,evidenceReference:m.evidenceReference}}
                onSaved={()=>{setResult(null);setExternalAttempt(0);setLookupRevision(n=>n+1);setNotice(bn?'সংশোধন সংরক্ষিত; পুরোনো ইতিহাস অক্ষত।':'Revision saved; original history retained.');}}/>
            </details>
            <ShopMedicineEvidenceHistory key={m.id+'-history-'+m.revisionNo} shopId={shopId} evidenceId={m.id} bn={bn}/>
          </>}
        </div>
        <span className="ozzyl-medicine-source">{m.source==='SHOP_EVIDENCE'?(bn?'নিজস্ব রেফারেন্স':'Shop reference'):m.source}{m.sourceVerified?' · registry checked':''}</span>
      </article>)}
    </div>}
    {!busy&&result&&localMedicines.length===0&&query.length>=2&&<div className="ozzyl-medicine-advisory" role="region" aria-label={bn?'বাহ্যিক উৎস যাচাই':'Check external sources'}>
      <div className="ozzyl-medicine-main">
        <strong>{bn?'নিজস্ব ডাটাবেজে নেই — উৎস যাচাই করুন':'Not in local catalog — verify the source'}</strong>
        <small>{bn?'DGDA-তে নিবন্ধন ও ওষুধের প্যাকেট বা প্রস্তুতকারকের কাছে পরিচয়, প্যাক এবং বর্তমান MRP মিলিয়ে নিন।':'Check registration in DGDA and confirm identity, pack and current MRP against the package or manufacturer.'}</small>
        <a href="https://adr.dgdagov.info/medicines" target="_blank" rel="noopener noreferrer">{bn?'DGDA নিবন্ধিত ওষুধ অনুসন্ধান':'Search DGDA registered medicines'}</a>
        {result.fallbackStatus==='available'&&<button type="button" className="secondary" onClick={()=>setExternalAttempt(n=>n+1)}>{bn?'অনুমোদিত বাহ্যিক উৎসে খুঁজুন':'Search authorized external source'}</button>}
        {result.fallbackStatus==='unavailable'&&<><small role="status">{bn?'বাহ্যিক উৎস এখন সাড়া দিচ্ছে না; এটি ওষুধ না থাকার প্রমাণ নয়।':'External source unavailable; this does not establish that the medicine is absent.'}</small><button type="button" className="secondary" onClick={()=>setExternalAttempt(n=>n+1)}>{bn?'আবার চেষ্টা করুন':'Retry external lookup'}</button></>}
        {result.fallbackStatus==='searched'&&result.externalCandidates.length===0&&<small>{bn?'অনুমোদিত বাহ্যিক অনুসন্ধানেও কোনো ফল পাওয়া যায়নি।':'No candidates were returned by the authorized external source.'}</small>}
        {result.fallbackStatus==='disabled'&&<small>{bn?'স্বয়ংক্রিয় বাহ্যিক অনুসন্ধানের অনুমতি নেই। নিজস্ব প্রাথমিক প্রমাণ সংগ্রহ করুন।':'Automated external lookup is not authorized. Collect independent primary evidence.'}</small>}
        {result.externalCandidates.length>0&&<small>{bn?'বাহ্যিক ফলাফল শুধু সম্ভাব্য রেফারেন্স; যাচাই বা ডাটাবেজে সংরক্ষণ হয়নি।':'External matches are candidates only; not verified or saved to the catalog.'}</small>}
      </div>
    </div>}
    {!busy&&result?.evidenceCaptureAvailable===true&&query.length>=2&&<details key={shopId+'|'+query+'|'+lookupRevision}>
      <summary>{localMedicines.length>0?(bn?'কাঙ্ক্ষিত ব্র্যান্ড / মাত্রা / প্যাক নেই? নতুন রেফারেন্স যোগ করুন':'Missing the desired brand, strength or pack? Add a reference'):(bn?'প্রাথমিক প্রমাণ থেকে নতুন ওষুধ যোগ করুন':'Add one medicine from primary evidence')}</summary>
      {localMedicines.length>0&&<small>{bn?'উপরের মিলগুলো আগে দেখুন। সম্পূর্ণ পরিচয় আলাদা হলে শুধু প্রাথমিক উৎস থেকে নতুন তথ্য দিন।':'Review the matches above first. Add only a distinct identity supported by primary evidence.'}</small>}
      <ShopMedicineEvidenceForm key={shopId+'|'+query} shopId={shopId} query={localMedicines.length===0?query:''} bn={bn} onSaved={(brand,replayed)=>{
       setTerm(brand);setExternalAttempt(0);setResult(null);setLookupRevision(n=>n+1);
       setNotice(replayed?(bn?'আগে সংরক্ষিত রেফারেন্স পুনরায় পাওয়া গেছে।':'Existing reference recovered.'):(bn?'নিজস্ব রেফারেন্স সংরক্ষিত হয়েছে।':'Shop reference saved.'));
      }}/>
    </details>}
  </section>;
}
export default MedicineMasterLookup;
