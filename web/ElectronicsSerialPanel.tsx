import React,{useCallback,useEffect,useRef,useState} from 'react';
import {FileDown,RefreshCw,Search,ShieldCheck} from 'lucide-react';
import {useLanguage} from './i18n.js';
import type {ElectronicsProfile,ElectronicsSerialRow} from '../src/electronics-serial-contract.js';
import './electronics-serial.css';
import {originalSerialPrintLines,type OriginalInvoiceSerial} from '../shared/serial-invoice-print.js';

type History={
 unit:{id:string;serial_number:string;state:string};
 events:Array<{eventType:string;invoiceLineId:string|null;recordedAt:string;note:string}>;
 warranties:OriginalInvoiceSerial[];
 claims:Array<{id:string;status:string;complaint:string;createdAt:string}>;
};
const blank=(p:ElectronicsProfile)=>({
 manufacturer:p.manufacturer,brand:p.brand,model:p.model,
 serialTrackingEnabled:p.serialTrackingEnabled,brandWarrantyMonths:p.brandWarrantyMonths,
 shopWarrantyMonths:p.shopWarrantyMonths,brandTerms:p.brandTerms,shopTerms:p.shopTerms
});
export function ElectronicsSerialPanel({shopId,postClaimOpening}:{shopId:string;postClaimOpening:(path:'serial-claims',body:object)=>Promise<void>}){
 const {language}=useLanguage(),bn=language==='bn';
 const [section,setSection]=useState<'inventory'|'products'>('inventory');
 const [products,setProducts]=useState<ElectronicsProfile[]>([]);
 const [selected,setSelected]=useState<ElectronicsProfile|null>(null);
 const [units,setUnits]=useState<ElectronicsSerialRow[]>([]);
 const [search,setSearch]=useState(''),[productSearch,setProductSearch]=useState('');
 const [status,setStatus]=useState('ALL');
 const [history,setHistory]=useState<History|null>(null);
 const [certificate,setCertificate]=useState<string|null>(null);
 const currentShop=useRef(shopId);currentShop.current=shopId;
 useEffect(()=>{setCertificate(null);return()=>{document.body.classList.remove('serial-certificate-print');document.querySelector('.serial-certificate-print-root')?.remove();};},[shopId]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [edit,setEdit]=useState<ReturnType<typeof blank>|null>(null);
 const [claimUnit,setClaimUnit]=useState<ElectronicsSerialRow|null>(null);
 const [complaint,setComplaint]=useState('');

 const api=useCallback(async<T,>(path:string,method='GET',payload?:unknown,key?:string):Promise<T>=>{
   const r=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/warranty/'+path,{
     method,credentials:'same-origin',
     headers:{'content-type':'application/json','x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},
     ...(payload===undefined?{}:{body:JSON.stringify(payload)})
   });
   const v=await r.json().catch(()=>({message:'Network error'}));
   if(!r.ok)throw Error(v.message||v.code||'Request failed');
   return v as T;
 },[shopId]);
 const loadProducts=useCallback(async(q='')=>{
   const r=await api<{profiles:ElectronicsProfile[]}>('serial-profiles?search='+encodeURIComponent(q));
   setProducts(r.profiles);
 },[api]);
 const loadUnits=useCallback(async(q='',s='ALL')=>{
   const r=await api<{units:ElectronicsSerialRow[]}>(
     'serials?search='+encodeURIComponent(q)+'&status='+encodeURIComponent(s));
   setUnits(r.units);
 },[api]);
 useEffect(()=>{
   let alive=true;
   setProducts([]);setUnits([]);setSelected(null);setEdit(null);setHistory(null);
   void Promise.all([loadProducts(),loadUnits()]).catch(e=>{if(alive)setError((e as Error).message);});
   return()=>{alive=false;};
 },[loadProducts,loadUnits]);
 async function run(fn:()=>Promise<void>){
   if(busy)return;setBusy(true);setError('');setNotice('');
   try{await fn();}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function save(e:React.FormEvent){
   e.preventDefault();if(!selected||!edit)return;
   await run(async()=>{
     await api('serial-profiles/'+encodeURIComponent(selected.productId),'PUT',edit);
     await loadProducts(productSearch);
     setSelected(null);setEdit(null);
     setNotice(bn?'পণ্যের তথ্য সংরক্ষিত হয়েছে':'Product profile saved');
   });
 }
 const fmt=(date:string|null)=>date?
   new Date(date).toLocaleDateString(bn?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'}):'—';
 async function submitSerialClaim(e:React.FormEvent){
   e.preventDefault();
   if(!claimUnit||complaint.trim().length<5)return;
   await run(async()=>{
     const body={serialUnitId:claimUnit.id,complaint:complaint.trim()};
     await postClaimOpening('serial-claims',body);
     const id=claimUnit.id;
     setClaimUnit(null);setComplaint('');
     setHistory(await api<History>('serials/'+id+'/history'));
     await loadUnits(search,status);
     setNotice(bn?'Serial warranty claim সংরক্ষিত হয়েছে':'Serial warranty claim recorded');
   });
 }
 async function showHistory(id:string){
   const scope=shopId;
   await run(async()=>{const result=await api<History>('serials/'+id+'/history');if(currentShop.current===scope){setCertificate(null);setHistory(result);}});
 }
 function printCertificate(w:OriginalInvoiceSerial){
   // DOM text only; no HTML interpolation and never print the surrounding owner history/PII.
   document.querySelector('.serial-certificate-print-root')?.remove();
   const root=document.createElement('section');root.className='serial-certificate-print-root';
   const heading=document.createElement('h1');heading.textContent=(bn?'ওয়ারেন্টি সনদ · বিল ':'Warranty certificate · Invoice ')+(w.invoiceNumber??'—');root.append(heading);
   for(const line of originalSerialPrintLines([w],language)){const p=document.createElement('p');p.textContent=line;root.append(p);}
   document.body.append(root);document.body.classList.add('serial-certificate-print');
   const cleanup=()=>{root.remove();document.body.classList.remove('serial-certificate-print');};
   window.addEventListener('afterprint',cleanup,{once:true});
   try{window.print();}finally{window.removeEventListener('afterprint',cleanup);cleanup();}
 }
 const txt=bn?{
   title:'সিরিয়াল/IMEI ও ওয়ারেন্টি ব্যবস্থাপনা',hint:'প্রতি ইউনিটের সিরিয়াল, মূল GRN, বিক্রয় ও ওয়ারেন্টি তথ্য',
   inventory:'সিরিয়াল খোঁজ',products:'ব্র্যান্ড ও মডেল',search:'সিরিয়াল / ব্র্যান্ড / মডেল / ইনভয়েস',
   find:'খুঁজুন',status:'অবস্থা',all:'সব',refresh:'রিফ্রেশ',empty:'কোনো সিরিয়াল পাওয়া যায়নি',
   profile:'পণ্য খুঁজুন',choose:'সম্পাদনা',save:'সংরক্ষণ',manufacturer:'প্রস্তুতকারক',
   brand:'ব্র্যান্ড',model:'মডেল',tracking:'প্রতিটি পণ্যের সিরিয়াল বাধ্যতামূলক',
   shopMonths:'দোকানের ওয়ারেন্টি (মাস)',brandMonths:'ব্র্যান্ড ওয়ারেন্টি (মাস)',
   termsShop:'দোকানের ওয়ারেন্টির শর্ত',termsBrand:'ব্র্যান্ড শর্ত',original:'সাপ্লায়ার GRN',
   invoice:'বিল',start:'শুরু',end:'শেষ',history:'ইতিহাস',note:'বর্তমান স্টক থাকলে সিরিয়াল ট্র্যাকিং চালু করা যাবে না; আগে প্রকৃত উৎসের মাল গ্রহণ প্রয়োজন।',
   report:'প্রিন্ট / PDF',claims:'ক্লেইম',events:'ইভেন্ট',close:'বন্ধ'
 }:{
   title:'Serial / IMEI & warranty management',hint:'Physical unit serials, original GRN, sales and warranty',
   inventory:'Serial lookup',products:'Brand & model',search:'Serial / brand / model / invoice',
   find:'Search',status:'Status',all:'All',refresh:'Refresh',empty:'No serial units found',
   profile:'Find products',choose:'Edit',save:'Save',manufacturer:'Manufacturer',
   brand:'Brand',model:'Model',tracking:'Require serial for every physical unit',
   shopMonths:'Store warranty (months)',brandMonths:'Brand warranty (months)',
   termsShop:'Store warranty terms',termsBrand:'Brand terms',original:'Supplier GRN',
   invoice:'Invoice',start:'Start',end:'Expires',history:'History',note:'Serial tracking cannot be enabled on existing unprovenanced stock. New units must enter through an authentic supplier GRN.',
   report:'Print / PDF',claims:'Claims',events:'Events',close:'Close'
 };
 const available=units.filter(x=>x.state==='AVAILABLE').length;
 return <section className="electronics-serial-panel">
   <div className="electronics-head"><div><h2>{txt.title}</h2><p>{txt.hint}</p></div>
     <ShieldCheck size={26} aria-hidden="true"/></div>
   <nav className="electronics-tabs" aria-label={txt.title}>
     <button type="button" className={section==='inventory'?'primary':'secondary'} onClick={()=>setSection('inventory')}>{txt.inventory}</button>
     <button type="button" className={section==='products'?'primary':'secondary'} onClick={()=>setSection('products')}>{txt.products}</button>
   </nav>
   {error&&<p className="alert error" role="alert">{error}</p>}
   {notice&&<p className="alert success" role="status">{notice}</p>}
   {section==='inventory'&&<>
     <form className="electronics-tools" onSubmit={e=>{e.preventDefault();void run(()=>loadUnits(search,status));}}>
       <label>{txt.search}<input value={search} maxLength={120} onChange={e=>setSearch(e.target.value)}/></label>
       <label>{txt.status}<select value={status} onChange={e=>setStatus(e.target.value)}>
         {['ALL','AVAILABLE','ALLOCATED','DELIVERED','RETURN_QUARANTINE','RETURN_NONSTOCK','SUPPLIER_RETURNED','TRANSFER_LOST','STOCK_DISPOSED'].map(s=>
           <option key={s} value={s}>{s==='ALL'?txt.all:s}</option>)}</select></label>
       <button type="submit" disabled={busy}><Search size={16}/>{txt.find}</button>
       <button type="button" className="secondary" disabled={busy} onClick={()=>void run(()=>loadUnits(search,status))}><RefreshCw size={16}/>{txt.refresh}</button>
       <button type="button" className="secondary" onClick={()=>window.print()}><FileDown size={16}/>{txt.report}</button>
     </form>
     <p className="warranty-muted">{txt.status}: {units.length} · AVAILABLE: {available} (max 150)</p>
     <div className="electronics-units">
       {units.map(u=><article className="panel warranty-card" key={u.id}>
         <div className="warranty-card-head"><strong>{u.brand||u.productName} {u.model}</strong><span>{u.state}</span></div>
         <p><code>{u.serialNumber}</code></p>
         <p>{u.manufacturer||'—'} · {u.productName}</p>
         <p>{txt.original}: <code>{u.receiptId}</code></p>
         <p>{txt.invoice}: {u.invoiceNumber||'—'} · {txt.start}: {fmt(u.startedAt)}</p>
         <p>{txt.brandMonths}: {u.brandWarrantyMonths??'—'} · {txt.end}: {fmt(u.brandExpiresAt)}</p>
         <p>{txt.shopMonths}: {u.shopWarrantyMonths??'—'} · {txt.end}: {fmt(u.shopExpiresAt)}</p>
         <button type="button" className="secondary" onClick={()=>void showHistory(u.id)}>{txt.history}</button>
         {u.state==='DELIVERED'&&[u.brandExpiresAt,u.shopExpiresAt].some(x=>x&&Date.parse(x)>Date.now())&&
           <button type="button" className="secondary"
             onClick={()=>{setClaimUnit(u);setComplaint('');}}>
             {bn?'সার্ভিস ক্লেইম':'Open service claim'}</button>}
       </article>)}
     </div>
     {units.length===0&&<p role="status">{txt.empty}</p>}
     {claimUnit&&<form className="panel warranty-card warranty-claim-form" onSubmit={e=>void submitSerialClaim(e)}>
       <h3>{bn?'সিরিয়াল ওয়ারেন্টি ক্লেইম':'Serial warranty claim'} · {claimUnit.serialNumber}</h3>
       <p>{claimUnit.brand} {claimUnit.model} · {txt.invoice} {claimUnit.invoiceNumber||'—'}</p>
       <label>{bn?'সমস্যার বিবরণ':'Problem description'}
         <textarea required minLength={5} maxLength={800} rows={3} value={complaint}
           disabled={busy} onChange={e=>setComplaint(e.target.value)}/></label>
       <div className="electronics-actions">
         <button type="submit" disabled={busy||complaint.trim().length<5}>{txt.save}</button>
         <button type="button" className="secondary" disabled={busy} onClick={()=>setClaimUnit(null)}>{txt.close}</button>
       </div>
     </form>}
     {history&&<div className="panel warranty-card electronics-history" role="region" aria-label={txt.history}>
       <div className="warranty-card-head"><h3>{history.unit.serial_number}</h3>
         <button type="button" className="secondary" onClick={()=>{setCertificate(null);setHistory(null);}}>{txt.close}</button></div>
       <h4>{bn?'বিক্রয়ভিত্তিক ওয়ারেন্টি সনদ':'Sale-specific warranty certificates'}</h4>
        {history.warranties.map((w,i)=><article key={w.warrantyId??i} className="serial-warranty-certificate" data-selected={certificate===w.warrantyId?'true':undefined}>
          <h4>{bn?'ওয়ারেন্টি সনদ':'Warranty certificate'} · {txt.invoice} {w.invoiceNumber??'—'}</h4>
          {originalSerialPrintLines([w],language).map((line,j)=><p key={j}>{line}</p>)}
          {w.warrantyId&&<button type="button" className="secondary" onClick={()=>setCertificate(w.warrantyId!)}>{bn?'সনদ নির্বাচন':'Select certificate'}</button>}
        </article>)}
        {certificate&&history.warranties.some(w=>w.warrantyId===certificate)&&<button type="button" onClick={()=>{const w=history.warranties.find(w=>w.warrantyId===certificate);if(w)printCertificate(w);}}>{bn?'নির্বাচিত সনদ প্রিন্ট / PDF':'Print selected certificate / PDF'}</button>}
        <h4>{txt.events}</h4>
       <ol>{history.events.map((e,i)=><li key={i}>{e.eventType} · {fmt(e.recordedAt)} {e.note}</li>)}</ol>
       <h4>{txt.claims}</h4><ol>{history.claims.map(c=><li key={c.id}>{c.status}: {c.complaint}</li>)}</ol>
     </div>}
   </>}
   {section==='products'&&<>
     <form className="electronics-tools" onSubmit={e=>{e.preventDefault();void run(()=>loadProducts(productSearch));}}>
       <label>{txt.profile}<input maxLength={120} value={productSearch} onChange={e=>setProductSearch(e.target.value)}/></label>
       <button type="submit" disabled={busy}>{txt.find}</button>
     </form>
     <div className="electronics-units">
       {products.map(p=><article key={p.productId} className="panel warranty-card">
         <strong>{p.productName}</strong><p>{p.sku||'—'} · {p.brand} {p.model}</p>
         <p>{p.serialTrackingEnabled?'Serial: ON':'Serial: OFF'} · {p.stockOnHand} PCS</p>
         <button type="button" className="secondary" onClick={()=>{setSelected(p);setEdit(blank(p));}}>{txt.choose}</button>
       </article>)}
     </div>
     {selected&&edit&&<form className="panel warranty-card electronics-profile" onSubmit={e=>void save(e)}>
       <h3>{selected.productName}</h3>
       {(['manufacturer','brand','model'] as const).map(k=><label key={k}>{txt[k]}
         <input maxLength={120} value={edit[k]} onChange={e=>setEdit({...edit,[k]:e.target.value})}/></label>)}
       <label className="electronics-check"><input type="checkbox" checked={edit.serialTrackingEnabled}
         onChange={e=>setEdit({...edit,serialTrackingEnabled:e.target.checked})}/>{txt.tracking}</label>
       {(['brandWarrantyMonths','shopWarrantyMonths'] as const).map(k=><label key={k}>
         {k==='brandWarrantyMonths'?txt.brandMonths:txt.shopMonths}
         <input type="number" min={0} max={120} value={edit[k]}
           onChange={e=>setEdit({...edit,[k]:Number(e.target.value)})}/></label>)}
       {(['brandTerms','shopTerms'] as const).map(k=><label key={k}>
         {k==='brandTerms'?txt.termsBrand:txt.termsShop}
         <textarea maxLength={500} rows={2} value={edit[k]} onChange={e=>setEdit({...edit,[k]:e.target.value})}/></label>)}
       <p className="warranty-muted">{txt.note}</p>
       <div className="electronics-actions"><button type="submit" disabled={busy}>{txt.save}</button>
         <button type="button" className="secondary" onClick={()=>{setSelected(null);setEdit(null);}}>{txt.close}</button></div>
     </form>}
   </>}
 </section>;
}
