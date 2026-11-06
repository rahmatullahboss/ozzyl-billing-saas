import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Archive, FolderPlus, Pencil, RefreshCcw, Save, Search } from 'lucide-react';
import type { RetailCategory, RetailProductOwner, RetailProductPublic } from '../../src/retail/catalog-schema.js';
import './categories.css';

type Product = RetailProductOwner | RetailProductPublic;
type Filter = 'all' | 'uncategorized' | string;
interface Props { shopId: string; isOwner: boolean; onChanged?: () => void }
const currency=(minor:number|null|undefined)=>minor===null||minor===undefined?'':(minor/100).toFixed(2);

async function requestJson<T>(path:string,method='GET',body?:unknown):Promise<T> {
  const response=await fetch('/api'+path,{
    method, credentials:'same-origin',
    headers:{'x-ozzyl-client':'1',...(body===undefined?{}:{'content-type':'application/json'})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if (!response.ok) throw new Error(data.message||'অনুরোধটি সম্পন্ন হয়নি');
  return data as T;
}
function parseCostTaka(value:string):number|null {
  const text=value.trim();
  if (!text) return null; // Explicit unknown, never auto-convert to zero.
  if (!/^\d{1,11}(?:\.\d{1,2})?$/.test(text)) throw new Error('সঠিক মূল্য লিখুন (যেমন 125.50)');
  const [whole,fraction='']=text.split('.');
  const minor=BigInt(whole)*100n+BigInt((fraction+'00').slice(0,2));
  if (minor>10_000_000_000n) throw new Error('কস্ট প্রাইসের সর্বোচ্চ সীমা অতিক্রম করেছে');
  return Number(minor);
}

/** Owner catalog companion; Agent 00 mounts this inside the current catalog workspace. */
export function CategoriesPanel({shopId,isOwner=true,onChanged}:Props) {
  const [categories,setCategories]=useState<RetailCategory[]>([]);
  const [products,setProducts]=useState<Product[]>([]);
  const [filter,setFilter]=useState<Filter>('all');
  const [search,setSearch]=useState('');
  const [showArchived,setShowArchived]=useState(false);
  const [newName,setNewName]=useState('');
  const [editing,setEditing]=useState<string|null>(null);
  const [editName,setEditName]=useState('');
  const [costDrafts,setCostDrafts]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');

  const load=useCallback(async()=>{
    setLoading(true);
    try {
      const categoryPath='/shops/'+shopId+'/retail/categories'+(isOwner&&showArchived?'?includeArchived=true':'');
      const q=new URLSearchParams({search,includeInactive:isOwner?'true':'false'});
      if (filter!=='all') q.set('categoryId',filter);
      const [a,b]=await Promise.all([
        requestJson<{categories:RetailCategory[]}>(categoryPath),
        requestJson<{products:Product[]}>('/shops/'+shopId+'/retail/products?'+q)
      ]);
      setCategories(a.categories);
      setProducts(b.products);
      setCostDrafts(Object.fromEntries(b.products.filter(p=>'costPriceMinor' in p)
        .map(p=>[p.id,currency((p as RetailProductOwner).costPriceMinor)])));
    } finally {setLoading(false);}
  },[shopId,isOwner,showArchived,search,filter]);

  useEffect(()=>{
    let live=true;
    void load().catch(e=>{if(live)setError((e as Error).message);});
    return ()=>{live=false;};
  },[load]);

  async function mutate(action:()=>Promise<unknown>,message:string) {
    setBusy(true);setError('');setNotice('');
    try {await action();await load();onChanged?.();setNotice(message);}
    catch(e) {setError((e as Error).message);}
    finally {setBusy(false);}
  }
  async function addCategory(e:FormEvent) {
    e.preventDefault();
    await mutate(async()=>{
      await requestJson('/shops/'+shopId+'/retail/categories','POST',{name:newName.trim()});
      setNewName('');
    },'নতুন ক্যাটাগরি সংরক্ষিত হয়েছে');
  }
  async function saveName(e:FormEvent) {
    e.preventDefault();
    if(!editing)return;
    await mutate(async()=>{
      await requestJson('/shops/'+shopId+'/retail/categories/'+editing,'PATCH',{name:editName.trim()});
      setEditing(null);
    },'ক্যাটাগরির নাম পরিবর্তন হয়েছে');
  }
  async function changeCategory(productId:string,categoryId:string) {
    await mutate(
      ()=>requestJson('/shops/'+shopId+'/retail/products/'+productId+'/category','PATCH',{categoryId:categoryId||null}),
      'পণ্যের ক্যাটাগরি আপডেট হয়েছে'
    );
  }
  async function saveCost(productId:string) {
    let costPriceMinor:number|null;
    try {costPriceMinor=parseCostTaka(costDrafts[productId]??'');}
    catch(e){setError((e as Error).message);return;}
    await mutate(
      ()=>requestJson('/shops/'+shopId+'/retail/products/'+productId+'/cost','PATCH',{costPriceMinor}),
      'কস্ট প্রাইস সংরক্ষিত হয়েছে; পূর্বের কোনো বিল পরিবর্তন হয়নি'
    );
  }
  const activeCategories=categories.filter(c=>c.archivedAt===null);
  return <section className="retail-category-workspace" aria-label="পণ্য ক্যাটাগরি ও কস্ট প্রাইস">
    <header className="retail-category-heading">
      <div><small>PRODUCT ORGANIZATION</small><h2>ক্যাটাগরি ও কস্ট প্রাইস</h2>
        <p>দোকানভিত্তিক ক্যাটাগরি সাজান। কস্ট প্রাইস শুধু মালিক দেখতে বা বদলাতে পারবেন।</p></div>
      <button type="button" className="retail-secondary" onClick={()=>void load().catch(e=>setError((e as Error).message))} disabled={loading||busy}>
        <RefreshCcw size={16}/> রিফ্রেশ
      </button>
    </header>
    <div className="retail-category-messages" aria-live="polite">
      {error&&<p role="alert" className="retail-error">{error}</p>}
      {notice&&<p className="retail-success">{notice}</p>}
    </div>
    <div className="retail-category-layout">
      <div className="retail-category-sidebar">
        {isOwner&&<form className="retail-category-form" onSubmit={e=>void addCategory(e)}>
          <label htmlFor="retail-new-category">নতুন ক্যাটাগরি</label>
          <div className="retail-inline">
            <input id="retail-new-category" value={newName} onChange={e=>setNewName(e.target.value)} required maxLength={100} placeholder="যেমন: মুদি পণ্য"/>
            <button type="submit" disabled={busy||!newName.trim()}><FolderPlus size={16}/> যোগ</button>
          </div>
        </form>}
        <div className="retail-category-filter-title">
          <h3>ক্যাটাগরি</h3>
          {isOwner&&<label><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> আর্কাইভ দেখুন</label>}
        </div>
        <div className="retail-category-options" role="group" aria-label="ক্যাটাগরি ফিল্টার">
          <button type="button" className={filter==='all'?'selected':''} onClick={()=>setFilter('all')}>সব পণ্য</button>
          <button type="button" className={filter==='uncategorized'?'selected':''} onClick={()=>setFilter('uncategorized')}>ক্যাটাগরি নেই</button>
          {categories.map(category=><div key={category.id} className={'retail-category-option'+(category.archivedAt?' archived':'')}>
            <button type="button" className={filter===category.id?'selected':''} onClick={()=>setFilter(category.id)}>
              <span>{category.name}</span><small>{category.productCount}</small>
              {category.archivedAt&&<em>আর্কাইভ</em>}
            </button>
            {isOwner&&!category.archivedAt&&<div className="retail-category-actions">
              <button type="button" title="নাম পরিবর্তন" aria-label={category.name+' নাম পরিবর্তন'} disabled={busy} onClick={()=>{setEditing(category.id);setEditName(category.name);}}><Pencil size={15}/></button>
              <button type="button" title="আর্কাইভ" aria-label={category.name+' আর্কাইভ'} disabled={busy}
                onClick={()=>{if(window.confirm('ক্যাটাগরি আর্কাইভ করবেন? আগের পণ্যের সম্পর্ক থাকবে।'))void mutate(()=>requestJson('/shops/'+shopId+'/retail/categories/'+category.id+'/archive','POST'), 'ক্যাটাগরি আর্কাইভ হয়েছে');}}>
                <Archive size={15}/>
              </button>
            </div>}
          </div>)}
        </div>
        {isOwner&&editing&&<form className="retail-category-form" onSubmit={e=>void saveName(e)}>
          <label htmlFor="retail-rename">ক্যাটাগরির নাম পরিবর্তন</label>
          <input id="retail-rename" value={editName} onChange={e=>setEditName(e.target.value)} maxLength={100} required/>
          <div className="retail-inline"><button disabled={busy||!editName.trim()}><Save size={15}/> সেভ</button>
            <button type="button" className="retail-secondary" onClick={()=>setEditing(null)}>বাতিল</button></div>
        </form>}
      </div>
      <div className="retail-product-panel">
        <div className="retail-product-toolbar">
          <h3>পণ্য <span>{products.length}</span></h3>
          <label className="retail-search"><Search size={17}/><input aria-label="পণ্য খুঁজুন" value={search} onChange={e=>setSearch(e.target.value)} placeholder="পণ্য বা SKU খুঁজুন"/></label>
        </div>
        {loading&&<p className="retail-empty">তথ্য লোড হচ্ছে…</p>}
        {!loading&&products.length===0&&<p className="retail-empty">এই ফিল্টারে কোনো পণ্য নেই।</p>}
        <div className="retail-products">
          {products.map(product=><article key={product.id} className="retail-product">
            <div className="retail-product-identity"><strong>{product.name}</strong>
              <small>{product.sku||product.barcodeCode} · বিক্রয় ৳{currency(product.unitPriceMinor)}</small>
            </div>
            <label className="retail-product-field"><span>ক্যাটাগরি</span>
              <select disabled={!isOwner||busy} value={product.categoryId??''} onChange={e=>void changeCategory(product.id,e.target.value)}>
                <option value="">ক্যাটাগরি নেই</option>
                {activeCategories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}
                {product.categoryId&&!activeCategories.some(c=>c.id===product.categoryId)&&
                  <option value={product.categoryId}>আর্কাইভ: {product.categoryName||'পূর্বের ক্যাটাগরি'}</option>}
              </select>
            </label>
            {isOwner&&'costPriceMinor' in product&&<div className="retail-product-cost">
              <label htmlFor={'cost-'+product.id}>কস্ট প্রাইস (৳) <small>খালি = অজানা</small></label>
              <div className="retail-inline">
                <input id={'cost-'+product.id} inputMode="decimal" value={costDrafts[product.id]??''}
                  onChange={e=>setCostDrafts(previous=>({...previous,[product.id]:e.target.value}))} placeholder="অজানা"/>
                <button type="button" disabled={busy} onClick={()=>void saveCost(product.id)}><Save size={15}/> সেভ</button>
              </div>
            </div>}
          </article>)}
        </div>
      </div>
    </div>
  </section>;
}
