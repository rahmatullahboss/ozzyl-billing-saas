import React,{useEffect,useRef,useState} from 'react';
type Option={id:string;serialNumber:string};
export function G16TransferSerialPicker({shopId,transferId,lineId,revision,lane,options,selected,expected,disabled,onChange}:{
 shopId:string;transferId:string;lineId:string;revision:string;lane:'dispatch'|'accepted'|'quarantine'|'lost'|'returned'|'reverse';
 options:readonly Option[];selected:readonly string[];expected:number;disabled:boolean;onChange:(ids:string[])=>void;
}){
 const [scan,setScan]=useState(''),[found,setFound]=useState<Option[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const seq=useRef(0),latest=useRef({selected,expected,disabled,onChange});
 latest.current={selected,expected,disabled,onChange};
 useEffect(()=>()=>{++seq.current;},[]);
 const merged=[...new Map([...options,...found].map(o=>[o.id,o])).values()];
 async function search(){
  const exact=scan.trim();if(disabled||busy||exact.length<4)return;
  const request=++seq.current;setBusy(true);setError('');
  const scope=lane==='dispatch'?'dispatch':lane==='reverse'?'reverse':'forward';
  try{
   const q=new URLSearchParams({lineId,lane:scope,expectedRevision:revision,serialNumber:exact});
   const res=await fetch('/api/shops/'+encodeURIComponent(shopId)+'/inventory-transfers/'+encodeURIComponent(transferId)+'/serial-scan?'+q,{credentials:'same-origin',headers:{'x-ozzyl-client':'1'}});
   const data=await res.json();
   if(request!==seq.current)return;
   if(!res.ok)throw Error(data.code??'Serial scan failed');
   if(data.transferId!==transferId||data.lineId!==lineId||String(data.revision)!==String(revision)||data.lane!==scope||!Array.isArray(data.units))throw Error('Serial scan context changed');
   const unit=data.units[0] as Option|undefined;
   if(data.units.length!==1||!unit||unit.serialNumber.trim().toUpperCase()!==exact.toUpperCase())throw Error('Exact serial not eligible for this operation');
   if(latest.current.disabled)return;
   if(latest.current.selected.includes(unit.id))throw Error('Serial already selected');
   if(latest.current.selected.length>=latest.current.expected)throw Error('Selected quantity already complete');
   setFound(old=>[...old.filter(o=>o.id!==unit.id),unit]);latest.current.onChange([...latest.current.selected,unit.id]);setScan('');
  }catch(e){if(request===seq.current)setError((e as Error).message);}
  finally{if(request===seq.current)setBusy(false);}
 }
 return <div className="g16-serial-picker">
  <label>Exact serial / IMEI ({selected.length}/{expected})
   <select aria-label={'Serial '+lane+' '+lineId} multiple value={[...selected]} disabled={disabled||busy} onChange={e=>{
   const ids=Array.from(e.currentTarget.selectedOptions,x=>x.value);
   if(ids.length>expected){setError('Selected quantity exceeds operation quantity');return;}setError('');onChange(ids);
   }}>{merged.map(o=><option key={o.id} value={o.id}>{o.serialNumber}</option>)}</select>
  </label>
  <label>Scan / IMEI<input value={scan} autoComplete="off" disabled={disabled||busy} onChange={e=>setScan(e.target.value)}
   onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void search();}}}/></label>
  <button type="button" disabled={disabled||busy||scan.trim().length<4||selected.length>=expected} onClick={()=>void search()}>Add exact serial</button>
  {error&&<p role="alert">{error}</p>}
 </div>;
}
