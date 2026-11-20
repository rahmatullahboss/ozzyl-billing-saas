import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Barcode,RefreshCw} from 'lucide-react';
import './serial-selection.css';
import {serialPieceCountForUi} from './serial-physical-quantity.js';

type SerialOption={id:string;serialNumber:string};
type Reply={tracked:boolean;units:SerialOption[]};
/** Shared React + Capacitor WebView exact-unit chooser.
 * Server tenant authorization and the original PG transaction are final.
 * Barcode/HID scanners may paste/type an actual serial into the field.
 */
export function SerialSelection({shopId,productId,invoiceLineId,sourceLocationId,state='AVAILABLE',
  quantity,sellingFactor='1',value,onChange,disabled=false,label}:{
  shopId:string;productId:string;invoiceLineId?:string;sourceLocationId?:string;
  state?:'AVAILABLE'|'ALLOCATED'|'DELIVERED';
  quantity:string;sellingFactor?:string;value:string[];onChange:(serials:string[])=>void;
  disabled?:boolean;label?:string
}){
  const [tracked,setTracked]=useState(false);
  const [units,setUnits]=useState<SerialOption[]>([]);
  const [loading,setLoading]=useState(false),[error,setError]=useState('');
  const [typed,setTyped]=useState('');
  const requestId=useRef(0);
  const endpoint=useMemo(()=>{
    const p=new URLSearchParams({productId,state});
    if(invoiceLineId)p.set('invoiceLineId',invoiceLineId);
    if(sourceLocationId&&state==='AVAILABLE')p.set('sourceLocationId',sourceLocationId);
    return '/api/shops/'+encodeURIComponent(shopId)+'/warranty/serial-options?'+p.toString();
  },[shopId,productId,invoiceLineId,sourceLocationId,state]);
  async function load(){
    const turn=++requestId.current;
    setLoading(true);setError('');
    try{
      const response=await fetch(endpoint,{credentials:'same-origin',
        headers:{'x-ozzyl-client':'1','cache-control':'no-cache'}});
      if(!response.ok)throw Error('Serial inventory unavailable ('+response.status+')');
      const data=await response.json() as Reply;
      if(turn===requestId.current){setTracked(data.tracked);setUnits(data.units);}
    }catch(e){
      if(turn===requestId.current){setTracked(false);setUnits([]);setError((e as Error).message);}
    }finally{if(turn===requestId.current)setLoading(false);}
  }
  useEffect(()=>{setTracked(false);setUnits([]);setTyped('');void load();
    return()=>{++requestId.current;};
  },[endpoint]);
  if(!tracked&&!error&&!loading)return null;
  const physicalCount=serialPieceCountForUi(quantity,sellingFactor);
  const expected=physicalCount??0;
  const validQty=physicalCount!==null;
  const selected=new Set(value.map(s=>s.toUpperCase().trim()));
  const found=(typed.trim()?units.find(u=>u.serialNumber.toUpperCase()===typed.trim().toUpperCase()):undefined);
  function add(serial:string){
    if(disabled||!validQty||selected.has(serial.toUpperCase())||value.length>=expected)return;
    onChange([...value,serial]);setTyped('');
  }
  function remove(serial:string){if(!disabled)onChange(value.filter(s=>s.toUpperCase()!==serial.toUpperCase()));}
  return <div className="serial-picker" data-testid="serial-unit-selector">
    <div className="serial-picker-head"><strong><Barcode size={16}/>{label||'Serial / IMEI'}</strong>
      <button className="secondary" type="button" disabled={loading||disabled} onClick={()=>void load()}>
        <RefreshCw size={14}/> Refresh
      </button></div>
    {loading&&<small role="status">Loading serial inventory…</small>}
    {error&&<p role="alert">{error} — checkout will remain blocked for tracked goods.</p>}
    {tracked&&<>
      <p className="serial-picker-status" role="status">
        {value.length}/{validQty?expected:'?'} selected · {state==='AVAILABLE'?'Available':'Original invoice'} serials
        {!validQty&&' · Exact physical piece count unavailable'}
      </p>
      <div className="serial-picker-entry">
        <input type="text" autoComplete="off" spellCheck={false} inputMode="text"
          placeholder="Scan or enter exact IMEI / serial" value={typed}
          aria-label="Scan or type serial IMEI" disabled={disabled||!validQty}
          onChange={e=>setTyped(e.target.value)} onKeyDown={e=>{
            if(e.key==='Enter'){e.preventDefault();if(found)add(found.serialNumber);}
          }}/>
        <button type="button" disabled={disabled||!found||!validQty||value.length>=expected}
          onClick={()=>{if(found)add(found.serialNumber);}}>Add</button>
      </div>
      {typed.trim()&&!found&&<small>Serial does not belong to this shop/product and required state.</small>}
      <div className="serial-picker-units">
        {units.map(u=><label key={u.id}><input type="checkbox" disabled={disabled||(!selected.has(u.serialNumber.toUpperCase())&&value.length>=expected)}
          checked={selected.has(u.serialNumber.toUpperCase())}
          onChange={e=>e.target.checked?add(u.serialNumber):remove(u.serialNumber)}/><code>{u.serialNumber}</code></label>)}
      </div>
      {units.length===0&&!loading&&<p role="status">No eligible serial units.</p>}
    </>}
  </div>;
}
