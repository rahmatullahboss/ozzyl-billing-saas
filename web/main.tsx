import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Plus, Receipt, Users, BarChart3, LogOut, Wallet, Printer, Trash2, Shield, ChevronRight, CalendarDays, ShoppingBag, X, RefreshCw, Package, Settings2, LayoutDashboard} from 'lucide-react';
import {calculateLines,takaToMinor,formatBDT} from '../src/money.js';
import './brand-tokens.css';
import './style.css';
import './staff.css';
import './platform.css';
import {SecureAuth} from './SecureAuth.js';
import {LandingPage} from './LandingPage.js';
import {ProductCatalog,BrandingSettings,listCatalog,paperOptions,type ShopProduct,type PrintPaper,type ReceiptTemplate} from './StoreTools.js';
import {InvoicePaper,InvoiceTemplateGallery} from './InvoiceTemplates.js';
import './receipt-enhancements.css';
import './invoice-templates.css';
import {ReportInsights,type ReportVisualData} from './ReportInsights.js';
import {OwnerDashboard} from './SaaSDashboard.js';
import './saas-refresh.css';
import './brand-theme.css';

type Shop={id:string;name:string;role:'OWNER'|'CASHIER';activeUntil:string};
type Session={user:{id:string;name:string;email:string};shops:Shop[];isPlatformAdmin:boolean};
type PlatformShop={id:string;slug:string;name:string;ownerEmail:string;activeUntil:string;createdAt:string;status:'ACTIVE'|'EXPIRED'};
type Bill={id:string;number:string;status:string;totalMinor:number;issuedAt:string;cashierName?:string};
type ReceiptData=Bill&{storeName:string;storeAddress:string;storePhone:string;storeLogoDataUrl:string|null;footer:string;defaultPaper:PrintPaper;defaultTemplate?:ReceiptTemplate;lines:{description:string;quantity:string;unitPriceMinor:number;lineTotalMinor:number}[];payments:{method:string;amountMinor:number}[]};
type Today={date:string;count:number;totalMinor:number;bills:Bill[]};
type Report=ReportVisualData&{bills:Bill[];truncated:boolean};
type Row={id:string;description:string;quantity:string;price:string;productId?:string};
const day=()=>new Date(Date.now()+21600000).toISOString().slice(0,10);
const dayOffset=(n:number)=>new Date(Date.now()+21600000-n*86400000).toISOString().slice(0,10);
const mkRow=():Row=>({id:crypto.randomUUID(),description:'',quantity:'1',price:''});
const dateText=(v:string)=>new Date(v).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
const methodName=(v:string)=>v==='CASH'?'নগদ':v==='MANUAL_MOBILE'?'মোবাইল ব্যাংকিং':'ব্যাংক';
async function api<T>(url:string,opts:RequestInit={}):Promise<T>{
  const res=await fetch('/api'+url,{...opts,credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1',...(opts.headers||{})}});
  const data=await res.json().catch(()=>({message:'সার্ভার পাওয়া যায়নি'}));
  if(!res.ok)throw new Error(data.message||'অনুরোধ ব্যর্থ');
  return data as T;
}
const post=<T,>(url:string,body:unknown,headers?:Record<string,string>)=>api<T>(url,{method:'POST',body:JSON.stringify(body),headers});

function App(){
  const [session,setSession]=useState<Session|null>(null),[loading,setLoading]=useState(true);
  const [view,setView]=useState<'dashboard'|'billing'|'today'|'reports'|'staff'|'catalog'|'branding'|'platform'>('billing');
  const [shopId,setShopId]=useState('');
  const [rows,setRows]=useState<Row[]>([mkRow()]);
  const [method,setMethod]=useState('CASH');
  const [receipt,setReceipt]=useState<ReceiptData|null>(null);
  const [products,setProducts]=useState<ShopProduct[]>([]);
  const [scanValue,setScanValue]=useState(''),[scanBusy,setScanBusy]=useState(false);
  const [printPaper,setPrintPaper]=useState<PrintPaper>('POS80');
  const [printTemplate,setPrintTemplate]=useState<ReceiptTemplate>('classic');
  const [today,setToday]=useState<Today|null>(null);
  const [report,setReport]=useState<Report|null>(null);
  const [reportLoading,setReportLoading]=useState(false);
  const reportRequest=useRef(0);
  const [from,setFrom]=useState(dayOffset(6)),[to,setTo]=useState(day());
  const [staff,setStaff]=useState<{id:string;display_name:string;email:string;email_verified_at:string|null;role:string;active:boolean}[]>([]);
  const [addStaff,setAddStaff]=useState(false);
  const [platformShops,setPlatformShops]=useState<PlatformShop[]>([]);
  const pendingRenewal=useRef<Map<string,{key:string;body:{days:number;reason:string}}>>(new Map());
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const inFlight=useRef<{key:string;body:unknown}|null>(null);
  const shop=session?.shops.find(x=>x.id===shopId)??session?.shops[0];
  const owner=shop?.role==='OWNER';
  const total=useMemo(()=>{
    try{return calculateLines(rows.map(r=>({description:r.description,quantity:r.quantity,unitPriceMinor:takaToMinor(r.price)}))).totalMinor;}
    catch{return null;}
  },[rows]);
  async function identify(){try{const me=await api<Session>('/me');setSession(me);setShopId(me.shops[0]?.id||'');setView('billing');setReceipt(null);setReport(null);setToday(null);setError('');}catch{setSession(null);setView('billing');}finally{setLoading(false);}}
  useEffect(()=>{void identify();},[]);
  useEffect(()=>{if(!shop)return;
    if(view==='today')api<Today>('/shops/'+shop.id+'/my/today').then(setToday).catch(e=>setError(e.message));
    if(view==='reports'&&owner)void refreshReport();
    if(view==='dashboard'&&owner)void refreshReport(dayOffset(6),day());
    if(view==='staff'&&owner)void refreshStaff();
    if(view==='platform'&&session?.isPlatformAdmin)void refreshPlatform();
    if(view==='billing')void loadProducts();
  },[view,shop?.id]);
  async function loadProducts(){if(!shop)return;try{setProducts(await listCatalog(shop.id));}catch(e){setError((e as Error).message);}}
  async function refreshReport(start=from,end=to){
    if(!shop)return;
    const requestId=++reportRequest.current;
    setReportLoading(true);setReport(null);setError('');
    try{
      const result=await api<Report>('/shops/'+shop.id+'/reports?from='+encodeURIComponent(start)+'&to='+encodeURIComponent(end));
      if(requestId===reportRequest.current)setReport(result);
    }catch(e){if(requestId===reportRequest.current)setError((e as Error).message);}
    finally{if(requestId===reportRequest.current)setReportLoading(false);}
  }
  function quickReport(days:number){
    const start=dayOffset(days-1),end=day();
    setFrom(start);setTo(end);void refreshReport(start,end);
  }
  async function refreshStaff(){if(!shop)return;try{const r=await api<{staff:typeof staff}>('/shops/'+shop.id+'/staff');setStaff(r.staff);}catch(e){setError((e as Error).message);}}
  async function refreshPlatform(){
    if(!session?.isPlatformAdmin)return;
    try{const result=await api<{shops:PlatformShop[]}>('/platform/shops');setPlatformShops(result.shops);}
    catch(e){setError((e as Error).message);}
  }
  async function extendSubscription(target:PlatformShop){
    if(!session?.isPlatformAdmin)return;
    let pending=pendingRenewal.current.get(target.id);
    if(!pending){
      const daysInput=window.prompt('কত দিন মেয়াদ বাড়াবেন? (১–৩৬৫)', '30');
      if(daysInput===null)return;
      const days=Number(daysInput);
      if(!Number.isInteger(days)||days<1||days>365){setError('১ থেকে ৩৬৫ দিনের পূর্ণসংখ্যা দিন।');return;}
      const reason=window.prompt('অনুমোদনের কারণ লিখুন (অন্তত ৮ অক্ষর):');
      if(!reason||reason.trim().length<8){setError('মেয়াদ বৃদ্ধির কারণ লিখতে হবে।');return;}
      pending={key:crypto.randomUUID(),body:{days,reason:reason.trim()}};
      pendingRenewal.current.set(target.id,pending);
    }
    try{
      await post('/platform/shops/'+target.id+'/subscription/extend',pending.body,{'idempotency-key':pending.key});
      pendingRenewal.current.delete(target.id);
      setNotice('মেয়াদ বাড়ানো হয়েছে; অডিট হিস্টরিতে রেকর্ড রয়েছে।');
      await refreshPlatform();
    }catch(e){setError((e as Error).message+' — একই অনুরোধ আবার পাঠাতে “মেয়াদ বাড়ান” চাপুন।');}
  }

  function update(id:string,key:keyof Row,value:string){if(inFlight.current)return;setRows(prev=>prev.map(r=>r.id===id?{...r,[key]:value,...(key==='description'?{productId:undefined}:{})}:r));}
  function reset(){inFlight.current=null;setRows([mkRow()]);setMethod('CASH');setReceipt(null);setError('');setNotice('');}
  function chooseProduct(rowId:string,productId:string){
    const match=products.find(p=>p.id===productId);if(!match||inFlight.current)return;
    setRows(prev=>prev.map(r=>r.id===rowId?{...r,productId:match.id,description:match.name,price:(match.unitPriceMinor/100).toFixed(2)}:r));
  }
  async function scanProduct(){
    if(!shop||scanBusy||inFlight.current)return;
    const code=scanValue.trim().toUpperCase();setScanValue('');
    if(!code)return;
    setScanBusy(true);setError('');
    try{
      const result=await api<{product:ShopProduct}>('/shops/'+shop.id+'/products/scan/'+encodeURIComponent(code));
      const p=result.product;
      if(p.trackStock&&p.stockOnHand<1)throw Error('পর্যাপ্ত স্টক নেই: '+p.name+' — আছে ০ পিস');
      setRows(current=>{
        const prior=current.find(r=>r.productId===p.id);
        if(prior)return current.map(r=>r.id===prior.id?{...r,quantity:String(Number(r.quantity)+1)}:r);
        const empty=current.find(r=>!r.description.trim()&&!r.productId);
        if(empty)return current.map(r=>r.id===empty.id?{...r,productId:p.id,description:p.name,quantity:'1',price:(p.unitPriceMinor/100).toFixed(2)}:r);
        return [...current,{...mkRow(),productId:p.id,description:p.name,quantity:'1',price:(p.unitPriceMinor/100).toFixed(2)}];
      });
    }catch(e){setError((e as Error).message)}finally{setScanBusy(false)}
  }
  async function submit(){
    if(!shop||busy)return;setBusy(true);setError('');
    try{
      if(!inFlight.current){
        const lines=rows.map(r=>({description:r.description.trim(),quantity:r.quantity,unitPriceMinor:takaToMinor(r.price),...(r.productId?{productId:r.productId}:{})}));
        const info=calculateLines(lines);
        if(info.totalMinor<=0)throw Error('বিলের মোট শূন্য নয়');
        inFlight.current={key:crypto.randomUUID(),body:{lines,payments:[{method,amountMinor:info.totalMinor}]}};
      }
      const bill=await post<Bill>('/shops/'+shop.id+'/bills',inFlight.current.body,{'idempotency-key':inFlight.current.key});
      const printed=await api<ReceiptData>('/shops/'+shop.id+'/bills/'+bill.id+'/receipt');
      setReceipt(printed);setPrintPaper(printed.defaultPaper||'POS80');setPrintTemplate(printed.defaultTemplate||'classic');
      inFlight.current=null;setNotice('বিল নিরাপদে সেভ হয়েছে।');
    }catch(e){setError((e as Error).message+' — আগের অনুরোধটি একই বিল হিসেবে রিট্রাই করা যাবে।');}
    finally{setBusy(false);}
  }
  async function openBill(id:string){if(!shop)return;try{const printed=await api<ReceiptData>('/shops/'+shop.id+'/bills/'+id+'/receipt');setReceipt(printed);setPrintPaper(printed.defaultPaper||'POS80');setPrintTemplate(printed.defaultTemplate||'classic');}catch(e){setError((e as Error).message);}}
  async function resendStaffInvitation(userId:string){
    if(!shop||!owner)return;
    setError('');
    try{
      await post('/shops/'+shop.id+'/staff/'+userId+'/resend-invitation',{});
      setNotice('আমন্ত্রণের ইমেইল আবার পাঠানো হয়েছে।');
    }catch(e){setError((e as Error).message);}
  }
  async function disableStaff(userId:string,displayName:string){
    if(!shop||!owner||!window.confirm(displayName+'-এর ক্যাশিয়ার অ্যাক্সেস বন্ধ করবেন?'))return;
    try{await post('/shops/'+shop.id+'/staff/'+userId+'/disable',{});setNotice('কর্মচারীর অ্যাক্সেস বন্ধ হয়েছে।');await refreshStaff();}
    catch(e){setError((e as Error).message);}
  }
  async function voidBill(){if(!owner||!shop||!receipt)return;const reason=window.prompt('বিল বাতিলের কারণ লিখুন:');if(!reason)return;
    try{await post('/shops/'+shop.id+'/bills/'+receipt.id+'/void',{reason});setReceipt(null);setNotice('বিল বাতিল করা হয়েছে।');await refreshReport();}
    catch(e){setError((e as Error).message);}
  }
  if(loading)return <div className="loading">Ozzyl Billing চালু হচ্ছে…</div>;
  if(!session){
    // Public homepage is separate from authenticated billing and token-based auth flows.
    const authPath=/^\/(login|signup)\/?$/.test(window.location.pathname);
    const authHash=/^#(?:signup$|(?:verify|invite|reset)=)/.test(window.location.hash);
    return authPath||authHash?<SecureAuth done={identify}/>:<LandingPage/>;
  }
  if(!shop)return <div className="empty">দোকান পাওয়া যায়নি</div>;
  return <>
  <div className="app">
    <aside className="sidebar">
      <div className="brand"><span className="brandmark">O</span><div><strong>OZZYL</strong><small>BILLING SAAS</small></div></div>
      <div className="store-label">আপনার দোকান</div>
      <div className="store-switch"><ShoppingBag size={18}/><div><strong>{shop.name}</strong><small>{owner?'দোকানের মালিক':'ক্যাশিয়ার'}</small></div></div>
      <nav>
        {owner&&<button className={view==='dashboard'?'active':''} onClick={()=>setView('dashboard')}><LayoutDashboard size={18}/>ড্যাশবোর্ড</button>}
        <button className={view==='billing'?'active':''} onClick={()=>setView('billing')}><Plus size={18}/>নতুন বিল</button>
        <button className={view==='today'?'active':''} onClick={()=>setView('today')}><Receipt size={18}/>আমার আজকের হিসাব</button>
        {owner&&<><button className={view==='reports'?'active':''} onClick={()=>setView('reports')}><BarChart3 size={18}/>সম্পূর্ণ রিপোর্ট</button>
          <button className={view==='staff'?'active':''} onClick={()=>setView('staff')}><Users size={18}/>কর্মচারী</button>
          <button className={view==='catalog'?'active':''} onClick={()=>setView('catalog')}><Package size={18}/>পণ্য তালিকা</button>
          <button className={view==='branding'?'active':''} onClick={()=>setView('branding')}><Settings2 size={18}/>দোকান ও বিল ডিজাইন</button></>}
        {session.isPlatformAdmin&&<button className={view==='platform'?'active':''} onClick={()=>setView('platform')}><Shield size={18}/>SaaS Super Admin</button>}
      </nav>
      <div className="sidebar-bottom"><span><Shield size={15}/>{owner?'OWNER ACCESS':'CASHIER ACCESS'}</span><button onClick={()=>post('/auth/logout',{}).then(()=>{window.history.replaceState(null,'','/login');setSession(null);setReceipt(null);})}><LogOut size={18}/>লগআউট</button></div>
    </aside>
    <main className="content">
      <header className="topbar"><div className="location">দোকান <ChevronRight size={14}/> {view==='dashboard'?'ড্যাশবোর্ড':view==='billing'?'নতুন বিল':view==='today'?'আজকের হিসাব':view==='reports'?'সম্পূর্ণ রিপোর্ট':view==='staff'?'কর্মচারী':view==='catalog'?'পণ্য তালিকা':view==='branding'?'দোকান ও বিল ডিজাইন':'SaaS Super Admin'}</div><div className="profile"><span className="avatar">{session.user.name.slice(0,1)}</span><div><strong>{session.user.name}</strong><small>{owner?'Owner':'Cashier'}</small></div></div></header>
      <div className="page">
        {error&&<div role="alert" className="alert error">{error}<button onClick={()=>setError('')}>বন্ধ</button></div>}
        {notice&&<div className="alert success">{notice}</div>}
        {view==='dashboard'&&owner&&<OwnerDashboard shopName={shop.name} report={report} loading={reportLoading} openBilling={()=>setView('billing')} openReports={()=>setView('reports')} openSettings={()=>setView('branding')} openBill={openBill}/>}
        {view==='billing'&&<>
          <div className="heading"><div><div className="eyebrow">QUICK BILLING</div><h1>নতুন বিল তৈরি করুন</h1><p>পণ্যের নাম, পরিমাণ ও দাম দিলেই বিল প্রস্তুত।</p></div><span className="date-tag"><CalendarDays size={16}/>{new Date().toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'long',year:'numeric'})}</span></div>
          <section className="panel" style={{marginBottom:14,padding:14}}><label htmlFor="scan-product-code"><strong>বারকোড স্ক্যান করুন</strong></label><div style={{display:'flex',gap:10,marginTop:8}}><input id="scan-product-code" aria-label="বারকোড স্ক্যান" placeholder="Code 128 স্ক্যান করুন অথবা কোড লিখে Enter দিন" value={scanValue} disabled={scanBusy||!!inFlight.current} onChange={e=>setScanValue(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void scanProduct();}}}/><button type="button" className="secondary" disabled={scanBusy||!!inFlight.current} onClick={()=>void scanProduct()}>যোগ করুন</button></div><p>স্ক্যান করা পণ্য বিলে যোগ হবে; স্টক শুধু বিল কনফার্ম হলে কমবে।</p></section>
          <div className="bill-grid">
            <section className="panel formpanel"><div className="panel-top"><div><h2>বিলের বিবরণ</h2><p>সেভ করা পণ্য বা ফ্রি-টেক্সট সেবা ব্যবহার করুন</p></div><span className="itemcounter">{rows.length} টি আইটেম</span></div>
              <div className="line-head"><span>পণ্য / সেবার নাম</span><span>পরিমাণ</span><span>একক দাম (৳)</span><span></span></div>
              {rows.map((r,i)=><div className="itemline" key={r.id}>
                <div className="item-description"><input aria-label="পণ্যের নাম" placeholder={'আইটেম '+(i+1)+' এর নাম'} value={r.description} disabled={!!inFlight.current} onChange={e=>update(r.id,'description',e.target.value)}/>
                  {products.length>0&&<select aria-label="সেভ করা পণ্য" value={r.productId||''} disabled={!!inFlight.current} onChange={e=>{if(e.target.value)chooseProduct(r.id,e.target.value);else setRows(prev=>prev.map(x=>x.id===r.id?{...x,productId:undefined}:x));}}><option value="">সেভ করা পণ্য বাছুন…</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} — {formatBDT(p.unitPriceMinor)} {p.trackStock?' (স্টক '+p.stockOnHand+')':''}</option>)}</select>}</div>
                <input aria-label="পরিমাণ" inputMode="decimal" value={r.quantity} disabled={!!inFlight.current} onChange={e=>update(r.id,'quantity',e.target.value)}/>
                <input aria-label="দাম" inputMode="decimal" placeholder="0.00" value={r.price} disabled={!!inFlight.current} onChange={e=>update(r.id,'price',e.target.value)}/>
                <button className="icon-btn" disabled={rows.length===1||!!inFlight.current} title="সরান" onClick={()=>setRows(x=>x.filter(z=>z.id!==r.id))}><Trash2 size={16}/></button>
              </div>)}
              <button className="addline" disabled={!!inFlight.current} onClick={()=>setRows(x=>[...x,mkRow()])}><Plus size={16}/>আরেকটি আইটেম যোগ করুন</button>
            </section>
            <section className="panel summarypanel"><h2>বিলের সারাংশ</h2><div className="summary-label"><span>মোট আইটেম</span><strong>{rows.length}</strong></div><div className="summary-label"><span>ডিসকাউন্ট</span><strong>৳0.00</strong></div><hr/>
              <div className="grand-label">সর্বমোট</div><div className="grand-total">{total===null?'—':formatBDT(total)}</div><div className="payment-label">পেমেন্ট পদ্ধতি</div>
              <select value={method} disabled={!!inFlight.current} onChange={e=>setMethod(e.target.value)}><option value="CASH">নগদ টাকা</option><option value="MANUAL_MOBILE">মোবাইল ব্যাংকিং (ম্যানুয়াল)</option><option value="MANUAL_BANK">ব্যাংক (ম্যানুয়াল)</option></select>
              <p className="manual-note">মোবাইল/ব্যাংক পেমেন্টের সত্যতা স্বয়ংক্রিয়ভাবে যাচাই হয় না।</p>
              <button className="primary submit" disabled={busy||total===null||total<=0} onClick={submit}><Receipt size={18}/>{busy?'সেভ হচ্ছে…':inFlight.current?'আগের বিল রিট্রাই করুন':'বিল কনফার্ম করুন'}</button>
              <button className="clearbtn" disabled={busy} onClick={reset}><RefreshCw size={15}/>নতুন করে শুরু</button><div className="protection"><Shield size={16}/>একই অনুরোধে ডুপ্লিকেট বিল তৈরি হয় না।</div>
            </section>
          </div>
        </>}
        {view==='today'&&<><div className="heading"><div><div className="eyebrow">MY ACTIVITY</div><h1>আমার আজকের হিসাব</h1><p>শুধু আপনার নিজের বিলগুলো।</p></div><button className="secondary" onClick={()=>api<Today>('/shops/'+shop.id+'/my/today').then(setToday)}>রিফ্রেশ</button></div>
          <div className="metrics"><Stat title="আমার বিল" value={String(today?.count??'—')}/><Stat title="আমার বিক্রি" value={today?formatBDT(today.totalMinor):'—'}/></div><BillTable bills={today?.bills||[]} open={openBill}/></>}
        {view==='reports'&&owner&&<><div className="heading"><div><div className="eyebrow">OWNER ONLY</div><h1>দোকানের সম্পূর্ণ হিসাব</h1><p>এটি বিক্রির হিসাব, লাভের হিসাব নয়।</p></div></div>
          <div className="filters"><label>শুরু<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>শেষ<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><button className="primary" disabled={reportLoading} onClick={()=>void refreshReport()}>রিপোর্ট দেখুন</button><button className="secondary" onClick={()=>{window.location.href="/api/shops/"+shop.id+"/reports/export.csv?from="+encodeURIComponent(report?.from??from)+"&to="+encodeURIComponent(report?.to??to);}}>CSV ডাউনলোড</button></div>
          <div className="insight-shortcuts" aria-label="দ্রুত তারিখ নির্বাচন"><button onClick={()=>quickReport(1)}>আজ</button><button onClick={()=>quickReport(7)}>গত ৭ দিন</button><button onClick={()=>quickReport(30)}>গত ৩০ দিন</button></div>
          {reportLoading&&<p className="insight-loading" role="status">বিক্রির চার্ট তৈরি হচ্ছে…</p>}
          <ReportInsights report={report} loading={reportLoading}/>
          <h2 className="sectiontitle">বিলের তালিকা</h2><BillTable bills={report?.bills||[]} open={openBill}/>{report?.truncated&&<p>প্রথম ৫০০টি বিল দেখানো হয়েছে।</p>}
        </>}
        {view==='staff'&&owner&&<><div className="heading"><div><div className="eyebrow">TEAM</div><h1>কর্মচারী</h1><p>ক্যাশিয়ার শুধু নিজের আজকের হিসাব দেখতে পারবে।</p></div><button className="primary" onClick={()=>setAddStaff(true)}><Plus size={16}/>যোগ করুন</button></div>
          <section className="panel breakdown">{staff.map(s=><div className="break-row" key={s.id}><span><strong>{s.display_name}</strong><small>{s.email} · {s.role}</small></span><span className="staff-actions"><span className="status">{s.active?'সক্রিয়':s.email_verified_at?'বন্ধ':'আমন্ত্রণ বাকি'}</span>{s.role==='CASHIER'&&!s.active&&!s.email_verified_at&&<button className="secondary" onClick={()=>resendStaffInvitation(s.id)}>আবার আমন্ত্রণ</button>}{s.role==='CASHIER'&&(s.active||!s.email_verified_at)&&<button className="danger-btn" onClick={()=>disableStaff(s.id,s.display_name)}>{s.active?'অ্যাক্সেস বন্ধ':'আমন্ত্রণ বাতিল'}</button>}</span></div>)}</section>
          {addStaff&&<AddStaff shopId={shop.id} close={()=>setAddStaff(false)} done={()=>{setAddStaff(false);void refreshStaff();}}/>}
        </>}
        {view==='catalog'&&owner&&<><div className="heading"><div><div className="eyebrow">SAVED ITEMS</div><h1>পণ্য তালিকা</h1><p>একবার সেভ করুন, পরের প্রতিটি বিলে ব্যবহার করুন।</p></div></div><ProductCatalog shopId={shop.id} onSaved={()=>void loadProducts()}/></>}
        {view==='branding'&&owner&&<><div className="heading"><div><div className="eyebrow">RECEIPT STUDIO</div><h1>দোকান ও বিল ডিজাইন</h1><p>লোগো, যোগাযোগ, বার্তা এবং প্রিন্টের আকার ঠিক করুন।</p></div></div><BrandingSettings shopId={shop.id} onSaved={profile=>{setSession(current=>current?{...current,shops:current.shops.map(s=>s.id===shop.id?{...s,name:profile.name}:s)}:current);setPrintPaper(profile.defaultPaper);setPrintTemplate(profile.defaultTemplate);}}/></>}
        {view==='platform'&&session.isPlatformAdmin&&<>
          <div className="heading"><div><div className="eyebrow">PLATFORM CONTROL</div><h1>SaaS Super Admin</h1><p>দোকানের সাবস্ক্রিপশন ও মেয়াদ। বিক্রির বিস্তারিত এখানে দেখানো হয় না।</p></div><button className="secondary" onClick={refreshPlatform}><RefreshCw size={16}/>রিফ্রেশ</button></div>
          <section className="panel tablepanel"><div className="table-scroll"><table className="platform-table">
            <thead><tr><th>দোকান</th><th>মালিকের ইমেইল</th><th>অবস্থা</th><th>মেয়াদ</th><th>ম্যানেজ</th></tr></thead>
            <tbody>{platformShops.map(s=><tr key={s.id}><td><strong>{s.name}</strong><small className="platform-slug">{s.slug}</small></td><td>{s.ownerEmail}</td><td><span className={'status '+(s.status==='ACTIVE'?'posted':'voided')}>{s.status==='ACTIVE'?'সক্রিয়':'মেয়াদ শেষ'}</span></td><td>{dateText(s.activeUntil)}</td><td><button className="secondary platform-extend" onClick={()=>extendSubscription(s)}>মেয়াদ বাড়ান</button></td></tr>)}
              {!platformShops.length&&<tr><td colSpan={5} className="nothing">কোনো দোকান পাওয়া যায়নি</td></tr>}</tbody>
          </table></div></section>
          <p className="platform-warning">ম্যানুয়াল মেয়াদ বৃদ্ধি শুধু অনুমোদিত ও যাচাইকৃত পেমেন্ট/পরীক্ষার জন্য। এটি স্বয়ংক্রিয় পেমেন্ট যাচাই নয়।</p>
        </>}
      </div>
    </main>
  </div>
  {receipt&&<div className="modal-wrap" role="dialog" aria-label="রসিদ"><div className="modal receipt-modal invoice-studio-modal"><div className="modalhead"><h2>ইনভয়েস প্রিভিউ</h2><button className="icon-btn" onClick={()=>setReceipt(null)}><X/></button></div>
    <div className="paper-picker"><label>প্রিন্টের কাগজ<select aria-label="প্রিন্টের কাগজ" value={printPaper} onChange={e=>setPrintPaper(e.target.value as PrintPaper)}>{paperOptions.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}</select></label><small>এখানে ডিজাইন বা কাগজ বদলালে দোকানের সেভ করা ডিফল্ট বদলাবে না। প্রিন্টার ডায়ালগেও একই আকার নির্বাচন করুন।</small></div>
    <div className="invoice-preview-layout"><div className={'receipt-preview format-'+printPaper}><ReceiptView bill={receipt} template={printTemplate} paper={printPaper}/></div><div className="invoice-modal-gallery"><InvoiceTemplateGallery selected={printTemplate} onSelect={setPrintTemplate} compact/></div></div>
    <div className="modal-actions"><button className="secondary" onClick={()=>setReceipt(null)}>বন্ধ</button>{owner&&receipt.status==='POSTED'&&<button className="danger-btn" onClick={voidBill}>বাতিল করুন</button>}<button className="primary" onClick={()=>window.print()}><Printer size={16}/>প্রিন্ট / PDF</button>{view==='billing'&&<button className="secondary" onClick={reset}>পরের বিল</button>}</div></div></div>}
  <div className={'print-only print-'+printPaper}>{receipt&&<ReceiptView bill={receipt} template={printTemplate} paper={printPaper}/>}</div>
  </>;
}
function Stat({title,value}:{title:string;value:string}){return <div className="stat"><div><span>{title}</span><strong>{value}</strong></div><div className="stat-icon"><Wallet size={23}/></div></div>;}
function BillTable({bills,open}:{bills:Bill[];open:(id:string)=>void}){return <section className="panel tablepanel"><div className="table-scroll"><table><thead><tr><th>বিল নং</th><th>তারিখ</th><th>মোট</th><th>স্ট্যাটাস</th><th></th></tr></thead><tbody>{bills.map(b=><tr key={b.id}><td className="bill-no">#{b.number}</td><td>{dateText(b.issuedAt)}</td><td>{formatBDT(b.totalMinor)}</td><td><span className={'status '+(b.status==='POSTED'?'posted':'voided')}>{b.status==='POSTED'?'সম্পন্ন':'বাতিল'}</span></td><td><button className="text-btn" onClick={()=>open(b.id)}>রসিদ <ChevronRight size={13}/></button></td></tr>)}{bills.length===0&&<tr><td className="nothing" colSpan={5}>কোনো বিল নেই</td></tr>}</tbody></table></div></section>;}
function ReceiptView({bill,template,paper}:{bill:ReceiptData;template:ReceiptTemplate;paper:PrintPaper}){
  return <InvoicePaper bill={bill} template={template} paper={paper}/>;
}
function Auth({done}:{done:()=>Promise<void>}){const [mode,setMode]=useState<'login'|'register'>('login'),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[displayName,setName]=useState(''),[shopName,setShopName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await post('/auth/'+(mode==='login'?'login':'register'),mode==='login'?{email,password}:{email,password,displayName,shopName});await done();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <div className="auth-page"><aside className="auth-side"><div className="auth-brand"><span className="brandmark">O</span> OZZYL BILLING</div><div><div className="eyebrow">SIMPLE · SMART · SECURE</div><h1>বিলিং এবার<br/>আরও <em>সহজ।</em></h1><p>দ্রুত বিল তৈরি করুন, বিক্রির হিসাব রাখুন, ব্যবসার নিয়ন্ত্রণ নিজের হাতে রাখুন।</p></div><div className="auth-footer">© Ozzyl · Local QA Pilot</div></aside><main className="auth-main"><div className="auth-box"><div className="auth-mobile-brand">OZZYL BILLING</div><div className="eyebrow">{mode==='login'?'WELCOME BACK':'LOCAL QA SIGNUP'}</div><h2>{mode==='login'?'লগইন করুন':'নতুন দোকান তৈরি করুন'}</h2><p>{mode==='login'?'আপনার দোকানের হিসাব শুরু করুন।':'শুধু লোকাল QA; ইমেইল যাচাই এখনও নেই।'}</p>{error&&<div role="alert" className="alert error">{error}</div>}<form onSubmit={submit}>{mode==='register'&&<><label>নাম<input required value={displayName} onChange={e=>setName(e.target.value)}/></label><label>দোকানের নাম<input required value={shopName} onChange={e=>setShopName(e.target.value)}/></label></>}<label>ইমেইল<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>পাসওয়ার্ড<input type="password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="primary auth-submit" disabled={busy}>{busy?'অপেক্ষা করুন…':mode==='login'?'লগইন':'দোকান তৈরি করুন'} <ChevronRight size={17}/></button></form><button className="auth-toggle" onClick={()=>{setMode(mode==='login'?'register':'login');setError('')}}>{mode==='login'?'লোকাল টেস্টে নতুন দোকান খুলুন':'অ্যাকাউন্ট আছে? লগইন করুন'}</button><div className="auth-disclaimer">Local QA Only — Production চালু নয়</div></div></main></div>;
}
function AddStaff({shopId,close,done}:{shopId:string;close:()=>void;done:()=>void}){const [email,setEmail]=useState(''),[displayName,setName]=useState(''),[error,setError]=useState('');async function submit(e:React.FormEvent){e.preventDefault();try{await post('/shops/'+shopId+'/staff',{email,displayName});done();}catch(e){setError((e as Error).message);}}
  return <div className="modal-wrap"><div className="modal smallmodal"><div className="modalhead"><h2>নতুন ক্যাশিয়ার</h2><button className="icon-btn" onClick={close}><X/></button></div>{error&&<p className="alert error">{error}</p>}<form className="modalform" onSubmit={submit}><label>নাম<input required value={displayName} onChange={e=>setName(e.target.value)}/></label><label>ইমেইল<input required type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><p>কর্মচারী ইমেইলে আমন্ত্রণ পাবেন এবং নিজের পাসওয়ার্ড সেট করবেন। আমন্ত্রণ গ্রহণের আগে অ্যাক্সেস বন্ধ থাকবে।</p><button className="primary">যোগ করুন</button></form></div></div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
