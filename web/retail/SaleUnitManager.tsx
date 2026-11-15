import React,{useEffect,useState} from 'react';
import {formatBDT,takaToMinor} from '../../src/money.js';
import {printJobHtml,defaultLabelOptions,type LabelProduct} from '../../src/labels.js';
import {UNIT_LABEL,type UnitCode} from '../../shared/quantity-units.js';
import type {SellingUnit} from '../../shared/sale-unit-contract.js';
import type {ShopProduct} from '../StoreTools.js';

type Result={units:SellingUnit[]};
async function request<T>(shopId:string,productId:string,method:string,segment='',data?:unknown):Promise<T>{
  const response=await fetch('/api/shops/'+shopId+'/products/'+productId+'/sale-units'+segment,{
    method,credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1',
      ...(method!=='GET'?{'idempotency-key':crypto.randomUUID()}:{})},
    ...(data?{body:JSON.stringify(data)}:{})
  });
  const json=await response.json().catch(()=>({message:'সার্ভার রেসপন্স পাওয়া যায়নি'}));
  if(!response.ok)throw Error(json.message??'Unit request ব্যর্থ');
  return json as T;
}
export default function SaleUnitManager({shopId,product,onClose,onChanged}:{
  shopId:string;product:ShopProduct;onClose:()=>void;onChanged:()=>void
}){
  const [units,setUnits]=useState<SellingUnit[]>(product.saleUnits??[]);
  const [label,setLabel]=useState('Box'),[factor,setFactor]=useState('12');
  const [price,setPrice]=useState('0.00'),[wholesale,setWholesale]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const unitCode:UnitCode=product.unitCode??'PCS';
  const reload=async()=>{
    const result=await request<Result>(shopId,product.id,'GET');
    setUnits(result.units);
  };
  useEffect(()=>{void reload().catch(e=>setError((e as Error).message));},[shopId,product.id]);
  async function add(event:React.FormEvent){
    event.preventDefault();if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      const n=Number(factor);
      if(!Number.isSafeInteger(n)||n<1||n>1_000_000_000)throw Error('সঠিক পূর্ণ base unit দিন');
      await request(shopId,product.id,'POST','',{
        label:label.trim(),baseUnitsPerUnit:n,unitPriceMinor:takaToMinor(price),
        wholesalePriceMinor:wholesale.trim()?takaToMinor(wholesale):null
      });
      await reload();onChanged();setNotice(label+' unit তৈরি হয়েছে');
      setLabel('Box');setFactor('12');setPrice('0.00');setWholesale('');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function change(item:SellingUnit,changes:Record<string,unknown>){
    if(busy)return;setBusy(true);setError('');setNotice('');
    try{
      await request(shopId,product.id,'PATCH','/'+item.id,changes);
      await reload();onChanged();setNotice('Selling unit আপডেট হয়েছে। পুরোনো বিল অপরিবর্তিত।');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  function print(item:SellingUnit){
    const productLabel:LabelProduct={
      id:item.id,name:product.name+' — '+item.label,sku:product.sku,
      unitPriceMinor:item.unitPriceMinor,barcodeCode:item.barcodeCode,
      trackStock:false,stockOnHand:0
    };
    const options={...defaultLabelOptions,kind:'CODE128' as const,widthMm:38,heightMm:38,
      showTitle:true,showPrice:true,showSku:false};
    const html=printJobHtml([{product:productLabel,copies:1}],options);
    const popup=window.open('','_blank');
    if(!popup)throw Error('Browser print popup blocked');
    popup.opener=null;popup.document.write(html);popup.document.close();popup.print();
  }
  return <div className="stock-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="sale-unit-title">
    <section className="stock-modal" style={{maxWidth:620,maxHeight:'90vh',overflowY:'auto'}}>
      <div className="stock-modal-head"><h2 id="sale-unit-title">{product.name} — Selling Units</h2>
        <button type="button" className="secondary" onClick={onClose}>বন্ধ করুন</button></div>
      <p>বর্তমান মূল বিক্রয় ইউনিট: {UNIT_LABEL[unitCode]} — {formatBDT(product.unitPriceMinor)}।
        এখানে Box, Strip, Packet, Carton, Dozen, Set বা অন্য নাম ব্যবহার করতে পারবেন।
        Stock একটাই থাকবে; প্রতিটি unit-এর quantity হলো মূল base stock-এর সমপরিমাণ।</p>
      <p>Available: {product.availablePieces??product.stockOnHand} base units। প্রতি বিক্রয় ইউনিটে আলাদা barcode ও দাম থাকবে।</p>
      {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
      <form className="tool-fields" onSubmit={e=>void add(e)}>
        <label>Unit-এর নাম <input value={label} minLength={2} maxLength={48} required
          onChange={e=>setLabel(e.target.value)} placeholder="Box / Strip / Carton"/></label>
        <label>১ Unit = কত base {unitCode==='PCS'?'piece':unitCode==='KG'||unitCode==='G'?'gram':unitCode==='L'||unitCode==='ML'?'millilitre':'millimetre'}?
          <input type="number" required min={1} max={1000000000} step={1} value={factor}
            onChange={e=>setFactor(e.target.value)}/></label>
        <label>Unit retail price (৳)<input inputMode="decimal" required value={price} onChange={e=>setPrice(e.target.value)}/></label>
        <label>Unit wholesale price (optional)<input inputMode="decimal" value={wholesale} onChange={e=>setWholesale(e.target.value)}/></label>
        <button className="primary" disabled={busy}>{busy?'সেভ হচ্ছে…':'Selling Unit যোগ করুন'}</button>
      </form>
      <h3>সংরক্ষিত বিক্রয় ইউনিট</h3>
      {units.map(item=><div key={item.id} className="catalog-product-card" style={{padding:12,marginBottom:8}}>
        <div><strong>{item.label}</strong> · {item.baseUnitsPerUnit} base units
          <small style={{display:'block'}}>{item.barcodeCode} · {item.active?'সক্রিয়':'বন্ধ'}</small>
          <span>{formatBDT(item.unitPriceMinor)} / {item.label}</span>
        </div>
        <div className="catalog-actions">
          <button type="button" className="secondary" onClick={()=>{try{print(item);}catch(e){setError((e as Error).message);}}}>Barcode print</button>
          <button type="button" className="secondary" disabled={busy} onClick={()=>{
            const input=window.prompt(item.label+' বিক্রয়মূল্য (৳)',(item.unitPriceMinor/100).toFixed(2));
            if(input===null)return;
            try{void change(item,{unitPriceMinor:takaToMinor(input)});}catch(e){setError((e as Error).message);}
          }}>দাম বদলান</button>
          <button type="button" className="secondary" disabled={busy} onClick={()=>void change(item,{active:!item.active})}>
            {item.active?'বন্ধ করুন':'সক্রিয় করুন'}
          </button>
        </div>
      </div>)}
      {!units.length&&<p>এখনও আলাদা Selling Unit নেই। সাধারণ মূল ইউনিটে বিক্রি চলবে।</p>}
    </section>
  </div>;
}
