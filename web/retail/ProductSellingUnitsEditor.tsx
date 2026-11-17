import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {formatBDT,takaToMinor} from '../../src/money.js';
import './product-selling-units.css';
import {PhysicalPackPanel} from './PhysicalPackPanel.js';

type Unit={
 id:string;productId:string;code:string;label:string;baseUnitsPerUnit:string;
 retailPriceMinor:string;wholesalePriceMinor:string|null;wholesaleMinQuantity:string|null;
 wholesaleAvailable:boolean;parentCode:string|null;barcode:string|null;
 active:boolean;isDefault:boolean;version:number;
};
type PriceEvent={
 unit_version:number;old_retail_price_minor:string|null;new_retail_price_minor:string;
 old_wholesale_price_minor:string|null;new_wholesale_price_minor:string|null;
 recorded_at:string;
};
type Draft={
 code:string;label:string;baseUnitsPerUnit:string;retailTaka:string;
 wholesaleTaka:string;wholesaleMinQuantity:string;parentCode:string;
 barcode:string;active:boolean;reason:string;
};
const choices=['PCS','STRIP','PACKET','BAG','BOX','CARTON','CASE','DOZEN','PAIR','SET'];
const empty=():Draft=>({
 code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailTaka:'',
 wholesaleTaka:'',wholesaleMinQuantity:'',parentCode:'',
 barcode:'',active:true,reason:'OWNER_UNIT_CHANGE'
});
const taka=(minor:string)=> (BigInt(minor)/100n).toString()+'.'+
  (BigInt(minor)%100n).toString().padStart(2,'0');
function draftFrom(unit:Unit):Draft{
 return {code:unit.code,label:unit.label,baseUnitsPerUnit:unit.baseUnitsPerUnit,
  retailTaka:taka(unit.retailPriceMinor),wholesaleTaka:unit.wholesalePriceMinor===null?'':taka(unit.wholesalePriceMinor),
  wholesaleMinQuantity:unit.wholesaleMinQuantity??'',parentCode:unit.parentCode??'',
  barcode:unit.barcode??'',active:unit.active,reason:'OWNER_UNIT_CHANGE'};
}
async function request<T>(shopId:string,productId:string,path:string,method='GET',body?:unknown):Promise<T>{
 const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/retail/products/'+encodeURIComponent(productId)+'/selling-units'+path,{
  method,credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1'},
  ...(body===undefined?{}:{body:JSON.stringify(body)})
 });
 const result=await response.json().catch(()=>({message:'Server response unavailable'}));
 if(!response.ok)throw new Error(result.message||result.code||'Unit request failed');
 return result as T;
}
function moneyField(value:string):string{
 // Reuse catalog's exact takaToMinor; avoid browser floating-point pricing snapshots.
 if(!/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,2})?$/.test(value))
  throw new Error('টাকার পরিমাণ ০–২ দশমিক ঘরে দিন');
 const minor=takaToMinor(value);
 if(!Number.isSafeInteger(minor)||minor>10_000_000_000)
  throw new Error('দামের সীমা অতিক্রম করেছে');
 return String(minor);
}
function normalizedBody(draft:Draft){
 if(!/^[1-9][0-9]*$/.test(draft.baseUnitsPerUnit))throw new Error('Conversion factor অবশ্যই ধনাত্মক পূর্ণসংখ্যা');
 if((draft.wholesaleTaka==='')!==(draft.wholesaleMinQuantity===''))
  throw new Error('পাইকারি দাম ও ন্যূনতম পরিমাণ একসঙ্গে দিতে হবে');
 return {
  code:draft.code.trim().toUpperCase(),label:draft.label.trim(),
  baseUnitsPerUnit:draft.baseUnitsPerUnit,
  retailPriceMinor:moneyField(draft.retailTaka),
  wholesalePriceMinor:draft.wholesaleTaka===''?null:moneyField(draft.wholesaleTaka),
  wholesaleMinQuantity:draft.wholesaleMinQuantity.trim()||null,
  parentCode:draft.parentCode||null,barcode:draft.barcode.trim()||null,active:draft.active
 };
}
/** Catalog editor child, not a second checkout. Available only after A00 migration/feature signoff. */
export function ProductSellingUnitsEditor({shopId,productId}:{
 shopId:string;productId:string
}){
 const [units,setUnits]=useState<Unit[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const [selected,setSelected]=useState<Unit|null>(null),[draft,setDraft]=useState<Draft>(empty);
 const [editing,setEditing]=useState(false),[history,setHistory]=useState<PriceEvent[]|null>(null);
 const [historyFor,setHistoryFor]=useState('');
 const reload=useCallback(async()=>{
  const result=await request<{units:Unit[]}>(shopId,productId,'');
  setUnits(result.units);
 },[shopId,productId]);
 useEffect(()=>{
  let current=true;
  setLoading(true);setUnits([]);setEditing(false);setSelected(null);setHistory(null);setError('');setNotice('');
  void request<{units:Unit[]}>(shopId,productId,'').then(result=>{if(current)setUnits(result.units);})
   .catch(e=>{if(current)setError((e as Error).message);})
   .finally(()=>{if(current)setLoading(false);});
  return ()=>{current=false;};
 },[shopId,productId]);
 const parentOptions=useMemo(()=>units.filter(unit=>unit.active&&!unit.isDefault&&unit.id!==selected?.id)
  .concat(units.filter(unit=>unit.isDefault)),[units,selected]);
 function beginCreate(){setEditing(true);setSelected(null);setDraft(empty());setHistory(null);setError('');setNotice('');}
 function beginEdit(unit:Unit){if(unit.isDefault)return;setEditing(true);setSelected(unit);setDraft(draftFrom(unit));setHistory(null);setError('');setNotice('');}
 async function submit(event:React.FormEvent){
  event.preventDefault();if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const input=normalizedBody(draft);
   if(selected){
    await request(shopId,productId,'/'+encodeURIComponent(selected.id),'PATCH',{
     ...input,expectedVersion:selected.version,reason:draft.reason.trim()
    });
   }else await request(shopId,productId,'','POST',input);
   await reload();setEditing(false);setSelected(null);
   setNotice('ইউনিট কনফিগারেশন সেভ হয়েছে। বিলিংয়ে ব্যবহার A00 release approval-এর পরে হবে।');
  }catch(e){setError((e as Error).message);}
  finally{setBusy(false);}
 }
 async function showHistory(unit:Unit){
  setError('');setHistory(null);setHistoryFor(unit.code);
  try{
   const response=await request<{priceHistory:PriceEvent[]}>(shopId,productId,'/'+encodeURIComponent(unit.id)+'/history');
   setHistory(response.priceHistory);
  }catch(e){setError((e as Error).message);}
 }
 return <section className="mus01-editor" aria-label="পণ্য বিক্রয় ইউনিট">
  <div className="mus01-heading"><div><strong>বিক্রয় ইউনিট ও প্যাকের মূল্য</strong>
   <small>প্রতিটি ইউনিট একই পণ্যের মূল স্টকে রূপান্তরিত হবে।</small></div>
   <button className="secondary" type="button" onClick={beginCreate} disabled={loading||busy||units.length>=25}>+ ইউনিট যোগ</button>
  </div>
  {loading&&<p role="status">ইউনিট লোড হচ্ছে…</p>}
  {error&&<p className="alert error" role="alert">{error}</p>}
  {notice&&<p className="alert success" role="status">{notice}</p>}
  {!loading&&<div className="mus01-units">
   {units.map(unit=><div className="mus01-row" key={unit.id}>
    <div><strong>{unit.label}</strong> <small>{unit.code}{unit.isDefault?' · Default':''}{unit.active?'':' · Inactive'}</small>
     <small>১ {unit.code} = {unit.baseUnitsPerUnit} মূল ইউনিট{unit.parentCode?' · '+unit.parentCode+'-এর অংশ':''}</small>
     {unit.barcode&&<small>Barcode: {unit.barcode}</small>}
    </div>
    <div className="mus01-price"><strong>{formatBDT(Number(unit.retailPriceMinor))}</strong>
      {unit.wholesaleAvailable&&<small>পাইকারি {unit.wholesalePriceMinor!==null?formatBDT(Number(unit.wholesalePriceMinor)):'চালু'} · ≥{unit.wholesaleMinQuantity??'—'}</small>}
    </div>
    <div className="mus01-actions">
     {!unit.isDefault&&<button type="button" className="secondary" onClick={()=>beginEdit(unit)} disabled={busy}>এডিট</button>}
     <button type="button" className="text-btn" onClick={()=>void showHistory(unit)} disabled={busy}>মূল্য ইতিহাস</button>
    </div>
   </div>)}
  </div>}
  {history&&<div className="mus01-history"><strong>{historyFor} — অপরিবর্তনীয় মূল্য ইতিহাস</strong>
   {history.length===0?<p>মূল্য পরিবর্তনের রেকর্ড নেই।</p>:<ol>{history.map(event=><li key={event.unit_version}>
    v{event.unit_version} · {formatBDT(Number(event.new_retail_price_minor))} · {new Date(event.recorded_at).toLocaleString('bn-BD')}
   </li>)}</ol>}
   <button type="button" className="secondary" onClick={()=>setHistory(null)}>বন্ধ</button>
  </div>}
  {editing&&<form className="mus01-form" onSubmit={e=>void submit(e)}>
   <strong>{selected?selected.code+' সম্পাদনা':'নতুন বিক্রয় ইউনিট'}</strong>
   <div className="mus01-grid">
    <label>কোড
     <input required maxLength={20} list="mus01-common-unit-codes" value={draft.code} disabled={!!selected} onChange={e=>setDraft(d=>({...d,code:e.target.value.toUpperCase()}))}/>
     <datalist id="mus01-common-unit-codes">{choices.map(code=><option key={code} value={code}/>)}</datalist>
    </label>
    <label>ইউনিটের নাম<input required maxLength={60} value={draft.label} onChange={e=>setDraft(d=>({...d,label:e.target.value}))}/></label>
    <label>১ ইউনিটে মোট মূল ইউনিট<input required inputMode="numeric" value={draft.baseUnitsPerUnit} onChange={e=>setDraft(d=>({...d,baseUnitsPerUnit:e.target.value}))}/></label>
    <label>Parent unit<select value={draft.parentCode} onChange={e=>setDraft(d=>({...d,parentCode:e.target.value}))}>
     <option value="">কোনো parent নেই</option>
     {parentOptions.map(u=><option key={u.id} value={u.code}>{u.label} ({u.code})</option>)}
    </select></label>
    <label>খুচরা দাম (৳)<input required inputMode="decimal" value={draft.retailTaka} onChange={e=>setDraft(d=>({...d,retailTaka:e.target.value}))} placeholder="150.00"/></label>
    <label>পাইকারি দাম (৳, ঐচ্ছিক)<input inputMode="decimal" value={draft.wholesaleTaka} onChange={e=>setDraft(d=>({...d,wholesaleTaka:e.target.value}))}/></label>
    <label>পাইকারি ন্যূনতম পরিমাণ<input inputMode="decimal" value={draft.wholesaleMinQuantity} onChange={e=>setDraft(d=>({...d,wholesaleMinQuantity:e.target.value}))}/></label>
    <label>বারকোড / QR পরিচয়<input maxLength={128} value={draft.barcode} onChange={e=>setDraft(d=>({...d,barcode:e.target.value}))}/></label>
   </div>
   <label className="mus01-toggle"><input type="checkbox" checked={draft.active} onChange={e=>setDraft(d=>({...d,active:e.target.checked}))}/> ইউনিট সক্রিয়</label>
   {selected&&<label>পরিবর্তনের কারণ<input required minLength={3} maxLength={240} value={draft.reason} onChange={e=>setDraft(d=>({...d,reason:e.target.value}))}/></label>}
   <div className="mus01-form-actions"><button type="submit" className="primary" disabled={busy}>{busy?'সেভ হচ্ছে…':'সেভ করুন'}</button>
    <button type="button" className="secondary" onClick={()=>{setEditing(false);setError('');}} disabled={busy}>বাতিল</button></div>
  </form>}
 {import.meta.env.VITE_ENABLE_MUS03_PHYSICAL_PACKS==='true'&&!loading&&
   <PhysicalPackPanel shopId={shopId} productId={productId} units={units}/>}
 </section>;
}
