import React,{useEffect,useState} from 'react';
import {useLanguage} from '../i18n.js';

type Availability={product:{id:string;name:string;unitCode:string};locations:{
  locationId:string;locationName:string;kind:'SALEABLE'|'WAREHOUSE'|'QUARANTINE';
  branchId:string|null;branchName:string|null;physicalBase:string|null;reservedBase:string|null;
  unreservedUsableBase:string|null;evidence:'NO_BALANCE'|'ORIGINAL_SOURCE_PRESENT'|'SOURCE_UNPROVEN'
}[]};
export function G16ProductAvailability({shopId,products}:{shopId:string;products:readonly {id:string;name:string}[]}){
  const {language}=useLanguage(),bn=language==='bn';
  const [product,setProduct]=useState(''),[revision,setRevision]=useState(0);
  const [result,setResult]=useState<Availability|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    let current=true;const controller=new AbortController();
    setResult(null);setError('');
    if(!product){setBusy(false);return;}
    setBusy(true);
    void fetch('/api/shops/'+encodeURIComponent(shopId)+'/inventory-availability/'+encodeURIComponent(product),
      {credentials:'same-origin',headers:{'x-ozzyl-client':'1'},signal:controller.signal})
      .then(async res=>{const data=await res.json();if(!res.ok)throw Error(data.code??'G16_AVAILABILITY_FAILED');return data as Availability;})
      .then(data=>{if(current)setResult(data);})
      .catch(e=>{if(current)setError((e as Error).message);})
      .finally(()=>{if(current)setBusy(false);});
    return()=>{current=false;controller.abort();};
  },[shopId,product,revision]);
  const kind=(v:string)=>bn?({SALEABLE:'বিক্রয় লোকেশন',WAREHOUSE:'গুদাম',QUARANTINE:'কোয়ারেন্টাইন'}[v]??v):v;
  const status=(v:string)=>bn?({NO_BALANCE:'ব্যালেন্স প্রমাণ নেই',SOURCE_UNPROVEN:'মূল উৎস যাচাই হয়নি',ORIGINAL_SOURCE_PRESENT:'মূল উৎস আছে'}[v]??v):v;
  return <section className="g16-panel" aria-label={bn?'লোকেশনভিত্তিক পণ্যের মজুত':'Product availability by location'}>
    <h2>{bn?'সব অনুমোদিত লোকেশনে পণ্যের মজুত':'Product availability across authorized locations'}</h2>
    <label>{bn?'পণ্য':'Product'}<select value={product} onChange={e=>setProduct(e.target.value)}>
      <option value="">{bn?'পণ্য নির্বাচন করুন':'Select a product'}</option>
      {products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>
    <button className="secondary" type="button" disabled={!product||busy} onClick={()=>setRevision(x=>x+1)}>{bn?'রিফ্রেশ':'Refresh'}</button>
    <p className="g16-muted">{bn?'এটি বর্তমান সাধারণ মজুতের তথ্য; রিজার্ভ, বিক্রয় বা সিরিয়াল/ব্যাচ অনুমোদন নয়। গুদাম থেকে বিক্রির আগে প্রযোজ্য স্থানান্তর প্রয়োজন।':'Current physical quantities only, not reservation, sale, serial or batch authorization. Transfer warehouse stock before sale where required.'}</p>
    {busy&&<p role="status">{bn?'লোড হচ্ছে…':'Loading…'}</p>}
    {error&&<p role="alert" className="g16-error">{error}</p>}
    {result&&<div className="g16-scroll"><table><thead><tr><th>{bn?'শাখা / লোকেশন':'Branch / location'}</th><th>{bn?'ধরন':'Type'}</th><th>{bn?'মজুত':'Physical'}</th><th>{bn?'রিজার্ভ':'Reserved'}</th><th>{bn?'অরিজার্ভকৃত ব্যবহারযোগ্য':'Unreserved usable'}</th><th>{bn?'প্রমাণ':'Evidence'}</th></tr></thead>
      <tbody>{result.locations.map(l=><tr key={l.locationId}><td>{l.branchName??(bn?'কেন্দ্রীয়':'Shared')} / {l.locationName}</td><td>{kind(l.kind)}</td><td>{l.physicalBase??'—'}</td><td>{l.reservedBase??'—'}</td><td>{l.unreservedUsableBase??'—'}</td><td>{status(l.evidence)}</td></tr>)}
      {!result.locations.length&&<tr><td colSpan={6}>{bn?'অনুমোদিত সক্রিয় লোকেশন নেই':'No authorized active locations'}</td></tr>}</tbody></table></div>}
  </section>;
}
