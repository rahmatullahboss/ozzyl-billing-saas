import React,{useCallback,useEffect,useState}from'react';
import './restaurant-owner-settings.css';
type Floor={id:string;name:string;active:boolean;sortOrder:number};
type Table={id:string;floorId:string;name:string;seats:number;active:boolean;status:string};
type FloorResponse={floors:Floor[];tables:Table[]};
const isResponse=(v:unknown):v is FloorResponse=>{
 if(!v||typeof v!=='object')return false;
 const d=v as Record<string,unknown>;
 return Array.isArray(d.floors)&&Array.isArray(d.tables)&&d.floors.every(x=>x&&typeof x.id==='string'&&typeof x.name==='string')&&d.tables.every(x=>x&&typeof x.id==='string'&&typeof x.floorId==='string');
};
export function RestaurantFloorTablePanel({shopId,owner,onChanged}:{shopId:string;owner:boolean;onChanged?:()=>void}){
 const base='/api/shops/'+encodeURIComponent(shopId)+'/restaurant';
 const [floors,setFloors]=useState<Floor[]>([]),[tables,setTables]=useState<Table[]>([]);
 const [floorId,setFloorId]=useState(''),[floorName,setFloorName]=useState('');
 const [tableName,setTableName]=useState(''),[seats,setSeats]=useState('4');
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const load=useCallback(async(signal?:AbortSignal)=>{
  const r=await fetch(base+'/floors',{credentials:'same-origin',cache:'no-store',redirect:'error',signal,
   headers:{Accept:'application/json','x-ozzyl-client':'1'}});
  if(!r.ok)throw Error('FLOOR_HTTP_'+r.status);
  const value:unknown=await r.json();if(!isResponse(value))throw Error('FLOOR_INVALID_RESPONSE');
  if(signal?.aborted)return;
  setFloors(value.floors);setTables(value.tables);
  setFloorId(current=>value.floors.some(x=>x.id===current&&x.active)?current:value.floors.find(x=>x.active)?.id??'');
 },[base]);
 useEffect(()=>{
  const ctrl=new AbortController();
  setLoading(true);setError('');setNotice('');setFloors([]);setTables([]);
  void load(ctrl.signal).catch(()=>{if(!ctrl.signal.aborted)setError('ফ্লোর/টেবিল তালিকা পাওয়া যায়নি।')})
   .finally(()=>{if(!ctrl.signal.aborted)setLoading(false)});
  return()=>ctrl.abort();
 },[load]);
 async function create(path:string,payload:unknown,onSuccess:()=>void){
  if(!owner||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const r=await fetch(base+path,{method:'POST',credentials:'same-origin',redirect:'error',
    headers:{'content-type':'application/json','x-ozzyl-client':'1'},body:JSON.stringify(payload)});
   if(!r.ok)throw Error('FLOOR_WRITE_FAILED_'+r.status);
   onSuccess();await load();onChanged?.();setNotice('ফ্লোর/টেবিল সংরক্ষিত হয়েছে।');
  }catch{setError('সংরক্ষণ নিশ্চিত হয়নি। Refresh করে যাচাই করুন।')}
  finally{setBusy(false)}
 }
 const activeFloors=floors.filter(f=>f.active),activeTables=tables.filter(t=>t.active&&activeFloors.some(f=>f.id===t.floorId));
 return <section className="panel restaurant-layout-panel" aria-label="Restaurant floor and table setup">
  <div className="account-settings-section-head"><div><h2>ফ্লোর ও টেবিল</h2><p>সক্রিয় টেবিল নির্বাচন করেই Restaurant টিকিট তৈরি হবে।</p></div>
   <button type="button" className="btn-secondary" disabled={busy||loading} onClick={()=>void load().catch(()=>setError('Reload ব্যর্থ'))}>Refresh</button></div>
  {loading&&<p role="status">টেবিল লোড হচ্ছে…</p>}
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {!loading&&<div className="restaurant-floor-grid">
   {activeFloors.map(f=><div className="restaurant-floor-card" key={f.id}>
    <strong>{f.name}</strong><small>{activeTables.filter(t=>t.floorId===f.id).length} টেবিল</small>
    <div className="restaurant-table-chips">{activeTables.filter(t=>t.floorId===f.id).map(t=>
     <span key={t.id}>{t.name} · {t.seats} seats · {t.status}</span>)}</div>
   </div>)}
   {!activeFloors.length&&<p>এখনো কোনো সক্রিয় ফ্লোর নেই। মালিক প্রথমে একটি ফ্লোর যোগ করুন।</p>}
  </div>}
  {owner&&<div className="restaurant-setup-controls">
   <div><label>নতুন ফ্লোরের নাম<input value={floorName} maxLength={80} onChange={e=>setFloorName(e.target.value)} placeholder="Ground floor"/></label>
    <button type="button" disabled={busy||floorName.trim().length<1} onClick={()=>void create('/floors',{name:floorName.trim()},()=>setFloorName(''))}>ফ্লোর যোগ করুন</button>
   </div>
   <div><label>ফ্লোর নির্বাচন<select value={floorId} onChange={e=>setFloorId(e.target.value)}>
    {activeFloors.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    <label>টেবিলের নাম<input value={tableName} maxLength={80} placeholder="Table 1" onChange={e=>setTableName(e.target.value)}/></label>
    <label>আসন<input type="number" min={1} max={200} value={seats} onChange={e=>setSeats(e.target.value)}/></label>
    <button type="button" disabled={busy||!floorId||!tableName.trim()||!Number.isInteger(Number(seats))||Number(seats)<1||Number(seats)>200}
     onClick={()=>void create('/floors/'+encodeURIComponent(floorId)+'/tables',{name:tableName.trim(),seats:Number(seats)},()=>setTableName(''))}>টেবিল যোগ করুন</button>
   </div>
  </div>}
 </section>;
}
