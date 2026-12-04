import React,{useCallback,useEffect,useState} from 'react';
import {Store,ExternalLink,Copy,PackageCheck,Package,RefreshCw,CheckCircle2,XCircle,Globe,AlertCircle} from 'lucide-react';
import './online-store-settings.css';
import {StorefrontIntegrations} from './StorefrontIntegrations.js';
import {storefrontPublicationState} from '../shared/storefront-policy.js';
const publicationLabels={INACTIVE:'নিষ্ক্রিয় পণ্য — ক্যাটালগে সক্রিয় করুন',UNSUPPORTED_UNIT:'এই ইউনিট অনলাইনে সমর্থিত নয় (শুধু PCS)',UNPUBLISHED:'অপ্রকাশিত — প্রকাশ করলে দেখা যাবে',STORE_DISABLED:'প্রকাশ নির্বাচিত — স্টোর বন্ধ',VISIBLE:'প্রকাশযোগ্য — স্টোর চালু'} as const;
type Settings={slug:string;enabled:boolean;tagline:string;autoPublish:boolean};
type Product={id:string;name:string;sku:string;active:boolean;unitCode:string;published:boolean;availablePieces:number|null};
type Request={id:string;customerName:string;customerPhone:string;customerAddress:string|null;note:string|null;items:Array<{productId:string;name:string;quantity:number;unitPriceMinor:number}>;totalMinor:number;status:'REQUESTED'|'ACCEPTED'|'REJECTED';invoiceId:string|null;createdAt:string};
const money=(p:number)=>'৳'+(p/100).toLocaleString('bn-BD',{minimumFractionDigits:2,maximumFractionDigits:2});
const todayDhaka=()=>new Date(Date.now()+21600000).toISOString().slice(0,10);
async function api<T>(url:string,init:RequestInit={}):Promise<T>{
  const res=await fetch('/api'+url,{...init,credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1',...(init.headers||{})}});
  const result=await res.json().catch(()=>null);
  if(!res.ok)throw new Error(result?.message||'অনুরোধটি সম্পন্ন করা যায়নি');
  return result as T;
}
export function OnlineStoreSettings({shopId}:{shopId:string}){
  const [settings,setSettings]=useState<Settings|null>(null);
  const [savedEnabled,setSavedEnabled]=useState(false);
  const [products,setProducts]=useState<Product[]>([]);
  const [requests,setRequests]=useState<Request[]>([]);
  const [deliveryDates,setDeliveryDates]=useState<Record<string,string>>({});
  const [courierWeights,setCourierWeights]=useState<Record<string,string>>({});
  const [pathaoAutoBook,setPathaoAutoBook]=useState(false);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState<string|null>(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [search,setSearch]=useState('');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const [hasMore,setHasMore]=useState(false);
  const [totalCount,setTotalCount]=useState(0);
  const [publishedCount,setPublishedCount]=useState(0);
  const [selected,setSelected]=useState<string[]>([]);
  const [tab,setTab]=useState<'products'|'requests'|'settings'|'integrations'>('products');
  const load=useCallback(async()=>{
    setLoading(true);setError('');setSelected([]);
    try{
      const prefix='/shops/'+shopId+'/storefront';
      const [conf,catalog,orders,courier]=await Promise.all([
        api<Settings>(prefix+'/settings'),
        api<{products:Product[];hasMore:boolean;page:number;totalCount:number;publishedCount:number}>(prefix+'/products?page='+page+'&search='+encodeURIComponent(query)),
        api<{requests:Request[]}>(prefix+'/requests'),
        api<{provider:'STEADFAST'|'PATHAO';autoBook:boolean}>(prefix+'/courier')
      ]);
      setPathaoAutoBook(courier.provider==='PATHAO'&&courier.autoBook);
      setSettings(conf);setSavedEnabled(conf.enabled);setProducts(catalog.products);setRequests(orders.requests);
      setHasMore(catalog.hasMore);setTotalCount(catalog.totalCount);setPublishedCount(catalog.publishedCount);
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  },[shopId,query,page]);
  useEffect(()=>{void load();},[load]);
  async function save(){
    if(!settings||busy)return;
    setBusy('settings');setError('');setNotice('');
    try{
      const r=await api<Omit<Settings,'slug'>>('/shops/'+shopId+'/storefront/settings',{
        method:'PUT',body:JSON.stringify({enabled:settings.enabled,tagline:settings.tagline,autoPublish:settings.autoPublish})
      });
      setSettings({...settings,...r});setSavedEnabled(r.enabled);setNotice('স্টোর সেটিংস সংরক্ষিত হয়েছে');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(null);}
  }
  async function publish(product:Product){
    if(busy)return;
    setBusy(product.id);setError('');setNotice('');
    try{
      const r=await api<{published:boolean}>('/shops/'+shopId+'/storefront/products/'+product.id,{
        method:'PATCH',body:JSON.stringify({published:!product.published})
      });
      setProducts(list=>list.map(x=>x.id===product.id?{...x,published:r.published}:x));
      setPublishedCount(n=>n+(r.published?1:-1));
      setSelected(ids=>ids.filter(id=>id!==product.id));
    }catch(e){setError((e as Error).message);}
    finally{setBusy(null);}
  }
  async function publishAll(){
    if(busy||loading)return;
    if(!window.confirm('এই দোকানের সব সক্রিয় পিসভিত্তিক পণ্য অনলাইনে প্রকাশ করবেন?'))return;
    setBusy('publish-all');setError('');setNotice('');
    try{
      const result=await api<{publishedCount:number}>('/shops/'+shopId+'/storefront/products/publish-all',{
        method:'POST',body:JSON.stringify({})
      });
      await load();
      setNotice(result.publishedCount+'টি নতুন পণ্য অনলাইনে প্রকাশিত হয়েছে');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(null);}
  }
  async function publishSelected(){
    if(busy||loading)return;
    const targets=products.filter(p=>selected.includes(p.id)&&!p.published&&storefrontPublicationState(p,savedEnabled).canToggle);
    if(!targets.length)return;
    if(!window.confirm(targets.length+'টি নির্বাচিত পণ্য অনলাইনে প্রকাশ করবেন? স্টোর চালু থাকলে ক্রেতারা দেখতে পাবেন।'))return;
    setBusy('bulk-publish');setError('');setNotice('');
    let succeeded=0;
    const failed:string[]=[];
    try{
      for(const product of targets){
        try{
          const r=await api<{published:boolean}>('/shops/'+shopId+'/storefront/products/'+product.id,{
            method:'PATCH',body:JSON.stringify({published:true})
          });
          if(!r.published)throw new Error('প্রকাশ নিশ্চিত হয়নি');
          setProducts(list=>list.map(x=>x.id===product.id?{...x,published:true}:x));
          setPublishedCount(n=>n+1);
          setSelected(ids=>ids.filter(id=>id!==product.id));
          succeeded++;
        }catch(e){failed.push(product.name+': '+(e as Error).message);}
      }
      if(succeeded)setNotice(succeeded+'টি পণ্যের প্রকাশ নির্বাচিত হয়েছে।');
      if(failed.length)setError(failed.length+'টি পণ্য প্রকাশ করা যায়নি। '+failed.join(' · '));
    }finally{setBusy(null);}
  }
  async function handle(request:Request,action:'accept'|'reject'){
    if(busy)return;
    let reason='';
    if(action==='reject'){
      const answer=window.prompt('অর্ডার বাতিলের কারণ (কমপক্ষে ৮ অক্ষর)', 'পণ্য এখন পাওয়া যাচ্ছে না');
      if(answer===null)return;
      reason=answer.trim();
      if(reason.length<8){setError('বাতিলের কারণ অন্তত ৮ অক্ষরের হতে হবে');return;}
    }else{
      const selectedDate=deliveryDates[request.id];
      if(!selectedDate||selectedDate<todayDhaka()){
        setError('অর্ডার গ্রহণের আগে আজ বা পরের একটি ডেলিভারি তারিখ নির্বাচন করুন');return;
      }
      if(pathaoAutoBook){
        const raw=courierWeights[request.id];
        const weight=Number(raw);
        if(!raw||!Number.isFinite(weight)||weight<0.5||weight>10||
          Math.abs(weight*100-Math.round(weight*100))>1e-7){
          setError('Pathao booking-এর জন্য প্যাকেটের প্রকৃত মোট ওজন ০.৫০–১০ কেজি লিখুন');
          return;
        }
        if(!request.customerAddress||request.customerAddress.trim().length<10){
          setError('Pathao-এর জন্য ক্রেতার বিস্তারিত ঠিকানা অন্তত ১০ অক্ষর হতে হবে');
          return;
        }
      }
      if(!window.confirm('নির্বাচিত ডেলিভারি তারিখ '+selectedDate+'-এ Tracked Order তৈরি ও স্টক রিজার্ভ করবেন?'))return;
    }
    setBusy(request.id);setError('');setNotice('');
    try{
      await api('/shops/'+shopId+'/storefront/requests/'+request.id+'/'+action,{
        method:'POST',body:JSON.stringify(action==='reject'?{reason}:{
          expectedDeliveryOn:deliveryDates[request.id],
          ...(pathaoAutoBook?{courierPackageWeightKg:Number(courierWeights[request.id])}:{})
        })
      });
      setNotice(action==='accept'?'Order তৈরি ও স্টক রিজার্ভ হয়েছে':'অনুরোধ বাতিল হয়েছে');
      await load();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(null);}
  }
  const waiting=requests.filter(o=>o.status==='REQUESTED').length;
  const filtered=products;
  const eligible=filtered.filter(p=>!p.published&&storefrontPublicationState(p,savedEnabled).canToggle);
  const url=settings?window.location.origin+'/store/'+settings.slug:'';
  return <section className="oz-admin-online">
    <div className="oz-admin-online-heading"><div><span className="oz-admin-online-kicker"><Globe size={15}/> OZZYL ONLINE STORE</span><h2>আপনার দোকান, এখন অনলাইনেও</h2><p>POS-এর একই পণ্য, একই মূল্যে—আলাদা করে catalog লিখতে হবে না।</p></div><button type="button" className="oz-admin-online-refresh" onClick={()=>void load()} disabled={loading||Boolean(busy)}><RefreshCw size={16}/> রিফ্রেশ</button></div>
    {error&&<div className="oz-admin-online-error" role="alert"><AlertCircle size={18}/>{error}</div>}
    {notice&&<div className="oz-admin-online-notice" role="status"><CheckCircle2 size={18}/>{notice}</div>}
      <div className="oz-admin-online-tabs" role="group" aria-label="অনলাইন স্টোর ব্যবস্থাপনা">
        <button type="button" className={tab==='products'?'selected':''} aria-pressed={tab==='products'} onClick={()=>setTab('products')}><Package size={17}/> প্রকাশিত পণ্য</button>
        <button type="button" className={tab==='requests'?'selected':''} aria-pressed={tab==='requests'} onClick={()=>setTab('requests')}><PackageCheck size={17}/> অনলাইন অর্ডার {waiting>0&&<b>{waiting}</b>}</button>
        <button type="button" className={tab==='settings'?'selected':''} aria-pressed={tab==='settings'} onClick={()=>setTab('settings')}><Store size={17}/> স্টোর সেটিংস</button>
        <button type="button" className={tab==='integrations'?'selected':''} aria-pressed={tab==='integrations'} onClick={()=>setTab('integrations')}><Globe size={17}/> কুরিয়ার ও ডোমেইন</button>
      </div>
    {loading&&!settings?<p>স্টোর সেটিংস লোড হচ্ছে...</p>:settings&&<>
      <div className="oz-admin-online-columns" data-settings-visible={tab==='settings'}>
        <article className="oz-admin-online-card" hidden={tab!=='settings'}>
          <h3><Store size={20}/> স্টোর চালু করুন</h3>
          <div className="oz-admin-online-switch"><div><strong>অনলাইন দোকান</strong><span>ডিফল্টে বন্ধ; কেবল আপনার প্রকাশিত পণ্য দেখা যাবে</span></div><label><input type="checkbox" checked={settings.enabled} onChange={e=>setSettings(s=>s?{...s,enabled:e.target.checked}:s)}/><span>{settings.enabled?'চালু':'বন্ধ'}</span></label></div>
          <div className="oz-admin-online-switch"><div><strong>Auto Publish</strong><span>স্টোর চালু থাকলে নতুন যোগ্য পণ্য স্বয়ংক্রিয়ভাবে প্রকাশ; পুরোনো পণ্যের সিদ্ধান্ত অপরিবর্তিত</span></div><label><input type="checkbox" checked={settings.autoPublish} onChange={e=>setSettings(s=>s?{...s,autoPublish:e.target.checked}:s)}/><span>{settings.autoPublish?'চালু':'বন্ধ'}</span></label></div>
          <label className="oz-admin-online-field">স্টোরের সংক্ষিপ্ত পরিচিতি<textarea rows={2} maxLength={220} value={settings.tagline} onChange={e=>setSettings(s=>s?{...s,tagline:e.target.value}:s)} placeholder="আপনার দোকানের বিশেষত্ব লিখুন"/></label>
          <button type="button" className="oz-admin-online-primary" onClick={()=>void save()} disabled={Boolean(busy)}>{busy==='settings'?'সেভ হচ্ছে...':'সেটিংস সংরক্ষণ'}</button>
        </article>
        <article className="oz-admin-online-card">
          <h3><Globe size={20}/> দোকানের লিংক</h3>
          <div className="oz-admin-online-url">{url}</div>
          <div className="oz-admin-online-actions"><button type="button" onClick={()=>{void navigator.clipboard.writeText(url).then(()=>setNotice('লিংক কপি হয়েছে')).catch(()=>setError('লিংক কপি করা যায়নি'));}}><Copy size={16}/> লিংক কপি</button>
          <a href={'/store/'+settings.slug} target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/> স্টোর দেখুন</a></div>
          <div className="oz-admin-online-stats"><div><strong>{totalCount}</strong><small>ক্যাটালগ পণ্য</small></div><div><strong>{publishedCount}</strong><small>প্রকাশ নির্বাচিত</small></div><div><strong>{waiting}</strong><small>অপেক্ষমাণ অনুরোধ</small></div></div>
        </article>
      </div>
      {tab==='products'&&<article className="oz-admin-online-card">
        <div className="oz-admin-online-listhead"><div><h3>অনলাইনে পণ্য প্রকাশ</h3><p>কোন পণ্য অনলাইনে দেখা যাবে, তা নির্বাচন করুন।</p></div><form onSubmit={e=>{e.preventDefault();if(busy||loading)return;setSelected([]);setPage(1);setQuery(search.trim());}} className="oz-admin-online-find"><input placeholder="নাম বা SKU দিয়ে খুঁজুন" value={search} onChange={e=>setSearch(e.target.value)}/><button type="submit" disabled={loading||Boolean(busy)}>খুঁজুন</button></form></div>
        {!savedEnabled&&<p className="oz-admin-online-help" role="status">অনলাইন স্টোর বর্তমানে বন্ধ। পণ্য প্রকাশ নির্বাচনের পর স্টোর চালু করে সেটিংস সংরক্ষণ করুন।</p>}
        {settings.enabled!==savedEnabled&&<p className="oz-admin-online-help" role="status">স্টোর চালু/বন্ধের পরিবর্তন এখনো সংরক্ষণ করা হয়নি।</p>}
        <div className="oz-admin-online-bulk">
          <label><input type="checkbox" aria-label="এই পৃষ্ঠার প্রকাশযোগ্য পণ্য নির্বাচন" checked={eligible.length>0&&eligible.every(p=>selected.includes(p.id))} disabled={loading||Boolean(busy)||!eligible.length} onChange={e=>setSelected(e.target.checked?eligible.map(p=>p.id):[])}/> এই পৃষ্ঠার প্রকাশযোগ্য পণ্য নির্বাচন</label>
          <button type="button" className="oz-admin-online-primary" disabled={loading||Boolean(busy)||!selected.length} onClick={()=>void publishSelected()}>{busy==='bulk-publish'?'প্রকাশ হচ্ছে...':selected.length+'টি নির্বাচিত পণ্য প্রকাশ'}</button>
        </div>
        <div className="oz-admin-online-actions">
          <button type="button" className="oz-admin-online-primary" disabled={Boolean(busy)||loading} onClick={()=>void publishAll()}><PackageCheck size={16}/>{busy==='publish-all'?'প্রকাশ হচ্ছে...':'সব যোগ্য পণ্য প্রকাশ করুন'}</button>
        </div>
        {totalCount>0&&publishedCount===0&&<p className="oz-admin-online-help" role="status">ক্যাটালগে পণ্য আছে, কিন্তু কোনো পণ্য অনলাইনে প্রকাশিত হয়নি।</p>}
        <div className="oz-admin-online-products">{filtered.map(p=>{
          const state=storefrontPublicationState(p,savedEnabled);
          return <div className="oz-admin-online-product" key={p.id}><div className="oz-admin-online-product-info">{!p.published&&state.canToggle&&<input type="checkbox" aria-label={p.name+' নির্বাচন'} checked={selected.includes(p.id)} disabled={loading||Boolean(busy)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,p.id]:ids.filter(id=>id!==p.id))}/>}<div><strong>{p.name}</strong><small>{p.sku||'SKU নেই'} · {p.unitCode} · {p.availablePieces===null?'স্টক ট্র্যাকিং বন্ধ':'বিক্রয়যোগ্য '+p.availablePieces+'টি'}</small><small>{publicationLabels[state.reason]}{state.reason==='VISIBLE'&&p.availablePieces===0?' · স্টক শেষ':''}</small></div></div><label><input type="checkbox" aria-label={p.name+' অনলাইন প্রকাশ'} checked={p.published} disabled={loading||Boolean(busy)||!state.canToggle} onChange={()=>void publish(p)}/><span>{p.published?'প্রকাশ নির্বাচিত':'প্রকাশ করুন'}</span></label></div>;
        })}
          {filtered.length===0&&<p>এখানে কোনো পণ্য পাওয়া যায়নি।</p>}</div>
        <div className="oz-admin-online-pages"><button type="button" disabled={page===1||loading||Boolean(busy)} onClick={()=>setPage(p=>p-1)}>আগের পৃষ্ঠা</button><span>পৃষ্ঠা {page}</span><button type="button" disabled={!hasMore||loading||Boolean(busy)} onClick={()=>setPage(p=>p+1)}>পরের পৃষ্ঠা</button></div>
        <p className="oz-admin-online-help">শুধু সক্রিয় PCS পণ্য প্রথম সংস্করণে অনলাইনে প্রকাশ করা যাবে। পণ্যের দাম, নাম ও স্টক POS Catalog থেকেই নিয়ন্ত্রিত হবে।</p>
      </article>}
      {tab==='requests'&&<article className="oz-admin-online-card">
        <div className="oz-admin-online-listhead"><div><h3>অনলাইন অর্ডার অনুরোধ</h3><p>গ্রহণ করলে বিদ্যমান Tracked Order ও স্টক রিজার্ভেশন ব্যবহার হবে।</p></div></div>
        {requests.length===0?<p>এখনো কোনো অনলাইন অর্ডার নেই।</p>:<div className="oz-admin-online-requests">{requests.map(r=><div className="oz-admin-online-request" key={r.id}>
          <div className="oz-admin-online-request-head"><div><strong>{r.customerName}</strong><span>{r.customerPhone} · {new Date(r.createdAt).toLocaleString('bn-BD')}</span></div><b className={'oz-admin-online-status status-'+r.status.toLowerCase()}>{r.status}</b></div>
          <p>{r.customerAddress||'ঠিকানা দেওয়া নেই'}</p>
          <ul>{r.items.map((i,index)=><li key={index}>{i.name} × {i.quantity} <b>{money(i.quantity*i.unitPriceMinor)}</b></li>)}</ul>
          {r.status==='REQUESTED'&&<label className="oz-admin-online-delivery-date">প্রত্যাশিত ডেলিভারি তারিখ<input type="date" min={todayDhaka()} value={deliveryDates[r.id]??''} onChange={e=>setDeliveryDates(current=>({...current,[r.id]:e.target.value}))}/></label>}
          {r.status==='REQUESTED'&&pathaoAutoBook&&<label className="oz-admin-online-delivery-date">Pathao পার্সেলের প্রকৃত মোট ওজন (কেজি)<input type="number" inputMode="decimal" min="0.5" max="10" step="0.01" placeholder="প্যাকিংয়ের পরে প্রকৃত ওজন লিখুন" value={courierWeights[r.id]??''} onChange={e=>setCourierWeights(current=>({...current,[r.id]:e.target.value}))}/><small>০.৫০–১০ কেজি · ভুল ওজন দিয়ে courier পাঠাবেন না</small></label>}
          <div className="oz-admin-online-request-foot"><strong>মোট {money(r.totalMinor)}</strong>
          {r.status==='REQUESTED'&&<div><button type="button" className="accept" disabled={Boolean(busy)||!deliveryDates[r.id]} onClick={()=>void handle(r,'accept')}><CheckCircle2 size={15}/> গ্রহণ</button><button type="button" className="reject" disabled={Boolean(busy)} onClick={()=>void handle(r,'reject')}><XCircle size={15}/> বাতিল</button></div>}
          {r.invoiceId&&<span>Invoice: {r.invoiceId}</span>}</div>
        </div>)}</div>}
      </article>}
    </>}
    <div hidden={tab!=='integrations'}><StorefrontIntegrations shopId={shopId}/></div>
  </section>;
}
