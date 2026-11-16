import React,{useEffect,useState} from 'react';

type Unit={id:string;label:string;code:string;baseUnitsPerUnit:string;active:boolean};
type Allocation={selling_unit_id:string;factor:string;sealed:string;loose:string;
  enabled:boolean;revision:string;updated_at:string};
type Snapshot={productId:string;physicalBaseUnits:string;reservedBaseUnits:string;
  trackStock:boolean;allocation:Allocation|null};
type Event={id:string;kind:string;pack_count:string;reason:string;created_at:string};
type Kind='OPEN'|'REPACK'|'PACKAGING_DAMAGED'|'DAMAGE_STOCK'|'EXPIRE'|'REVERSE';
const positive=(x:string)=>/^[1-9][0-9]{0,8}$/.test(x);
async function request<T>(path:string,method='GET',body?:unknown,key?:string):Promise<T>{
  const response=await fetch(path,{
    method,credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',
      ...(key?{'idempotency-key':key}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>({code:'INVALID_RESPONSE'}));
  if(!response.ok)throw Error(data.message||data.code||'Pack request failed');
  return data as T;
}
export function PhysicalPackPanel({shopId,productId,units}:{
  shopId:string;productId:string;units:Unit[]
}){
  const [state,setState]=useState<Snapshot|null>(null);
  const [events,setEvents]=useState<Event[]>([]);
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [selected,setSelected]=useState(''),[sealed,setSealed]=useState('0');
  const [kind,setKind]=useState<Kind>('OPEN'),[quantity,setQuantity]=useState('1');
  const [reason,setReason]=useState(''),[reverseEvent,setReverseEvent]=useState('');
  const root='/api/shops/'+encodeURIComponent(shopId)+'/products/'+encodeURIComponent(productId)+'/physical-packs';
  async function reload(){
    const [data,history]=await Promise.all([
      request<Snapshot>(root),
      request<{events:Event[]}>(root+'/events')
    ]);
    setState(data);setEvents(history.events);
  }
  useEffect(()=>{
    let valid=true;
    setState(null);setEvents([]);setLoading(true);setError('');setNotice('');
    void Promise.all([request<Snapshot>(root),request<{events:Event[]}>(root+'/events')])
      .then(([data,history])=>{if(valid){setState(data);setEvents(history.events);}})
      .catch(e=>{if(valid)setError((e as Error).message);})
      .finally(()=>{if(valid)setLoading(false);});
    return ()=>{valid=false;};
  },[root]);
  const available=units.filter(unit=>unit.active&&BigInt(unit.baseUnitsPerUnit)>1n);
  async function enable(event:React.FormEvent){
    event.preventDefault();
    if(busy||!selected||!/^(0|[1-9][0-9]{0,8})$/.test(sealed)||reason.trim().length<8)
      return setError('Box unit, sealed count ও কারণ দিন');
    setBusy(true);setError('');setNotice('');
    try{
      await request(root,'PUT',{sellingUnitId:selected,sealedPackCount:sealed,reason:reason.trim()});
      await reload();setNotice('সিল করা ও খোলা স্টকের হিসাব চালু হয়েছে। মোট stock অপরিবর্তিত।');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function operate(event:React.FormEvent){
    event.preventDefault();
    if(busy||!positive(quantity)||reason.trim().length<8)
      return setError('সঠিক পরিমাণ ও কারণ দিন');
    if(kind==='REVERSE'&&!reverseEvent)return setError('আগের Open/Repack event নির্বাচন করুন');
    setBusy(true);setError('');setNotice('');
    try{
      await request(root+'/operations','POST',{
        kind,packCount:quantity,reason:reason.trim(),
        ...(kind==='REVERSE'?{originalEventId:reverseEvent}:{})
      },crypto.randomUUID());
      await reload();setNotice('একই stock ledger-এ operation সংরক্ষিত হয়েছে।');
      setQuantity('1');setReason('');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <section className="mus03-pack-panel" aria-label="সিল করা প্যাক ও খোলা স্টক">
    <h3>Physical Pack — Box Open / Repack</h3>
    <p>এটি optional। আলাদা স্টক তৈরি হয় না। Reservation থাকলে প্যাক পরিবর্তন বন্ধ থাকবে।</p>
    {loading&&<p role="status">প্যাকের তথ্য লোড হচ্ছে…</p>}
    {error&&<p className="alert error" role="alert">{error}</p>}
    {notice&&<p className="alert success" role="status">{notice}</p>}
    {state&&!loading&&!state.allocation&&<form className="mus01-form" onSubmit={e=>void enable(e)}>
      <strong>এই পণ্যে sealed/loose tracking চালু করুন</strong>
      <label>প্যাক unit<select value={selected} onChange={e=>setSelected(e.target.value)} required>
        <option value="">Box/Carton নির্বাচন করুন</option>
        {available.map(unit=><option key={unit.id} value={unit.id}>
          {unit.label} (১={unit.baseUnitsPerUnit} base units)
        </option>)}
      </select></label>
      <label>সিল করা প্যাকের সংখ্যা<input inputMode="numeric" value={sealed}
        onChange={e=>setSealed(e.target.value)} required/></label>
      <p>বর্তমান physical stock: {state.physicalBaseUnits}; reserved: {state.reservedBaseUnits}।
        বাকি পরিমাণ loose ধরা হবে।</p>
      <label>কারণ<input required minLength={8} maxLength={240} value={reason}
        onChange={e=>setReason(e.target.value)}/></label>
      <button className="primary" disabled={busy||state.reservedBaseUnits!=='0'||!state.trackStock}>
        {busy?'সেভ হচ্ছে…':'প্যাক হিসাব চালু করুন'}</button>
    </form>}
    {state?.allocation&&<div className="mus03-pack-status">
      <p><strong>Sealed:</strong> {state.allocation.sealed} প্যাক ·
         <strong> Loose:</strong> {state.allocation.loose} base units ·
         <strong> Physical:</strong> {state.physicalBaseUnits} base units</p>
      <p><small>Reserved: {state.reservedBaseUnits} · Revision {state.allocation.revision}</small></p>
      <form className="mus01-form" onSubmit={e=>void operate(e)}>
        <label>কাজ<select value={kind} onChange={e=>{setKind(e.target.value as Kind);setReverseEvent('');}}>
          <option value="OPEN">Box খুলুন</option>
          <option value="REPACK">Loose থেকে Repack</option>
          <option value="PACKAGING_DAMAGED">প্যাকেট নষ্ট, পণ্য ঠিক আছে</option>
          <option value="DAMAGE_STOCK">পণ্য ক্ষতিগ্রস্ত — stock বাদ</option>
          <option value="EXPIRE">মেয়াদোত্তীর্ণ — stock বাদ</option>
          <option value="REVERSE">পূর্বের Open/Repack প্রত্যাবর্তন</option>
        </select></label>
        <label>প্যাকের সংখ্যা<input value={quantity} inputMode="numeric" required
          onChange={e=>setQuantity(e.target.value)}/></label>
        {kind==='REVERSE'&&<label>পূর্বের event<select value={reverseEvent} required
          onChange={e=>setReverseEvent(e.target.value)}>
          <option value="">নির্বাচন করুন</option>
          {events.filter(x=>x.kind==='OPEN'||x.kind==='REPACK').map(event=>
            <option key={event.id} value={event.id}>{event.kind} · {event.pack_count} · {new Date(event.created_at).toLocaleString()}</option>)}
        </select></label>}
        <label>কারণ<input minLength={8} maxLength={240} required value={reason}
          onChange={e=>setReason(e.target.value)}/></label>
        {state.reservedBaseUnits!=='0'&&<p role="status">
          Reserved goods থাকায় আগে reservation নিষ্পত্তি করুন।</p>}
        <button className="primary" disabled={busy||state.reservedBaseUnits!=='0'}>
          {busy?'সেভ হচ্ছে…':'Operation সেভ করুন'}</button>
      </form>
      {events.length>0&&<details><summary>প্যাকের Audit History</summary>
        <ol>{events.slice(0,20).map(e=><li key={e.id}>
          {e.kind} · {e.pack_count} · {e.reason} · {new Date(e.created_at).toLocaleString()}
        </li>)}</ol>
      </details>}
    </div>}
  </section>;
}
