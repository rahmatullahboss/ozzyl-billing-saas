import React,{useEffect,useState} from 'react';
import {baseUnitsToQuantity,formatStockQuantity,quantityToBaseUnits,UNIT_LABEL} from '../../shared/quantity-units.js';
import type {ShopProduct} from '../StoreTools.js';
import './smart-pack.css';

export type SmartScanGroup={
  id:string;code:string;label:string;kind:'SINGLE_PACK'|'MIXED_BOX'|'SHELF_BIN';
  items:Array<{product:ShopProduct;suggestedBaseUnits:number}>;
};
export function SmartPackPicker({group,onChoose,onClose}:{
  group:SmartScanGroup;onChoose:(product:ShopProduct,baseUnits:number)=>Promise<void>;onClose:()=>void
}){
  const [selectedId,setSelectedId]=useState(group.items[0]?.product.id??'');
  const selected=group.items.find(item=>item.product.id===selectedId);
  const unit=selected?.product.unitCode??'PCS';
  const [amount,setAmount]=useState(selected?baseUnitsToQuantity(selected.suggestedBaseUnits,unit):'1');
  const [error,setError]=useState('');
  const [submitting,setSubmitting]=useState(false);
  useEffect(()=>{
    setSelectedId(group.items[0]?.product.id??'');
    const first=group.items[0];
    setAmount(first?baseUnitsToQuantity(first.suggestedBaseUnits,first.product.unitCode??'PCS'):'1');
    setError('');
  },[group.id,group.items]);
  function select(id:string){
    const item=group.items.find(x=>x.product.id===id);
    if(!item)return;
    setSelectedId(id);setAmount(baseUnitsToQuantity(item.suggestedBaseUnits,item.product.unitCode??'PCS'));setError('');
  }
  async function add(){
    if(!selected||submitting)return;
    try{
      setSubmitting(true);setError('');
      const base=quantityToBaseUnits(amount,unit);
      if(!base)throw Error('পরিমাণ শূন্য হতে পারে না');
      if(selected.product.trackStock&&base>(selected.product.availablePieces??0))
        throw Error('পর্যাপ্ত স্টক নেই');
      await onChoose(selected.product,base);
    }catch(e){setError((e as Error).message);}
    finally{setSubmitting(false);}
  }
  return <div className="smart-pack-backdrop" role="dialog" aria-modal="true" aria-labelledby="smart-pack-title">
    <section className="smart-pack-panel">
      <header className="smart-pack-head"><div><small>Smart Pack / Shelf QR</small><h2 id="smart-pack-title">{group.label}</h2><p>{group.code}</p></div>
        <button type="button" className="secondary" onClick={onClose} disabled={submitting}>বন্ধ করুন</button></header>
      <label>পণ্য নির্বাচন
        <select aria-label="বক্স বা শেলফের পণ্য" value={selectedId} onChange={e=>select(e.target.value)}>
          {group.items.map(item=><option key={item.product.id} value={item.product.id}>{item.product.name}</option>)}
        </select>
      </label>
      {selected&&<div className="smart-pack-stock">
        <strong>{selected.product.name}</strong>
        <small>প্রতি {UNIT_LABEL[unit]} ৳{(selected.product.unitPriceMinor/100).toFixed(2)}</small>
        <span>{selected.product.trackStock?
          'বিক্রয়যোগ্য: '+formatStockQuantity(selected.product.availablePieces??0,unit):
          'স্টক ট্র্যাকিং বন্ধ'}</span>
      </div>}
      <label>বিক্রির পরিমাণ ({UNIT_LABEL[unit]})
        <input aria-label="বিক্রির পরিমাণ" inputMode="decimal" value={amount}
          onChange={e=>setAmount(e.target.value)} placeholder="1"/>
      </label>
      {error&&<p role="alert" className="smart-pack-error">{error}</p>}
      <p className="smart-pack-note">এটি পণ্য বাছাইয়ের কোড; বিল কনফার্ম করার আগে চূড়ান্ত দাম ও স্টক আবার যাচাই হবে।</p>
      <div className="smart-pack-actions"><button type="button" className="secondary" onClick={onClose} disabled={submitting}>বাতিল</button>
        <button type="button" className="primary" onClick={()=>{void add();}} disabled={!selected||submitting}>{submitting?'যাচাই হচ্ছে…':'কার্টে যোগ করুন'}</button></div>
    </section>
  </div>;
}
