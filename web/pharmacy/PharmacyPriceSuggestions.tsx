import React,{useCallback,useEffect,useState} from 'react';
import './price-suggestions.css';

type Product={id:string;name:string};
type Reference={id:string;source:string;sourceKey:string;brandName:string;strength:string;dosageForm:string;manufacturer:string;packSize:string|null;mrpMinor?:string|null};
type Binding={productId:string;productName:string;bindingEventId:string|null;bound:boolean;reference:(Reference&{referenceMrpMinor:string|null;priceBaseUnits:string;evidenceReference:string})|null;saleAllowed:false};
type Observation={productId:string;batchId:string;batchNumber:string;expiresOn:string;source:string;sourceKey:string;brandName:string;referencePriceBaseUnits:string;referenceMrpMinor:string|null;printedMrpMinor:string|null;printedMrpBaseUnits:string|null;status:string;proposedReferenceMrpMinor:string|null};
type Suggestions={truncated:boolean;saleAllowed:false;publicationAuthorized:false;suggestions:Observation[]};
type Request={body:object;key:string};

const money=(value:string|null)=>{
 if(value===null||!/^(0|[1-9][0-9]{0,10})$/.test(value))return 'Unknown';
 const n=BigInt(value);return '৳'+(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');
};
const csrfHeaders={'x-ozzyl-client':'1'};
async function get<T>(url:string,signal?:AbortSignal):Promise<T>{
 const res=await fetch(url,{method:'GET',credentials:'same-origin',cache:'no-store',signal,headers:csrfHeaders});
 const data=await res.json().catch(()=>null);
 if(!res.ok)throw Object.assign(Error(data?.code??'REFERENCE_LOOKUP_FAILED'),{status:res.status});
 return data as T;
}
export function PharmacyPriceSuggestions({shopId,products}:{shopId:string;products:Product[]}){
 const [productId,setProductId]=useState('');
 const [binding,setBinding]=useState<Binding|null>(null),[suggestions,setSuggestions]=useState<Suggestions|null>(null);
 const [query,setQuery]=useState(''),[candidates,setCandidates]=useState<Reference[]>([]),[selected,setSelected]=useState<Reference|null>(null);
 const [baseUnits,setBaseUnits]=useState(''),[evidence,setEvidence]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState<Request|null>(null),[epoch,setEpoch]=useState(0);
 const root='/api/shops/'+encodeURIComponent(shopId)+'/pharmacy';
 const product=products.find(p=>p.id===productId);
 useEffect(()=>{setProductId(p=>products.some(x=>x.id===p)?p:(products[0]?.id??''));},[products]);
 const refresh=useCallback(async(signal?:AbortSignal)=>{
  if(!productId){setBinding(null);setSuggestions(null);return;}
  const [b,s]=await Promise.all([
   get<Binding>(root+'/reference-links?productId='+encodeURIComponent(productId),signal),
   get<Suggestions>(root+'/price-suggestions?productId='+encodeURIComponent(productId),signal)
  ]);
  if(!signal?.aborted){setBinding(b);setSuggestions(s);}
 },[root,productId]);
 useEffect(()=>{
  const ctl=new AbortController();setLoading(true);setError('');setBinding(null);setSuggestions(null);
  setSelected(null);setCandidates([]);setQuery('');setBaseUnits('');setEvidence('');setConfirmed(false);setPending(null);
  void refresh(ctl.signal).catch(e=>{if(!ctl.signal.aborted)setError((e as Error).message);})
   .finally(()=>{if(!ctl.signal.aborted)setLoading(false);});
  return ()=>ctl.abort();
 },[refresh,epoch]);
 useEffect(()=>{
  const ctl=new AbortController();setCandidates([]);setSelected(null);
  const q=query.trim();if(q.length<2)return()=>ctl.abort();
  const timer=setTimeout(()=>{
   void get<{medicines:Reference[];saleAllowed:false}>(root+'/medicines?q='+encodeURIComponent(q),ctl.signal)
    .then(data=>{if(!ctl.signal.aborted)setCandidates(data.medicines.filter(m=>!!m.id).slice(0,25));})
    .catch(e=>{if(!ctl.signal.aborted)setError((e as Error).message);});
  },250);
  return()=>{clearTimeout(timer);ctl.abort();};
 },[root,query]);
 function reset(){setConfirmed(false);setNotice('');setError('');}
 async function post(item:Request){
  if(busy)return;
  setBusy(true);setError('');setNotice('');setPending(item);
  try{
   const res=await fetch(root+'/reference-links',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:{...csrfHeaders,'content-type':'application/json','idempotency-key':item.key},body:JSON.stringify(item.body)});
   const data=await res.json().catch(()=>null);
   if(!res.ok)throw Object.assign(Error(data?.code??'REFERENCE_LINK_FAILED'),{status:res.status});
   if(!data?.eventId||data?.referenceOnly!==true)throw Error('REFERENCE_LINK_RECEIPT_UNVERIFIED');
   setPending(null);setSelected(null);setConfirmed(false);setQuery('');
   setNotice(data.action==='UNLINK'?'Reference mapping unlinked.':'Reference mapping recorded. Review suggestions below.');
   setEpoch(n=>n+1);
  }catch(e){
   setError((e as Error).message);
   if([403,409,422].includes((e as {status?:number}).status??0)){setPending(null);setEpoch(n=>n+1);}
  }finally{setBusy(false);}
 }
 function link(){
  if(!product||!selected||!binding||!confirmed||pending)return;
  if(!/^[1-9][0-9]{0,9}$/.test(baseUnits)||BigInt(baseUnits)>1000000000n||evidence.trim().length<8)return;
  const body={action:'LINK',productId,referenceId:selected.id,referencePriceBaseUnits:baseUnits,
   expectedBindingEventId:binding.bindingEventId,expectedProductName:product.name,
   evidenceReference:evidence.trim(),confirmed:true,
   expectedReference:{brandName:selected.brandName,strength:selected.strength,dosageForm:selected.dosageForm,
    manufacturer:selected.manufacturer,packSize:selected.packSize}};
  void post({body,key:crypto.randomUUID()});
 }
 function unlink(){
  if(!product||!binding?.bound||!confirmed||pending||evidence.trim().length<8)return;
  void post({body:{action:'UNLINK',productId,expectedBindingEventId:binding.bindingEventId,
   evidenceReference:evidence.trim(),expectedProductName:product.name,confirmed:true},key:crypto.randomUUID()});
 }
 return <section className="pharmacy-price-suggestions" aria-label="Purchase price suggestions">
  <h4>Medicine Master Mapping ও Purchase Price Suggestions</h4>
  <p>Only original GRN batch prices are compared. A suggestion cannot change the selling price, master MRP, stock or authorize dispensing.</p>
  <label>Pharmacy product
   <select value={productId} disabled={busy} onChange={e=>setProductId(e.target.value)}>
    {!products.length&&<option value="">No pharmacy products</option>}
    {products.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}
   </select>
  </label>
  {loading&&<p role="status">Loading current mapping and suggestions…</p>}
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {binding&&product&&<div>
   <p>Current mapping: <strong>{binding.bound?binding.reference?.brandName+' '+binding.reference?.strength:'Not linked'}</strong></p>
   {binding.bound&&binding.reference&&<p>{binding.reference.source} · {binding.reference.manufacturer} · {binding.reference.packSize??'No pack label'} · reference basis {binding.reference.priceBaseUnits} PCS · reference {money(binding.reference.referenceMrpMinor)}</p>}
   <label>Search verified local reference identity
    <input type="search" maxLength={80} value={query} disabled={busy||!!pending} onChange={e=>{setQuery(e.target.value);reset();}} placeholder="Brand / generic (2+ characters)"/>
   </label>
   {query.trim().length>=2&&<div className="pharmacy-price-candidates" role="list">
    {candidates.map(c=><button type="button" role="listitem" key={c.id} className={selected?.id===c.id?'selected':''} disabled={busy||!!pending} onClick={()=>{setSelected(c);reset();}}>
     <strong>{c.brandName} {c.strength} {c.dosageForm}</strong>
     <small>{c.manufacturer} · {c.packSize??'Unknown pack'} · {c.source} · {money(c.mrpMinor??null)}</small>
    </button>)}
   </div>}
   {selected&&<div className="pharmacy-price-confirm">
    <p>Selected reference: <strong>{selected.brandName} · {selected.manufacturer}</strong></p>
    <label>Reference price basis — number of individual PCS in the source-priced pack
     <input inputMode="numeric" maxLength={10} value={baseUnits} disabled={busy||!!pending} onChange={e=>{setBaseUnits(e.target.value);setConfirmed(false);}} placeholder="e.g. 10"/>
    </label>
    <small>Confirm from original packaging/manufacturer list. Never infer PCS from text labels.</small>
   </div>}
   <label>Mapping evidence / correction reason
    <input maxLength={200} value={evidence} disabled={busy||!!pending} onChange={e=>{setEvidence(e.target.value);setConfirmed(false);}} placeholder="Physical pack / supplier invoice reference"/>
   </label>
   <label className="pharmacy-price-check">
    <input type="checkbox" checked={confirmed} disabled={busy||!!pending} onChange={e=>setConfirmed(e.target.checked)}/>
    I checked the exact medicine, strength, manufacturer and physical pack basis.
   </label>
   <div className="pharmacy-price-actions">
    <button className="secondary" disabled={busy||!!pending||!selected||!confirmed||evidence.trim().length<8||!(/^[1-9][0-9]{0,9}$/).test(baseUnits)||BigInt(baseUnits||'0')>1000000000n} onClick={link} type="button">Link selected reference</button>
    <button className="secondary" disabled={busy||!!pending||!binding.bound||!confirmed||evidence.trim().length<8} onClick={unlink} type="button">Unlink current mapping</button>
    <button className="secondary" disabled={busy||!!pending} onClick={()=>setEpoch(n=>n+1)} type="button">Refresh</button>
   </div>
  </div>}
  {pending&&<button className="secondary" type="button" disabled={busy} onClick={()=>void post(pending)}>Retry the same mapping request</button>}
  {suggestions&&<section className="pharmacy-price-review">
   <h5>Original GRN price observations</h5>
   {suggestions.truncated&&<p role="alert">Showing first 200 source batches only; not a complete report.</p>}
   {!suggestions.suggestions.length&&<p>No active GRN price observations for this mapping.</p>}
   <div className="pharmacy-price-scroll"><table>
    <thead><tr><th>Batch</th><th>Printed MRP / basis</th><th>Reference MRP / basis</th><th>Review</th></tr></thead>
    <tbody>{suggestions.suggestions.map(s=><tr key={s.batchId}>
     <td><strong>{s.batchNumber}</strong><small>{s.expiresOn}</small></td>
     <td>{money(s.printedMrpMinor)} / {s.printedMrpBaseUnits??'unknown'} PCS</td>
     <td>{money(s.referenceMrpMinor)} / {s.referencePriceBaseUnits} PCS</td>
     <td>{s.status==='PRICE_DIFFERENCE_REVIEW'?'Price differs — manual review':s.status==='PACK_BASIS_REVIEW'?'Pack basis mismatch — manual review':s.status==='SAME_PRICE'?'Same price':s.status==='UNKNOWN_BATCH_PRICE'?'Batch price unknown':'Reference price unknown'}</td>
    </tr>)}</tbody>
   </table></div>
   <small>Price observations are not regulatory approvals and are never automatically published globally.</small>
  </section>}
 </section>;
}
