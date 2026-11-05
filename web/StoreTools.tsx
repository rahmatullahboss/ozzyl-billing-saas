import React,{useEffect,useState} from 'react';
import {Check,ImagePlus,PackagePlus,Save,Search,RotateCcw,Palette} from 'lucide-react';
import {formatBDT,takaToMinor} from '../src/money.js';
import {InvoicePaper,InvoiceTemplateGallery,previewInvoice} from './InvoiceTemplates.js';

export type PrintPaper='POS58'|'POS80'|'A5'|'A4'|'LETTER';
export type ReceiptTemplate='classic'|'minimal'|'modern'|'ledger'|'blue'|'emerald';
export const templateOptions:{value:ReceiptTemplate;label:string;detail:string;color:boolean}[]=[
  {value:'classic',label:'Classic Receipt',detail:'পরিচ্ছন্ন সাদা-কালো',color:false},
  {value:'minimal',label:'Minimal Clean',detail:'সহজ ও কম কালি',color:false},
  {value:'modern',label:'Modern Bold',detail:'বড় টোটাল, আধুনিক',color:false},
  {value:'ledger',label:'Ledger Table',detail:'টেবিল-স্টাইল ইনভয়েস',color:false},
  {value:'blue',label:'Executive Blue',detail:'রঙিন প্রিন্ট',color:true},
  {value:'emerald',label:'Emerald Accent',detail:'রঙিন প্রিন্ট',color:true}
];
export type ShopProduct={id:string;name:string;sku:string;unitPriceMinor:number;active:boolean};
export type ShopBranding={
  name:string;address:string;phone:string;footer:string;
  logoDataUrl:string|null;defaultPaper:PrintPaper;defaultTemplate:ReceiptTemplate
};
export const paperOptions:{value:PrintPaper;label:string}[]=[
  {value:'POS80',label:'POS / থার্মাল ৮০ মিমি'},
  {value:'POS58',label:'POS / থার্মাল ৫৮ মিমি'},
  {value:'A5',label:'A5 (১৪৮ × ২১০ মিমি)'},
  {value:'A4',label:'A4 (২১০ × ২৯৭ মিমি)'},
  {value:'LETTER',label:'Letter (৮.৫ × ১১ ইঞ্চি)'}
];
async function storeFetch<T>(path:string,method='GET',body?:unknown):Promise<T>{
  const response=await fetch('/api'+path,{method,credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1'},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!response.ok)throw new Error(data.message||'সেভ করা যায়নি');
  return data;
}
export async function listCatalog(shopId:string):Promise<ShopProduct[]>{
  const result=await storeFetch<{products:ShopProduct[]}>('/shops/'+shopId+'/products');
  return result.products.filter(p=>p.active);
}
function priceText(n:number){return (n/100).toFixed(2);}

export function ProductCatalog({shopId,onSaved}:{shopId:string;onSaved?:()=>void}){
  const [items,setItems]=useState<ShopProduct[]>([]);
  const [name,setName]=useState(''),[sku,setSku]=useState(''),[price,setPrice]=useState('');
  const [editing,setEditing]=useState<string|null>(null);
  const [filter,setFilter]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  async function reload(){
    const result=await storeFetch<{products:ShopProduct[]}>('/shops/'+shopId+'/products');
    setItems(result.products);
  }
  useEffect(()=>{setItems([]);void reload().catch(e=>setError(e.message));},[shopId]);
  function clear(){setEditing(null);setName('');setSku('');setPrice('');}
  async function submit(e:React.FormEvent){
    e.preventDefault();setBusy(true);setError('');setNotice('');
    try{
      const payload={name,sku,unitPriceMinor:takaToMinor(price),active:true};
      await storeFetch('/shops/'+shopId+'/products'+(editing?'/'+editing:''),editing?'PATCH':'POST',payload);
      await reload();onSaved?.();clear();
      setNotice(editing?'পণ্য আপডেট হয়েছে।':'পণ্য সেভ হয়েছে; এখন বিলে ব্যবহার করা যাবে।');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function toggle(p:ShopProduct){
    setError('');
    try{
      await storeFetch('/shops/'+shopId+'/products/'+p.id,'PATCH',{
        name:p.name,sku:p.sku,unitPriceMinor:p.unitPriceMinor,active:!p.active
      });
      await reload();onSaved?.();
    }catch(e){setError((e as Error).message);}
  }
  const filtered=items.filter(p=>(p.name+' '+p.sku).toLowerCase().includes(filter.toLowerCase()));
  return <div className="store-tools-layout">
    <section className="panel store-tool-card">
      <div className="tool-eyebrow"><PackagePlus size={17}/>{editing?'পণ্য সম্পাদনা':'নতুন পণ্য সেভ করুন'}</div>
      <h2>পণ্যের তথ্য</h2><p className="tool-muted">বারবার টাইপ না করে পরের বিলগুলোতে সরাসরি বেছে নিন। স্টক গণনা হবে না।</p>
      {error&&<p className="alert error" role="alert">{error}</p>}
      {notice&&<p className="alert success">{notice}</p>}
      <form className="tool-fields" onSubmit={submit}>
        <label>পণ্যের নাম<input required maxLength={160} value={name} onChange={e=>setName(e.target.value)} placeholder="যেমন: মিনারেল ওয়াটার ১ লিটার"/></label>
        <label>SKU / কোড (ঐচ্ছিক)<input maxLength={48} value={sku} onChange={e=>setSku(e.target.value)} placeholder="PRD-001"/></label>
        <label>বিক্রয় মূল্য (৳)<input required inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} placeholder="0.00"/></label>
        <button className="primary" disabled={busy}><Save size={17}/>{busy?'সেভ হচ্ছে…':editing?'পরিবর্তন সেভ করুন':'পণ্য সেভ করুন'}</button>
        {editing&&<button type="button" className="secondary" onClick={clear}><RotateCcw size={16}/>বাতিল</button>}
      </form>
    </section>
    <section className="panel store-tool-card">
      <div className="tool-eyebrow"><Search size={17}/>সেভ করা পণ্য</div>
      <div className="product-title-row"><h2>পণ্য তালিকা</h2><span>{items.filter(p=>p.active).length} টি চালু</span></div>
      <input className="catalog-search" aria-label="পণ্য খুঁজুন" placeholder="নাম বা SKU দিয়ে খুঁজুন…" value={filter} onChange={e=>setFilter(e.target.value)}/>
      <div className="catalog-list">{filtered.map(p=><div className="catalog-item" key={p.id}>
        <div><strong>{p.name}</strong><small>{p.sku||'কোনো SKU নেই'} · {p.active?'চালু':'বন্ধ'}</small></div>
        <div className="catalog-actions"><b>{formatBDT(p.unitPriceMinor)}</b>
          <button className="secondary" onClick={()=>{setEditing(p.id);setName(p.name);setSku(p.sku);setPrice(priceText(p.unitPriceMinor));setError('');}} aria-label={p.name+' সম্পাদনা'}>Edit</button>
          <button className="text-btn" onClick={()=>void toggle(p)}>{p.active?'বন্ধ':'চালু'}</button>
        </div>
      </div>)}{filtered.length===0&&<p className="tool-muted">কোনো পণ্য পাওয়া যায়নি।</p>}</div>
    </section>
  </div>;
}
async function processLogo(file:File){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('শুধু PNG, JPG বা WebP ছবি দিন');
  if(file.size>4*1024*1024)throw new Error('ছবিটি ৪ এমবির বেশি; ছোট ফাইল নির্বাচন করুন');
  const bitmap=await createImageBitmap(file);
  try{
    const scale=Math.min(1,400/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('ছবি প্রসেস করা যাচ্ছে না');
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const encoded=canvas.toDataURL('image/webp',.74);
    if(encoded.length>175000)throw new Error('লোগোটি আরও ছোট করে আপলোড করুন');
    return encoded;
  }finally{bitmap.close();}
}
export function BrandingSettings({shopId,onSaved}:{shopId:string;onSaved:(value:ShopBranding)=>void}){
  const [value,setValue]=useState<ShopBranding>({name:'',address:'',phone:'',footer:'ধন্যবাদ, আবার আসবেন।',logoDataUrl:null,defaultPaper:'POS80',defaultTemplate:'classic'});
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [savedDefault,setSavedDefault]=useState<ReceiptTemplate>('classic');
  useEffect(()=>{setError('');setNotice('');void storeFetch<ShopBranding>('/shops/'+shopId+'/receipt-settings').then(data=>{setValue(data);setSavedDefault(data.defaultTemplate||'classic');}).catch(e=>setError(e.message));},[shopId]);
  const change=(key:keyof ShopBranding,text:string)=>setValue(prev=>({...prev,[key]:text}));
  async function updateLogo(e:React.ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];if(!file)return;
    setError('');try{change('logoDataUrl',await processLogo(file));}catch(err){setError((err as Error).message);}
    e.target.value='';
  }
  async function saveSettings(){
    if(busy)return;
    setError('');setBusy(true);
    try{
      await storeFetch('/shops/'+shopId+'/receipt-settings','PUT',value);
      setSavedDefault(value.defaultTemplate);
      setNotice('দোকানের তথ্য ও প্রিন্ট সেটিংস সেভ হয়েছে।');onSaved(value);
    }catch(err){setError((err as Error).message);}
    finally{setBusy(false);}
  }
  async function submit(e:React.FormEvent){e.preventDefault();await saveSettings();}
  return <div className="store-tools-layout">
    <section className="panel store-tool-card">
      <div className="tool-eyebrow"><ImagePlus size={17}/>দোকানের পরিচিতি ও বিল ডিজাইন</div>
      <h2>দোকানের তথ্য</h2><p className="tool-muted">প্রিন্টের বিলের উপরে এগুলো দেখাবে।</p>
      {error&&<p role="alert" className="alert error">{error}</p>}
      {notice&&<p className="alert success">{notice}</p>}
      <form className="tool-fields" onSubmit={submit}>
        <label>দোকানের নাম<input required maxLength={100} value={value.name} onChange={e=>change('name',e.target.value)}/></label>
        <label>দোকানের ঠিকানা<textarea rows={2} maxLength={260} value={value.address} onChange={e=>change('address',e.target.value)} placeholder="রোড, এলাকা, জেলা"/></label>
        <label>ফোন / যোগাযোগ<input maxLength={45} value={value.phone} onChange={e=>change('phone',e.target.value)} placeholder="+880…"/></label>
        <label>বিলের শেষে বার্তা<input maxLength={160} value={value.footer} onChange={e=>change('footer',e.target.value)}/></label>
        <label>ডিফল্ট প্রিন্ট সাইজ<select value={value.defaultPaper} onChange={e=>change('defaultPaper',e.target.value)}>{paperOptions.map(p=><option value={p.value} key={p.value}>{p.label}</option>)}</select></label>
        <label>ডিফল্ট বিলের ডিজাইন<select aria-label="ডিফল্ট বিলের ডিজাইন" value={value.defaultTemplate} onChange={e=>change('defaultTemplate',e.target.value)}>{templateOptions.map(x=><option value={x.value} key={x.value}>{x.label}</option>)}</select></label>
        <label>দোকানের লোগো (PNG/JPG/WebP)<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>void updateLogo(e)}/></label>
        {value.logoDataUrl&&<div className="logo-control"><img src={value.logoDataUrl} alt="দোকানের লোগো"/><button type="button" className="secondary" onClick={()=>setValue(x=>({...x,logoDataUrl:null}))}>লোগো সরান</button></div>}
        <button className="primary" disabled={busy}><Save size={17}/>{busy?'সেভ হচ্ছে…':'দোকানের তথ্য সেভ করুন'}</button>
      </form>
    </section>
    <section className="panel store-tool-card">
      <div className="tool-eyebrow"><Check size={17}/>বিলের হেডার প্রিভিউ</div>
      <div className="brand-preview">
        {value.logoDataUrl?<img src={value.logoDataUrl} alt="লোগো প্রিভিউ"/>:<span className="brand-preview-placeholder">O</span>}
        <h2>{value.name||'আপনার দোকান'}</h2>
        {value.address&&<p>{value.address}</p>}
        {value.phone&&<p>ফোন: {value.phone}</p>}
        <div className="brand-preview-rule"/>
        <p>INVOICE · #000001</p><strong>৳ 1,250.00</strong>
        <div className="brand-preview-rule"/><p>{value.footer}</p>
      </div>
      <p className="tool-muted">রসিদের মূল ডিজাইন A4/A5/POS সাইজের সঙ্গে স্বয়ংক্রিয়ভাবে মানিয়ে নেবে। প্রিন্ট দেওয়ার সময় কাগজ নির্বাচন করতে পারবেন।</p>
    </section>
    <section className="panel invoice-studio-settings">
      <InvoiceTemplateGallery selected={value.defaultTemplate} defaultValue={savedDefault} onSelect={template=>change('defaultTemplate',template)}/>
      <div className="invoice-settings-preview"><div><h3>{templateOptions.find(x=>x.value===value.defaultTemplate)?.label} — সম্পূর্ণ প্রিভিউ</h3><small>উদাহরণ, এটি আসল বিক্রির বিল নয়</small></div>
        <InvoicePaper bill={{...previewInvoice,storeName:value.name||previewInvoice.storeName,storeAddress:value.address,storePhone:value.phone,storeLogoDataUrl:value.logoDataUrl,footer:value.footer}} template={value.defaultTemplate} paper={value.defaultPaper}/>
      </div>
      <div className="invoice-settings-actions"><small>শুধু মালিক ডিফল্ট পরিবর্তন করতে পারবেন। বিল প্রিন্ট করার সময় অস্থায়ী অন্য ডিজাইনও নেওয়া যাবে।</small><button type="button" className="primary" disabled={busy} onClick={()=>void saveSettings()}><Save size={16}/>{busy?'সেভ হচ্ছে…':'ডিফল্ট হিসেবে সেভ করুন'}</button></div>
    </section>
  </div>;
}
