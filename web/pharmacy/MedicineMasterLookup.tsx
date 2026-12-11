import React,{useEffect,useState} from 'react';
import {Search,ShieldAlert} from 'lucide-react';
import {useLanguage} from '../i18n.js';
import './medicine-lookup.css';

type MedicineIdentity={
  id?:string;source:'HMS'|'DGDA'|'MEDEX';sourceKey:string;
  brandName:string;genericName:string|null;strength:string|null;
  dosageForm:string|null;manufacturer:string|null;packSize?:string|null;
  mrpMinor?:string|null;sourceVerified?:boolean;referenceUpdatedAt?:string;
};
type LookupResult={
  medicines:MedicineIdentity[];externalCandidates:MedicineIdentity[];
  fallbackStatus:string;saleAllowed:false;catalogHasData?:boolean;
};

/** Owner-facing reference preview within existing Product Catalog, never a second POS. */
export function MedicineMasterLookup({shopId}:{shopId:string}){
  const {language}=useLanguage();
  const bn=language==='bn';
  const [term,setTerm]=useState('');
  const [result,setResult]=useState<LookupResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const query=term.trim();
  useEffect(()=>{
    setResult(null);setMessage('');
    if(query.length<2){setBusy(false);return;}
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      setBusy(true);
      try{
        const response=await fetch('/api/shops/'+shopId+'/pharmacy/medicines?q='+encodeURIComponent(query),{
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
  },[shopId,query,bn]);
  const medicines=[...(result?.medicines??[]),...(result?.externalCandidates??[])];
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
      <h2>{bn?'HMS ওষুধের ডাটাবেজ':'HMS Medicine Master'}</h2>
      <p>{bn?'HMS-এর Brand/Generic নাম দিয়ে ওষুধ খুঁজুন। MedEx fallback অনুমোদন না থাকলে বন্ধ থাকবে।':
        'Find medicine identities by brand or generic name. MedEx fallback remains disabled until authorized.'}</p>
    </header>
    <label className="ozzyl-medicine-query">
      <Search size={18} aria-hidden="true"/>
      <input type="search" value={term} maxLength={80} onChange={e=>setTerm(e.target.value)}
        aria-label={bn?'ওষুধের নাম':'Medicine name'}
        placeholder={bn?'কমপক্ষে ২ অক্ষর লিখুন':'Enter at least 2 characters'}/>
    </label>
    <div className="ozzyl-medicine-advisory" role="note"><ShieldAlert size={19}/>
      <span>{bn?'এটি শুধুই ওষুধ শনাক্ত করার রেফারেন্স। এই স্ক্রিন থেকে বিক্রি, প্রেসক্রিপশন অনুমোদন বা স্টক পরিবর্তন করা যায় না।':
      'Reference-only lookup. This screen does not authorize dispensing, validate prescriptions or change stock.'}</span>
    </div>
    {busy&&<p role="status">{bn?'খোঁজা হচ্ছে...':'Searching...'}</p>}
    {!busy&&message&&<p role="status" className="ozzyl-medicine-error">{message}</p>}
    {!busy&&query.length>=2&&result&&medicines.length===0&&<p role="status">
      {result.catalogHasData===false?(bn?'রেফারেন্স ডাটাবেজে এখনো কোনো ওষুধ import করা হয়নি।':'The reference catalog has not been populated yet.'):(bn?'এই নামে কোনো ওষুধ পাওয়া যায়নি।':'No medicine matched the search.')}
    </p>}
    {!busy&&medicines.length>0&&<div className="ozzyl-medicine-results" role="region" aria-label={bn?'ওষুধের ফলাফল':'Medicine matches'}>
      {medicines.map(m=><article key={m.source+'-'+m.sourceKey} className="ozzyl-medicine-result">
        <div className="ozzyl-medicine-main">
          <strong>{m.brandName} {m.strength??''} {m.dosageForm??''}</strong>
          <small>{m.genericName||'—'} · {m.manufacturer||'—'}</small>
          {m.id&&<div className="ozzyl-medicine-price-info">
            <span>{bn?'রেফারেন্স মূল্য':'Reference price'}: <strong>{price(m.mrpMinor)??(bn?'অজানা':'Unknown')}</strong></span>
            {m.packSize&&<small>{bn?'উৎসের প্যাক':'Source pack'}: {m.packSize}</small>}
            {recordDate(m.referenceUpdatedAt)&&<small>{bn?'রেকর্ড পরিবর্তন':'Record updated'}: {recordDate(m.referenceUpdatedAt)}</small>}
            <small>{bn?'ব্যাচের MRP বা বর্তমান বাজারমূল্যের নিশ্চয়তা নয়।':'Not a verified batch MRP or current market price.'}</small>
          </div>}
        </div>
        <span className="ozzyl-medicine-source">{m.source}{m.sourceVerified?' · registry checked':''}</span>
      </article>)}
    </div>}
    {result?.fallbackStatus==='disabled'&&query.length>=2&&!busy&&<p className="ozzyl-medicine-footnote">
      {bn?'MedEx স্বয়ংক্রিয় অনুসন্ধান বর্তমানে বন্ধ।':'Automated MedEx lookup is currently disabled.'}
    </p>}
  </section>;
}
export default MedicineMasterLookup;
