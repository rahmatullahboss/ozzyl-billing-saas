import React,{useEffect,useRef,useState} from 'react';
import {useLanguage} from '../i18n.js';
import type {PackContainer,PackPiece,SerialPackSnapshot} from '../../shared/serial-physical-pack-plan.js';

type Unit={id:string;label:string;code:string;baseUnitsPerUnit:string;active:boolean};
type Allocation={selling_unit_id:string;factor:string;sealed:string;loose:string;
  enabled:boolean;revision:string;updated_at:string};
type SerialLocation={id:string;name:string;code:string};
type SerialHistory={id:string;kind:string;recordedAt:string;affectedContainerIds:string[];affectedUnitIds:string[]};
type SerialPackRead={locations:SerialLocation[];snapshot:SerialPackSnapshot|null;history:SerialHistory[];availableUnitIds?:string[]};
type Snapshot={productId:string;physicalBaseUnits:string;reservedBaseUnits:string;
  trackStock:boolean;allocation:Allocation|null;serialPack?:SerialPackRead|null};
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
  if(!response.ok)throw Object.assign(Error(data.message||data.code||'Pack request failed'),{status:response.status});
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
    {state?.serialPack&&<SerialPackLocationPanel key={root} root={root} locations={state.serialPack.locations} legacyConflict={state.allocation?.enabled===true}/>}
    {state&&!state.serialPack&&!loading&&!state.allocation&&<form className="mus01-form" onSubmit={e=>void enable(e)}>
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
    {state?.allocation&&!state.serialPack&&<div className="mus03-pack-status">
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

type ExactKind='OPEN_CARTON'|'OPEN_BOX'|'REPACK_BOX'|'REPACK_CARTON';
const sameLot=(a:PackContainer|PackPiece,b:PackContainer)=>a.receiptLineId===b.receiptLineId&&
  a.locationId===b.locationId&&a.batchKey===b.batchKey&&a.expiryDate===b.expiryDate;
function SerialPackLocationPanel({root,locations,legacyConflict}:{root:string;locations:SerialLocation[];legacyConflict:boolean}){
  const {language}=useLanguage(),bn=language==='bn';
  const t=(a:string,b:string)=>bn?a:b;
  const [location,setLocation]=useState(''),[data,setData]=useState<SerialPackRead|null>(null);
  const [containerId,setContainerId]=useState(''),[selected,setSelected]=useState<string[]>([]);
  const [reason,setReason]=useState(''),[filter,setFilter]=useState('');
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const lock=useRef(false),pending=useRef<{key:string;body:object}|null>(null);
  const [uncertain,setUncertain]=useState(false);
  async function read(id:string){
    const result=await request<Snapshot>(root+'?locationId='+encodeURIComponent(id));
    if(!result.serialPack?.snapshot)throw Error('Serial pack snapshot unavailable');
    return result.serialPack;
  }
  useEffect(()=>{
    let alive=true;
    setData(null);setContainerId('');setSelected([]);setError('');setNotice('');setFilter('');
    if(!location)return;
    setLoading(true);
    void read(location).then(r=>{if(alive)setData(r);})
      .catch(e=>{if(alive)setError((e as Error).message);})
      .finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;};
  },[root,location]);
  const snapshot=data?.snapshot;
  const target=snapshot?.containers.find(c=>c.id===containerId);
  const kind:ExactKind|null=!target?null:target.kind==='CARTON'
    ?target.state==='SEALED'?'OPEN_CARTON':'REPACK_CARTON'
    :target.state==='SEALED'?'OPEN_BOX':'REPACK_BOX';
  // Older server responses lack current custody proof; fail closed for operations.
  const custodyReady=Array.isArray(data?.availableUnitIds);
  const availableIds=new Set(data?.availableUnitIds??[]);
  const currentlyAvailable=(p:PackPiece)=>p.state==='AVAILABLE'&&availableIds.has(p.unitId);
  const pieces=kind==='REPACK_BOX'&&target?snapshot?.pieces.filter(p=>currentlyAvailable(p)&&!p.boxId&&sameLot(p,target))??[]:[];
  // Historical sealed packs retain membership, but must not be offered as operable stock.
  function sealedMembersAvailable(c:PackContainer):boolean{
    if(!snapshot||c.state!=='SEALED')return false;
    const members=c.kind==='BOX'?snapshot.pieces.filter(p=>p.boxId===c.id):null;
    if(members)return members.length===c.capacity&&members.every(currentlyAvailable);
    const children=snapshot.containers.filter(b=>b.parentCartonId===c.id);
    return children.length===c.capacity&&children.every(b=>b.kind==='BOX'&&sealedMembersAvailable(b));
  }
  const boxes=kind==='REPACK_CARTON'&&target?snapshot?.containers.filter(c=>c.kind==='BOX'&&!c.parentCartonId&&sameLot(c,target)&&sealedMembersAvailable(c))??[]:[];
  const repack=kind==='REPACK_BOX'||kind==='REPACK_CARTON';
  const inaccessible=target?.kind==='BOX'&&target.parentCartonId!==null;
  const terminalOrUnavailable=!!target&&target.state==='SEALED'&&!sealedMembersAvailable(target);
  const eligibleIds=kind==='REPACK_BOX'?pieces.map(p=>p.unitId):boxes.map(b=>b.id);
  const canSubmit=custodyReady&&!!target&&!!kind&&!inaccessible&&!terminalOrUnavailable&&!legacyConflict&&(!repack||(selected.length===target.capacity&&selected.every(id=>eligibleIds.includes(id))))&&reason.trim().length>=8;
  function toggle(id:string,checked:boolean){setSelected(prev=>checked?[...new Set([...prev,id])]:prev.filter(x=>x!==id));}
  async function operate(e:React.FormEvent){
    e.preventDefault();
    if(lock.current||legacyConflict||(!pending.current&&!canSubmit))return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try{
      if(!pending.current){
        const body={locationId:location,containerId,kind,reason:reason.trim(),
          ...(kind==='REPACK_BOX'?{unitIds:selected}:kind==='REPACK_CARTON'?{boxIds:selected}:{})};
        pending.current={key:crypto.randomUUID(),body};
      }
      await request(root+'/operations','POST',pending.current.body,pending.current.key);
      pending.current=null;setUncertain(false);
      setData(await read(location));setSelected([]);setReason('');
      setNotice(t('প্যাক অপারেশন সংরক্ষিত হয়েছে। মোট স্টক অপরিবর্তিত।','Pack operation saved. Total stock unchanged.'));
    }catch(e){
      const status=(e as {status?:number}).status;
      if(status&&status>=400&&status<500&&status!==408&&status!==429)pending.current=null;
      setUncertain(!!pending.current);setError((e as Error).message);
    }finally{lock.current=false;setBusy(false);}
  }
  const disabled=busy||uncertain;
  const term=filter.trim().toUpperCase();
  return <div className="mus03-pack-status">
    <h4>{t('সিরিয়াল-ভিত্তিক কার্টন / বক্স','Serial-tracked carton / box')}</h4>
    {legacyConflict&&<p role="alert">{t('পুরোনো aggregate allocation-এর reconciliation প্রয়োজন। অপারেশন বন্ধ।','Legacy aggregate allocation requires reconciliation. Operations blocked.')}</p>}
    <label>{t('লোকেশন','Location')}<select value={location} disabled={disabled} onChange={e=>setLocation(e.target.value)}>
      <option value="">{t('লোকেশন নির্বাচন করুন','Select location')}</option>
      {locations.map(l=><option key={l.id} value={l.id}>{l.name} · {l.code}</option>)}
    </select></label>
    {loading&&<p role="status">{t('লোড হচ্ছে…','Loading…')}</p>}
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success">{notice}</p>}
    {snapshot&&<>
      {!custodyReady&&<p role="alert">{t('বর্তমান লোকেশন হেফাজতের প্রমাণ অনুপলব্ধ। অপারেশন বন্ধ।','Current location custody evidence unavailable. Operations blocked.')}</p>}
      <p>{t('এই লোকেশনের নথিভুক্ত সিরিয়াল','Recorded serials at this location')}: {snapshot.pieces.length} · {t('খোলা ও বিক্রয়যোগ্য','Loose available')}: {custodyReady?snapshot.pieces.filter(p=>!p.boxId&&currentlyAvailable(p)).length:'—'}</p>
      <form className="mus01-form" onSubmit={e=>void operate(e)}>
        <label>{t('প্যাক নির্বাচন করুন','Select physical pack')}
          <select required disabled={disabled} value={containerId} onChange={e=>{setContainerId(e.target.value);setSelected([]);setFilter('');}}>
            <option value="">{t('প্যাক বেছে নিন','Choose pack')}</option>
            {snapshot.containers.map(c=><option key={c.id} value={c.id} disabled={c.state==='SEALED'&&!sealedMembersAvailable(c)}>{c.kind} · {c.state} · {c.capacity} · {c.id.slice(0,8)}{c.state==='SEALED'&&!sealedMembersAvailable(c)?' · '+t('অপারেশন অনুপলব্ধ','Operation unavailable'):''}</option>)}
          </select>
        </label>
        {target&&<p><small>{target.id} · {target.batchKey||'—'} · {target.expiryDate||'—'}</small></p>}
        {inaccessible&&<p role="status">{t('আগে parent carton খুলুন।','Open the parent carton first.')}</p>}
        {repack&&target&&<fieldset disabled={disabled||!!inaccessible||legacyConflict}>
          <legend>{t('সঠিক একই উৎসের সদস্য নির্বাচন করুন','Select exact eligible members from the same source')} ({selected.length}/{target.capacity})</legend>
          <label>{t('সিরিয়াল বা প্যাক ID খুঁজুন','Find serial or pack ID')}<input value={filter} onChange={e=>setFilter(e.target.value)}/></label>
          {pieces.filter(p=>!term||p.serialKey.toUpperCase().includes(term)||selected.includes(p.unitId)).map(p=><label key={p.unitId}>
            <input type="checkbox" checked={selected.includes(p.unitId)} disabled={!selected.includes(p.unitId)&&selected.length>=target.capacity}
              onChange={e=>toggle(p.unitId,e.target.checked)}/>{p.serialKey}</label>)}
          {boxes.filter(c=>!term||c.id.toUpperCase().includes(term)||selected.includes(c.id)).map(c=><label key={c.id}>
            <input type="checkbox" checked={selected.includes(c.id)} disabled={!selected.includes(c.id)&&selected.length>=target.capacity}
              onChange={e=>toggle(c.id,e.target.checked)}/>{c.id} · {c.capacity}</label>)}
        </fieldset>}
        <label>{t('কারণ','Reason')}<input disabled={disabled} minLength={8} maxLength={240} required value={reason} onChange={e=>setReason(e.target.value)}/></label>
        <button className="primary" disabled={busy||(!uncertain&&!canSubmit)}>{busy?t('সেভ হচ্ছে…','Saving…'):uncertain?t('একই অনুরোধ পুনরায় যাচাই','Retry same request'):kind??t('প্যাক নির্বাচন করুন','Select pack')}</button>
      </form>
      <details><summary>{t('সিরিয়াল সদস্য ও অবস্থা','Serial members and states')}</summary>
        <ul>{snapshot.pieces.map(p=><li key={p.unitId}>{p.serialKey} · {p.state}{p.state==='AVAILABLE'&&!currentlyAvailable(p)?' · '+t('বর্তমান লোকেশনে অনুপলব্ধ','Unavailable at this location'):''} · {p.boxId?'Box '+p.boxId.slice(0,8):'Loose'}</li>)}</ul>
      </details>
      <details><summary>{t('অপরিবর্তনীয় প্যাক ইতিহাস','Immutable pack history')}</summary>
        <ol>{data?.history.map(h=><li key={h.id}>{h.kind} · {h.affectedUnitIds.length} PCS · {new Date(h.recordedAt).toLocaleString()} · {h.id.slice(0,8)}</li>)}</ol>
      </details>
    </>}
  </div>;
}
