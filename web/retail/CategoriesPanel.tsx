import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Archive, FolderPlus, Pencil, RefreshCcw, Save, Search } from 'lucide-react';
import type { RetailCategory, RetailProductOwner, RetailProductPublic } from '../../src/retail/catalog-schema.js';
import './categories.css';
import {useLanguage,getStoredLanguage,translate} from '../i18n.js';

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
  if (!/^\d{1,11}(?:\.\d{1,2})?$/.test(text)) throw new Error(translate('category.priceFormat',getStoredLanguage()));
  const [whole,fraction='']=text.split('.');
  const minor=BigInt(whole)*100n+BigInt((fraction+'00').slice(0,2));
  if (minor>10_000_000_000n) throw new Error(translate('category.costMax',getStoredLanguage()));
  return Number(minor);
}

/** Owner catalog companion; Agent 00 mounts this inside the current catalog workspace. */
export function CategoriesPanel({shopId,isOwner,onChanged}:Props) {
  const {t,number}=useLanguage();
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
    },t('category.added'));
  }
  async function saveName(e:FormEvent) {
    e.preventDefault();
    if(!editing)return;
    await mutate(async()=>{
      await requestJson('/shops/'+shopId+'/retail/categories/'+editing,'PATCH',{name:editName.trim()});
      setEditing(null);
    },t('category.renamed'));
  }
  async function changeCategory(productId:string,categoryId:string) {
    await mutate(
      ()=>requestJson('/shops/'+shopId+'/retail/products/'+productId+'/category','PATCH',{categoryId:categoryId||null}),
      t('category.updated')
    );
  }
  async function saveCost(productId:string) {
    let costPriceMinor:number|null;
    try {costPriceMinor=parseCostTaka(costDrafts[productId]??'');}
    catch(e){setError((e as Error).message);return;}
    await mutate(
      ()=>requestJson('/shops/'+shopId+'/retail/products/'+productId+'/cost','PATCH',{costPriceMinor}),
      t('category.costSaved')
    );
  }
  const activeCategories=categories.filter(c=>c.archivedAt===null);
  return <section className="retail-category-workspace" aria-label={t('category.title')}>
    <header className="retail-category-heading">
      <div><small>{t('category.eyebrow')}</small><h2>{t('category.title')}</h2>
        <p>{t('category.desc')}</p></div>
      <button type="button" className="retail-secondary" onClick={()=>void load().catch(e=>setError((e as Error).message))} disabled={loading||busy}>
        <RefreshCcw size={16}/> {t('common.refresh')}
      </button>
    </header>
    <div className="retail-category-messages" aria-live="polite">
      {error&&<p role="alert" className="retail-error">{error}</p>}
      {notice&&<p className="retail-success">{notice}</p>}
    </div>
    <div className="retail-category-layout">
      <div className="retail-category-sidebar">
        {isOwner&&<form className="retail-category-form" onSubmit={e=>void addCategory(e)}>
          <label htmlFor="retail-new-category">{t('category.new')}</label>
          <div className="retail-inline">
            <input id="retail-new-category" value={newName} onChange={e=>setNewName(e.target.value)} required maxLength={100} placeholder={t('category.example')}/>
            <button type="submit" disabled={busy||!newName.trim()}><FolderPlus size={16}/> {t('category.add')}</button>
          </div>
        </form>}
        <div className="retail-category-filter-title">
          <h3>{t('category.list')}</h3>
          {isOwner&&<label><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> {t('category.showArchived')}</label>}
        </div>
        <div className="retail-category-options" role="group" aria-label={t('category.filter')}>
          <button type="button" className={filter==='all'?'selected':''} onClick={()=>setFilter('all')}>{t('category.all')}</button>
          <button type="button" className={filter==='uncategorized'?'selected':''} onClick={()=>setFilter('uncategorized')}>{t('category.none')}</button>
          {categories.map(category=><div key={category.id} className={'retail-category-option'+(category.archivedAt?' archived':'')}>
            <button type="button" className={filter===category.id?'selected':''} onClick={()=>setFilter(category.id)}>
              <span>{category.name}</span><small>{number(category.productCount)}</small>
              {category.archivedAt&&<em>{t('category.archived')}</em>}
            </button>
            {isOwner&&!category.archivedAt&&<div className="retail-category-actions">
              <button type="button" title={t('category.rename')} aria-label={category.name+' '+t('category.rename')} disabled={busy} onClick={()=>{setEditing(category.id);setEditName(category.name);}}><Pencil size={15}/></button>
              <button type="button" title={t('category.archive')} aria-label={category.name+' '+t('category.archive')} disabled={busy}
                onClick={()=>{if(window.confirm(t('category.confirmArchive')))void mutate(()=>requestJson('/shops/'+shopId+'/retail/categories/'+category.id+'/archive','POST'), t('category.archiveSaved'));}}>
                <Archive size={15}/>
              </button>
            </div>}
          </div>)}
        </div>
        {isOwner&&editing&&<form className="retail-category-form" onSubmit={e=>void saveName(e)}>
          <label htmlFor="retail-rename">{t('category.renameLabel')}</label>
          <input id="retail-rename" value={editName} onChange={e=>setEditName(e.target.value)} maxLength={100} required/>
          <div className="retail-inline"><button disabled={busy||!editName.trim()}><Save size={15}/> {t('category.save')}</button>
            <button type="button" className="retail-secondary" onClick={()=>setEditing(null)}>{t('category.cancel')}</button></div>
        </form>}
      </div>
      <div className="retail-product-panel">
        <div className="retail-product-toolbar">
          <h3>{t('category.product')} <span>{number(products.length)}</span></h3>
          <label className="retail-search"><Search size={17}/><input aria-label={t('category.search')} value={search} onChange={e=>setSearch(e.target.value)} placeholder={t('category.searchHint')}/></label>
        </div>
        {loading&&<p className="retail-empty">{t('category.loading')}</p>}
        {!loading&&products.length===0&&<p className="retail-empty">{t('category.empty')}</p>}
        <div className="retail-products">
          {products.map(product=><article key={product.id} className="retail-product">
            <div className="retail-product-identity"><strong>{product.name}</strong>
              <small>{product.sku||product.barcodeCode} · {t('category.sale')} ৳{currency(product.unitPriceMinor)}</small>
            </div>
            <label className="retail-product-field"><span>{t('category.list')}</span>
              <select disabled={!isOwner||busy} value={product.categoryId??''} onChange={e=>void changeCategory(product.id,e.target.value)}>
                <option value="">{t('category.none')}</option>
                {activeCategories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}
                {product.categoryId&&!activeCategories.some(c=>c.id===product.categoryId)&&
                  <option value={product.categoryId}>{t('category.archived')}: {product.categoryName||t('category.old')}</option>}
              </select>
            </label>
            {isOwner&&'costPriceMinor' in product&&<div className="retail-product-cost">
              <label htmlFor={'cost-'+product.id}>{t('category.cost')} <small>{t('category.blank')}</small></label>
              <div className="retail-inline">
                <input id={'cost-'+product.id} inputMode="decimal" value={costDrafts[product.id]??''}
                  onChange={e=>setCostDrafts(previous=>({...previous,[product.id]:e.target.value}))} placeholder={t('category.unknown')}/>
                <button type="button" disabled={busy} onClick={()=>void saveCost(product.id)}><Save size={15}/> {t('category.save')}</button>
              </div>
            </div>}
          </article>)}
        </div>
      </div>
    </div>
  </section>;
}
