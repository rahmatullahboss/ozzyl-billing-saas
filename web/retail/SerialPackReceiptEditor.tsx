import React from 'react';
import type {ExplicitSerialPackReceipt} from '../../src/commerce/serial-physical-pack-persistence.js';
type BoxDraft={id:string;serialText:string};
export type SerialPackReceiptDraft={batchKey:string;expiryDate:string;cartons:{id:string;boxes:BoxDraft[]}[];
  boxes:BoxDraft[];looseText:string};
export const emptySerialPackReceipt=():SerialPackReceiptDraft=>({batchKey:'',expiryDate:'',cartons:[],boxes:[],looseText:''});
const newBox=():BoxDraft=>({id:crypto.randomUUID(),serialText:''});
const serials=(x:string)=>x.split(/[\r\n,]+/).map(s=>s.trim()).filter(Boolean);
export function physicalPackReceipt(draft:SerialPackReceiptDraft,locationId:string){
  if(!locationId)throw Error('Receiving location required');
  const box=(b:BoxDraft)=>({id:b.id,serialNumbers:serials(b.serialText)});
  const pack:ExplicitSerialPackReceipt={locationId,batchKey:draft.batchKey.trim()||null,
    expiryDate:draft.expiryDate||null,cartons:draft.cartons.map(c=>({id:c.id,boxes:c.boxes.map(box)})),
    boxes:draft.boxes.map(box),looseSerialNumbers:serials(draft.looseText)};
  const all=[...pack.cartons.flatMap(c=>c.boxes.flatMap(b=>b.serialNumbers)),
    ...pack.boxes.flatMap(b=>b.serialNumbers),...pack.looseSerialNumbers];
  if(!all.length||all.length>500||new Set(all.map(s=>s.toUpperCase())).size!==all.length||
    pack.cartons.some(c=>!c.boxes.length||c.boxes.some(b=>!b.serialNumbers.length))||
    pack.boxes.some(b=>!b.serialNumbers.length))throw Error('Exact, unique serial membership required for every box and loose piece');
  return {serialNumbers:all,physicalPack:pack};
}
export function SerialPackReceiptEditor({value,update,disabled,bn}:{value:SerialPackReceiptDraft;
  update:(x:SerialPackReceiptDraft)=>void;disabled:boolean;bn:boolean}){
  const tr=(a:string,b:string)=>bn?a:b;
  function renderBox(b:BoxDraft,idx:number,change:(x:BoxDraft)=>void,remove:()=>void){
    return <fieldset key={b.id}>
      <legend>{tr('বক্স','Box')} {idx+1} · <small title={b.id}>{b.id.slice(0,8)}</small></legend>
      <label>{tr('বক্সের সঠিক সিরিয়াল / IMEI (প্রতি লাইনে একটি)','Exact serial/IMEI in this box (one per line)')}
        <textarea rows={3} maxLength={20000} disabled={disabled} value={b.serialText}
          onChange={e=>change({...b,serialText:e.target.value})}/></label>
      <button type="button" className="secondary" disabled={disabled} onClick={remove}>{tr('বক্স বাদ দিন','Remove box')}</button>
    </fieldset>;
  }
  return <fieldset disabled={disabled}>
    <legend>{tr('প্রকৃত sealed carton / box ও loose piece','Actual sealed cartons / boxes and loose pieces')}</legend>
    <p>{tr('প্রাপ্ত প্রতিটি ইউনিটের সিরিয়াল শুধু তার প্রকৃত প্যাক বা loose তালিকায় দিন। অনুমান করে কোনো প্যাক তৈরি করবেন না।',
      'Enter each received serial only in its actual pack or loose list. Do not infer a pack.')}</p>
    <label>{tr('ব্যাচ (ঐচ্ছিক)','Batch (optional)')}<input value={value.batchKey} maxLength={120} onChange={e=>update({...value,batchKey:e.target.value})}/></label>
    <label>{tr('মেয়াদ (ঐচ্ছিক)','Expiry (optional)')}<input type="date" value={value.expiryDate} onChange={e=>update({...value,expiryDate:e.target.value})}/></label>
    {value.cartons.map((c,ci)=><fieldset key={c.id}><legend>{tr('কার্টন','Carton')} {ci+1} · <small title={c.id}>{c.id.slice(0,8)}</small></legend>
      {c.boxes.map((box,bi)=>renderBox(box,bi,
        x=>update({...value,cartons:value.cartons.map(v=>v.id===c.id?{...v,boxes:v.boxes.map(old=>old.id===x.id?x:old)}:v)}),
        ()=>update({...value,cartons:value.cartons.map(v=>v.id===c.id?{...v,boxes:v.boxes.filter(old=>old.id!==box.id)}:v)})))}
      <button type="button" className="secondary" onClick={()=>update({...value,cartons:value.cartons.map(v=>v.id===c.id?{...v,boxes:[...v.boxes,newBox()]}:v)})}>{tr('কার্টনে বক্স যোগ','Add box to carton')}</button>
      <button type="button" className="secondary" onClick={()=>update({...value,cartons:value.cartons.filter(v=>v.id!==c.id)})}>{tr('কার্টন বাদ','Remove carton')}</button>
    </fieldset>)}
    <button type="button" className="secondary" onClick={()=>update({...value,cartons:[...value.cartons,{id:crypto.randomUUID(),boxes:[newBox()]}]})}>{tr('কার্টন যোগ','Add carton')}</button>
    {value.boxes.map((b,i)=>renderBox(b,i+value.cartons.reduce((n,c)=>n+c.boxes.length,0),
      x=>update({...value,boxes:value.boxes.map(old=>old.id===x.id?x:old)}),
      ()=>update({...value,boxes:value.boxes.filter(old=>old.id!==b.id)})))}
    <button type="button" className="secondary" onClick={()=>update({...value,boxes:[...value.boxes,newBox()]})}>{tr('আলাদা sealed বক্স যোগ','Add standalone sealed box')}</button>
    <label>{tr('খোলা / loose পিসের সিরিয়াল (প্রতি লাইনে একটি)','Loose piece serials (one per line)')}
      <textarea rows={3} maxLength={20000} value={value.looseText} onChange={e=>update({...value,looseText:e.target.value})}/></label>
  </fieldset>;
}
