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
  quantity,sellingFactor='1',value,onChange,disabled=false,label,packSellingUnitId,packInvoice=false}:{
  shopId:string;productId:string;invoiceLineId?:string;sourceLocationId?:string;
  state?:'AVAILABLE'|'ALLOCATED'|'DELIVERED';
  quantity:string;sellingFactor?:string;value:string[];onChange:(serials:string[])=>void;
  disabled?:boolean;label?:string;packSellingUnitId?:string;packInvoice?:boolean
}){
  const [tracked,setTracked]=useState(false);
  const [units,setUnits]=useState<SerialOption[]>([]);
  const [loading,setLoading]=useState(false),[error,setError]=useState('');
  const [typed,setTyped]=useState('');
  const [scanPending,setScanPending]=useState(false),[scanError,setScanError]=useState('');
  const requestId=useRef(0),scanId=useRef(0);
  const previousEndpoint=useRef<string|undefined>(undefined);
  const packMode=Boolean(packSellingUnitId||packInvoice);
  const endpoint=useMemo(()=>{
    if(packMode){
      const p=new URLSearchParams();
      if(packInvoice&&invoiceLineId){p.set('invoiceLineId',invoiceLineId);p.set('state',state);}
      else {if(sourceLocationId)p.set('locationId',sourceLocationId);if(packSellingUnitId)p.set('sellingUnitId',packSellingUnitId);}
      return '/api/shops/'+encodeURIComponent(shopId)+'/products/'+encodeURIComponent(productId)+'/physical-packs/sale-options?'+p;
    }
    const p=new URLSearchParams({productId,state});
    if(invoiceLineId)p.set('invoiceLineId',invoiceLineId);
    if(sourceLocationId&&state==='AVAILABLE')p.set('sourceLocationId',sourceLocationId);
    return '/api/shops/'+encodeURIComponent(shopId)+'/warranty/serial-options?'+p.toString();
  },[shopId,productId,invoiceLineId,sourceLocationId,state,packMode,packInvoice,packSellingUnitId]);
  async function load(){
    ++scanId.current;setScanPending(false);setScanError('');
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
  useEffect(()=>{
    if(previousEndpoint.current&&previousEndpoint.current!==endpoint&&!disabled)onChange([]);
    previousEndpoint.current=endpoint;setTracked(false);setUnits([]);setTyped('');void load();
    return()=>{++requestId.current;++scanId.current;};
  },[endpoint]);
  const physicalCount=serialPieceCountForUi(quantity,packMode?'1':sellingFactor);
  const expected=physicalCount??0;
  const validQty=physicalCount!==null;
  const selected=new Set(value.map(s=>s.toUpperCase().trim()));
  const found=(typed.trim()?units.find(u=>u.serialNumber.toUpperCase()===typed.trim().toUpperCase()):undefined);
  // Keep controlled selection current while an exact-scan request is in flight.
  const latest=useRef({endpoint,disabled,expected,validQty,value,onChange});
  latest.current={endpoint,disabled,expected,validQty,value,onChange};
  const canScan=!disabled&&!loading&&!scanPending&&validQty&&value.length<expected
    &&typed.trim().length>=4&&typed.trim().length<=120&&!selected.has(typed.trim().toUpperCase());
  function add(serial:string){
    if(disabled||loading||scanPending||!validQty||selected.has(serial.toUpperCase())||value.length>=expected)return;
    onChange([...value,serial]);setTyped('');setScanError('');
  }
  function remove(serial:string){if(!disabled&&!scanPending)onChange(value.filter(s=>s.toUpperCase()!==serial.toUpperCase()));}
  async function scan(){
    if(!canScan)return;
    if(found){add(found.serialNumber);return;}
    const turn=++scanId.current,requested=typed.trim();
    setScanPending(true);setScanError('');
    try{
      const p=new URLSearchParams({serialNumber:requested});
      const response=await fetch(endpoint+'&'+p.toString(),{credentials:'same-origin',
        headers:{'x-ozzyl-client':'1','cache-control':'no-cache'}});
      if(!response.ok)throw Error('Serial inventory unavailable ('+response.status+')');
      const data=await response.json() as Reply;
      if(turn!==scanId.current||latest.current.endpoint!==endpoint)return;
      const match=data.tracked&&data.units.length===1&&data.units[0].serialNumber.toUpperCase()===requested.toUpperCase()
        ?data.units[0]:undefined;
      if(!match){setScanError('Serial does not belong to this shop/product and required state or location.');return;}
      const current=latest.current;
      if(current.disabled||!current.validQty||current.value.length>=current.expected||
        current.value.some(s=>s.trim().toUpperCase()===match.serialNumber.toUpperCase()))return;
      setUnits(prev=>prev.some(u=>u.id===match.id)?prev:[...prev,match]);
      current.onChange([...current.value,match.serialNumber]);setTyped('');
    }catch(e){if(turn===scanId.current)setScanError((e as Error).message);}
    finally{if(turn===scanId.current)setScanPending(false);}
  }
  if(!tracked&&!error&&!loading)return null;
  const absentSelected=value.filter(s=>!units.some(u=>u.serialNumber.toUpperCase()===s.trim().toUpperCase()));
  return <div className="serial-picker" data-testid="serial-unit-selector">
    <div className="serial-picker-head"><strong><Barcode size={16}/>{label||(packMode?'Exact sealed Box / Carton':'Serial / IMEI')}</strong>
      <button className="secondary" type="button" disabled={loading||disabled} onClick={()=>void load()}>
        <RefreshCw size={14}/> Refresh
      </button></div>
    {loading&&<small role="status">Loading serial inventory…</small>}
    {error&&<p role="alert">{error} — checkout will remain blocked for tracked goods.</p>}
    {tracked&&<>
      <p className="serial-picker-status" role="status">
        {value.length}/{validQty?expected:'?'} selected · {state==='AVAILABLE'?'Available':'Original invoice'} {packMode?'packs':'serials'}
        {!validQty&&' · Exact physical piece count unavailable'}
      </p>
      <div className="serial-picker-entry">
        <input type="text" autoComplete="off" spellCheck={false} inputMode="text"
          placeholder={packMode?"Scan exact physical pack ID":"Scan or enter exact IMEI / serial"} value={typed}
          aria-label={packMode?"Scan physical pack ID":"Scan or type serial IMEI"} disabled={disabled||loading||scanPending||!validQty}
          onChange={e=>{setTyped(e.target.value);setScanError('');}} onKeyDown={e=>{
            if(e.key==='Enter'){e.preventDefault();void scan();}
          }}/>
        <button type="button" disabled={!canScan}
          onClick={()=>void scan()}>Add</button>
      </div>
      {scanPending&&<small role="status">Checking exact serial…</small>}
      {scanError&&<small role="alert">{scanError}</small>}
      <div className="serial-picker-units">
        {units.map(u=><label key={u.id}><input type="checkbox" disabled={disabled||loading||scanPending||(!selected.has(u.serialNumber.toUpperCase())&&(!validQty||value.length>=expected))}
          checked={selected.has(u.serialNumber.toUpperCase())}
          onChange={e=>e.target.checked?add(u.serialNumber):remove(u.serialNumber)}/><code>{u.serialNumber}</code></label>)}
      </div>
      {absentSelected.map(serial=><div key={serial}><code>{serial}</code> <small>Selected · not in current list</small> <button type="button" disabled={disabled||scanPending} onClick={()=>remove(serial)}>Remove</button></div>)}
      {units.length===0&&!loading&&<p role="status">No eligible {packMode?'physical packs':'serial units'}.</p>}
    </>}
  </div>;
}
