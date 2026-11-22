import React,{useEffect,useRef,useState} from 'react';
import {G16QuarantinedPacks} from './G16QuarantinedPacks.js';
type Location={id:string;branchId:string|null;name:string;kind:string;active:boolean};
type Option={id:string;serialNumber:string;productId:string;expectedTransferId:string;stockRevision?:string};
type Body={unitId:string;destinationLocationId:string;expectedTransferId:string;inspectionEvidence:string};
type DisposeBody={unitId:string;productId:string;expectedTransferId:string;stockRevision:number;inspectionEvidence:string;confirmed:true};
type Attempt={key:string;source:string;shop:string}&({action:'release';body:Body}|{action:'dispose';body:DisposeBody});
export function G16SerialInspection({shopId,source,locations,onReleased}:{shopId:string;source:Location;locations:readonly Location[];onReleased:()=>Promise<void>}){
 const [options,setOptions]=useState<Option[]>([]);
 const [enabled,setEnabled]=useState(false),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false);
 const [disposalAvailable,setDisposalAvailable]=useState(false),[operation,setOperation]=useState<'release'|'dispose'>('release'),[confirmed,setConfirmed]=useState(false);
 const [scan,setScan]=useState(''),[unit,setUnit]=useState(''),[dest,setDest]=useState(''),[note,setNote]=useState('');
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[uncertain,setUncertain]=useState(false);
 const requestId=useRef(0),attempt=useRef<Attempt|null>(null),sending=useRef(false);
 const endpoint='/api/shops/'+encodeURIComponent(shopId)+'/inventory-locations/'+encodeURIComponent(source.id);
 const eligible=locations.filter(l=>l.active&&l.kind!=='QUARANTINE'&&l.branchId===source.branchId);
 async function load(exact?:string){
  const id=++requestId.current;setLoading(true);setError('');setUnit('');
  try{
   const res=await fetch(endpoint+'/quarantined-serials'+(exact?'?serialNumber='+encodeURIComponent(exact):''),{credentials:'same-origin',headers:{'x-ozzyl-client':'1'}});
   if(!res.ok)throw Error('Serial inspection unavailable ('+res.status+')');
   const data=await res.json() as {enabled:boolean;disposalAvailable?:boolean;units:Option[]};
   if(id!==requestId.current)return;
   setEnabled(data.enabled===true);setDisposalAvailable(data.disposalAvailable===true);setOptions(data.units);setConfirmed(false);if(!data.disposalAvailable)setOperation('release');
   if(exact&&data.units.length===1)setUnit(data.units[0].id);
  }catch(e){if(id===requestId.current){setError((e as Error).message);setOptions([]);}}
  finally{if(id===requestId.current)setLoading(false);}
 }
 useEffect(()=>{void load();return()=>{++requestId.current;};},[endpoint]);
 async function submit(e:React.FormEvent){
  e.preventDefault();if(sending.current)return;
  if(!attempt.current){
   const picked=options.find(x=>x.id===unit);
   if(!picked||note.trim().length<12)return;
   const common={key:crypto.randomUUID(),shop:shopId,source:source.id};
   if(operation==='dispose'){
    if(!disposalAvailable||!confirmed||scan.trim().toUpperCase()!==picked.serialNumber.toUpperCase()||picked.stockRevision===undefined||!Number.isSafeInteger(Number(picked.stockRevision)))return;
    attempt.current={...common,action:'dispose',body:{unitId:unit,productId:picked.productId,expectedTransferId:picked.expectedTransferId,stockRevision:Number(picked.stockRevision),inspectionEvidence:note.trim(),confirmed:true}};
   }else{
    if(!eligible.some(l=>l.id===dest))return;
    attempt.current={...common,action:'release',body:{unitId:unit,expectedTransferId:picked.expectedTransferId,destinationLocationId:dest,inspectionEvidence:note.trim()}};
   }
  }
  const a=attempt.current;if(a.shop!==shopId||a.source!==source.id)return;
  sending.current=true;setBusy(true);setError('');setNotice('');
  try{
   const res=await fetch(endpoint+(a.action==='release'?'/release-serial':'/dispose-serial'),{method:'POST',credentials:'same-origin',
     headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':a.key},body:JSON.stringify(a.body)});
   const data=await res.json();
   if(!res.ok){
    if(res.status>=400&&res.status<500&&res.status!==408&&res.status!==429){attempt.current=null;setUncertain(false);}
    throw Error(data.code??'Release failed ('+res.status+')');
   }
   if(typeof data.eventId!=='string'||(a.action==='release'?(data.unitId!==a.body.unitId||data.sourceLocationId!==a.source||
      data.destinationLocationId!==a.body.destinationLocationId||data.globalStockChanged!==false):(data.serialUnitId!==a.body.unitId||data.action!=='DISPOSE'||data.quantityBase!==1||data.moneyPosted!==false||typeof data.stockMovementId!=='string')))throw Error('Operation outcome not verified; retry identical request.');
   attempt.current=null;setUncertain(false);setNote('');setScan('');setConfirmed(false);
   setNotice(a.action==='dispose'?'প্রকৃত নিষ্পত্তি রেকর্ড হয়েছে। স্টক ১ কমেছে। খরচ যাচাই প্রয়োজন; টাকা পোস্ট হয়নি।':'পরীক্ষিত সিরিয়াল বিক্রয়যোগ্য লোকেশনে স্থানান্তর সম্পন্ন। মোট স্টক অপরিবর্তিত।');
   await load();await onReleased();
  }catch(e){setError((e as Error).message);setUncertain(!!attempt.current);}
  finally{sending.current=false;setBusy(false);}
 }
 const locked=busy||uncertain;
 if(!enabled&&!error&&!loading)return null;
 return <section aria-label="Serial quarantine inspection">
  <h3>কোয়ারেন্টাইন সিরিয়াল পরীক্ষা ও ছাড়</h3>
  <G16QuarantinedPacks key={endpoint} shopId={shopId} sourceId={source.id} destinations={eligible} disabled={locked} onOpened={async()=>{await load();await onReleased();}}/>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {loading&&<p role="status">Loading serial custody…</p>}
  {enabled&&<form onSubmit={submit}>
   <label>Scan / IMEI <input value={scan} disabled={locked||loading} onChange={e=>{setScan(e.target.value);setConfirmed(false);}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(scan.trim().length>=4)void load(scan.trim());}}}/></label>
   <button type="button" disabled={locked||loading||scan.trim().length<4} onClick={()=>void load(scan.trim())}>Find serial</button>
   <button type="button" disabled={locked||loading} onClick={()=>void load()}>Refresh all</button>
   <label>Serial<select required disabled={locked||loading} value={unit} onChange={e=>{setUnit(e.target.value);setConfirmed(false);}}>
    <option value="">নির্বাচন করুন</option>{options.map(x=><option key={x.id} value={x.id}>{x.serialNumber}</option>)}
   </select></label>
   {disposalAvailable&&<label>কাজ নির্বাচন<select disabled={locked} value={operation} onChange={e=>{setOperation(e.target.value as 'release'|'dispose');setConfirmed(false);}}><option value="release">পরীক্ষিত পণ্য ছাড়</option><option value="dispose">স্থায়ী নিষ্পত্তি (Stock disposal)</option></select></label>}
   {operation==='release'?<label>পরীক্ষিত গন্তব্য<select required disabled={locked} value={dest} onChange={e=>setDest(e.target.value)}>
    <option value="">নির্বাচন করুন</option>{eligible.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
   </select></label>:<><p role="status">স্থায়ী নিষ্পত্তিতে ১টি প্রকৃত পণ্য স্টক থেকে বাদ যাবে। বিক্রয়, পুনরুদ্ধার বা টাকা পোস্ট হবে না। সঠিক সিরিয়াল স্ক্যান করুন।</p><label><input type="checkbox" checked={confirmed} disabled={locked} onChange={e=>setConfirmed(e.target.checked)}/>আমি নির্দিষ্ট পণ্যের প্রকৃত নিষ্পত্তি ও প্রমাণ যাচাই করেছি</label></>}
   <label>Inspection evidence<textarea minLength={12} maxLength={400} required disabled={locked} value={note} onChange={e=>setNote(e.target.value)}/></label>
   <button type="submit" disabled={busy||(!uncertain&&(loading||!unit||note.trim().length<12||(operation==='release'?!dest:(!confirmed||scan.trim().toUpperCase()!==options.find(x=>x.id===unit)?.serialNumber.toUpperCase()))))}>{uncertain?'Retry same request':operation==='dispose'?'Confirm permanent disposal':'Confirm inspected release'}</button>
   {uncertain&&<p role="alert">ফলাফল অনিশ্চিত। একই request পুনরায় পাঠান।</p>}
  </form>}
 </section>;
}
