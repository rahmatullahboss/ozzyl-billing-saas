import React,{useEffect,useState} from 'react';
import {formatBDT,takaToMinor} from '../../src/money.js';
import type {ShopProduct} from '../StoreTools.js';

type Unit={id:string;label:string;code:string;active:boolean;isDefault:boolean;
  baseUnitsPerUnit:string;retailPriceMinor:string};
type Recipe={id:string;version:number;name:string;kind:'FIXED'|'DYNAMIC';
  unit_price_minor:string;component_count:number;active:boolean};
type DraftComponent={key:string;productId:string;sellingUnitId:string;quantity:string;price:string};
async function call<T>(path:string,method='GET',body?:unknown,key?:string):Promise<T>{
  const response=await fetch(path,{method,credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',
      ...(key?{'idempotency-key':key}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const result=await response.json().catch(()=>({message:'Server response unavailable'}));
  if(!response.ok)throw Error(result.message||result.code||'Bundle operation failed');
  return result as T;
}
const newComponent=():DraftComponent=>({key:crypto.randomUUID(),productId:'',
  sellingUnitId:'',quantity:'1',price:''});
const money=(text:string)=>{if(!/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,2})?$/.test(text))
  throw Error('দাম সঠিকভাবে লিখুন');return takaToMinor(text);};
function taka(minor:string){const n=BigInt(minor);return(n/100n).toString()+'.'+
  (n%100n).toString().padStart(2,'0');}
export function MixedBundleManager({shopId,products}:{
  shopId:string;products:ShopProduct[]
}){
  const url='/api/shops/'+encodeURIComponent(shopId)+'/mixed-bundles';
  const [recipes,setRecipes]=useState<Recipe[]>([]);
  const [units,setUnits]=useState<Record<string,Unit[]>>({});
  const [components,setComponents]=useState<DraftComponent[]>([newComponent()]);
  const [name,setName]=useState(''),[price,setPrice]=useState('');
  const [kind,setKind]=useState<'FIXED'|'DYNAMIC'>('FIXED');
  const [reason,setReason]=useState('');
  const [selected,setSelected]=useState<string>('');
  const [count,setCount]=useState('1');
  const [quote,setQuote]=useState<string>('');
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const root=React.useRef<HTMLDivElement>(null);
  useEffect(()=>{
    let current=true;setRecipes([]);setUnits({});setLoading(true);setError('');setNotice('');
    void call<{recipes:Recipe[]}>(url).then(r=>{if(current)setRecipes(r.recipes);})
      .catch(e=>{if(current)setError((e as Error).message);})
      .finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[url]);
  async function loadUnits(productId:string){
    if(!productId||Object.prototype.hasOwnProperty.call(units,productId))return;
    const payload=await call<{units:Unit[]}>('/api/shops/'+encodeURIComponent(shopId)+
      '/retail/products/'+encodeURIComponent(productId)+'/selling-units');
    setUnits(prev=>({...prev,[productId]:payload.units.filter(u=>u.active)}));
  }
  function row(key:string,patch:Partial<DraftComponent>){
    setComponents(prev=>prev.map(component=>component.key===key?{...component,...patch}:component));
  }
  async function save(e:React.FormEvent){
    e.preventDefault();if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      if(components.some(c=>!c.productId||!c.sellingUnitId||!c.quantity))
        throw Error('প্রতিটি component-এ পণ্য, ইউনিট ও পরিমাণ নির্বাচন করুন');
      const amounts=components.map(c=>money(c.price));
      const priceMinor=money(price);
      if(amounts.reduce((sum,v)=>sum+BigInt(v),0n)!==BigInt(priceMinor))
        throw Error('Component দামের যোগফল Bundle দামের সমান হতে হবে');
      const payload={name:name.trim(),kind,unitPriceMinor:priceMinor,
        components:components.map((component,index)=>({
          productId:component.productId,sellingUnitId:component.sellingUnitId,
          quantityPerBundle:component.quantity,
          allocatedPriceMinorPerBundle:amounts[index]
        })),reason:reason.trim()};
      await call(url,'POST',payload,crypto.randomUUID());
      const fresh=await call<{recipes:Recipe[]}>(url);
      setRecipes(fresh.recipes);
      setName('');setPrice('');setReason('');setComponents([newComponent()]);
      setNotice('Bundle সেভ হয়েছে। বিক্রির আগে Checkout quote যাচাই করুন।');
    }catch(err){setError((err as Error).message);}
    finally{setBusy(false);}
  }
  async function viewQuote(){
    if(!selected||busy)return;
    setBusy(true);setError('');setQuote('');
    try{
      if(!/^[1-9][0-9]{0,5}$/.test(count))throw Error('সঠিক Bundle পরিমাণ দিন');
      const recipe=recipes.find(r=>r.id===selected&&r.active);
      if(!recipe)throw Error('নির্বাচিত Bundle বন্ধ');
      const data=await call<{snapshot:{totalMinor:string;stockTotals:{
        productId:string;totalBaseUnits:string}[]}}>(
        url+'/'+selected+'/quote?version='+recipe.version+'&bundleQuantity='+count);
      setQuote('মোট '+formatBDT(Number(data.snapshot.totalMinor))+
        ' · stock: '+data.snapshot.stockTotals.map(x=>{
          const product=products.find(p=>p.id===x.productId);
          return (product?.name??x.productId)+' '+x.totalBaseUnits+' base';
        }).join(' / '));
    }catch(err){setError((err as Error).message);}
    finally{setBusy(false);}
  }
  async function archive(recipe:Recipe){
    if(busy||!recipe.active)return;
    setBusy(true);setError('');setNotice('');
    try{
      await call(url+'/'+recipe.id+'/archive','POST',
        {version:recipe.version,reason:'Owner closed this bundle recipe'});
      setRecipes((await call<{recipes:Recipe[]}>(url)).recipes);
      setNotice('Bundle বন্ধ হয়েছে; আগের invoice অপরিবর্তিত।');
    }catch(err){setError((err as Error).message);}
    finally{setBusy(false);}
  }
  return <div ref={root} className="panel mus03-bundle-manager" aria-label="Mixed Bundle Manager">
    <h3>Mixed Bundle — একসঙ্গে একাধিক পণ্য</h3>
    <p>একটি Bundle-এর প্রতিটি component একই মূল stock থেকে কমে। দামের যোগফল Bundle দামের সমান হতে হবে।</p>
    {loading&&<p role="status">Bundle লোড হচ্ছে…</p>}
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success">{notice}</p>}
    <form className="mus01-form" onSubmit={e=>void save(e)}>
      <label>Bundle নাম<input required minLength={2} maxLength={120} value={name}
        onChange={e=>setName(e.target.value)}/></label>
      <label>ধরন<select value={kind} onChange={e=>setKind(e.target.value as typeof kind)}>
        <option value="FIXED">Fixed component bundle</option>
        <option value="DYNAMIC">Configured recipe bundle</option>
      </select></label>
      {components.map((c,index)=><fieldset key={c.key}>
        <legend>Component {index+1}</legend>
        <label>পণ্য<select required value={c.productId}
          onChange={e=>{
            row(c.key,{productId:e.target.value,sellingUnitId:''});
            if(e.target.value)void loadUnits(e.target.value).catch(err=>setError((err as Error).message));
          }}>
          <option value="">পণ্য বেছে নিন</option>
          {products.filter(p=>p.active&&p.trackStock).map(p=>
            <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label>ইউনিট<select value={c.sellingUnitId} required
          onChange={e=>row(c.key,{sellingUnitId:e.target.value})}>
          <option value="">ইউনিট বেছে নিন</option>
          {(units[c.productId]??[]).map(u=>
            <option key={u.id} value={u.id}>{u.label} (×{u.baseUnitsPerUnit})</option>)}
        </select></label>
        <label>এক Bundle-এ এই ইউনিটের পরিমাণ<input required inputMode="decimal"
          value={c.quantity} onChange={e=>row(c.key,{quantity:e.target.value})}/></label>
        <label>Component allocated price (৳)<input required inputMode="decimal"
          value={c.price} onChange={e=>row(c.key,{price:e.target.value})}/></label>
        {components.length>1&&<button type="button" className="secondary"
          onClick={()=>setComponents(prev=>prev.filter(r=>r.key!==c.key))}>
          Component বাদ দিন</button>}
      </fieldset>)}
      <button type="button" className="secondary" disabled={components.length>=50}
        onClick={()=>setComponents(prev=>[...prev,newComponent()])}>+ Component</button>
      <label>মোট Bundle দাম (৳)<input required inputMode="decimal"
        value={price} onChange={e=>setPrice(e.target.value)}/></label>
      <label>সেভ করার কারণ<input required minLength={8} maxLength={240}
        value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <button type="submit" className="primary" disabled={busy}>Bundle সেভ করুন</button>
    </form>
    <h4>বিদ্যমান Bundles</h4>
    <div className="mus03-recipes">
      {recipes.map(recipe=><div key={recipe.id}>
        <strong>{recipe.name}</strong> · {taka(recipe.unit_price_minor)} ৳ · {recipe.component_count}টি item
        {recipe.active?'':' · বন্ধ'}
        {recipe.active&&<button type="button" className="secondary" disabled={busy}
          onClick={()=>void archive(recipe)}>বন্ধ করুন</button>}
      </div>)}
    </div>
    {recipes.some(r=>r.active)&&<div>
      <label>Checkout Quote<select value={selected} onChange={e=>{setSelected(e.target.value);setQuote('');}}>
        <option value="">Bundle নির্বাচন করুন</option>
        {recipes.filter(r=>r.active).map(r=>
          <option key={r.id} value={r.id}>{r.name}</option>)}
      </select></label>
      <label>পরিমাণ<input inputMode="numeric" value={count}
        onChange={e=>setCount(e.target.value)}/></label>
      <button type="button" className="secondary" onClick={()=>void viewQuote()} disabled={!selected||busy}>Stock যাচাই করুন</button>
      {quote&&<p role="status">{quote}</p>}
    </div>}
  </div>;
}
