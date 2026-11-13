import React,{useCallback,useEffect,useState} from 'react';
import {Globe,Truck,ShieldCheck,CheckCircle2,Copy,RefreshCw,ExternalLink,AlertTriangle} from 'lucide-react';
import './storefront-integrations.css';
type CourierSettings={provider:'STEADFAST';autoBook:boolean;configured:boolean};
type Shipment={invoiceId:string;status:string;bookingRef:string;trackingCode:string|null;trackingUrl:string|null;errorCode:string|null;updatedAt:string};
type Domain={hostname:string;status:string;sslStatus:string;txtName:string;txtValue:string;cnameTarget:string|null;edgeConfigured:boolean};
async function api<T>(url:string,method='GET',body?:object):Promise<T>{
  const r=await fetch('/api'+url,{method,credentials:'same-origin',headers:{
    'content-type':'application/json','x-ozzyl-client':'1'},
    ...(body!==undefined?{body:JSON.stringify(body)}:{})
  });
  const data=await r.json().catch(()=>null);
  if(!r.ok)throw new Error(data?.message||'অনুরোধ সফল হয়নি');
  return data as T;
}
export function StorefrontIntegrations({shopId}:{shopId:string}){
  const path='/shops/'+shopId+'/storefront';
  const [courier,setCourier]=useState<CourierSettings|null>(null);
  const [shipments,setShipments]=useState<Shipment[]>([]);
  const [domain,setDomain]=useState<Domain|null>(null);
  const [hostname,setHostname]=useState('');
  const [apiKey,setApiKey]=useState('');
  const [secretKey,setSecretKey]=useState('');
  const [autoBook,setAutoBook]=useState(false);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const reload=useCallback(async()=>{
    const [settings,shipmentsResult,domainResult]=await Promise.all([
      api<CourierSettings>(path+'/courier'),
      api<{shipments:Shipment[]}>(path+'/courier/shipments'),
      api<Domain|null>(path+'/domain')
    ]);
    setCourier(settings);setAutoBook(settings.autoBook);
    setShipments(shipmentsResult.shipments);
    setDomain(domainResult);
    setHostname(domainResult?.hostname??'');
  },[path]);
  useEffect(()=>{void reload().catch(err=>setError(err.message));},[reload]);
  async function run(action:string,perform:()=>Promise<unknown>){
    setBusy(action);setError('');setSuccess('');
    try{await perform();await reload();setSuccess('পরিবর্তন সংরক্ষিত হয়েছে');}
    catch(err){setError((err as Error).message);}
    finally{setBusy('');}
  }
  const courierReady=Boolean(courier?.configured||apiKey&&secretKey);
  return <div className="oz-integration-root">
    <h3><Truck size={21}/> আমার দোকানের Courier & Custom Domain</h3>
    <p>এই সেটিংস শুধু আপনার দোকানের জন্য। অনলাইন COD অর্ডার গ্রহণের পরে আপনার নিজের courier account দিয়ে booking হবে। অন্য দোকানের সেটিংস এখানে ব্যবহার করা হয় না।</p>
    {error&&<div role="alert" className="oz-integration-error">{error}</div>}
    {success&&<div role="status" className="oz-integration-success"><CheckCircle2 size={17}/>{success}</div>}
    <div className="oz-integration-grid">
      <section className="oz-integration-card">
        <h4><Truck size={18}/> আমার Steadfast Account</h4>
        <p>আপনার Steadfast Merchant Dashboard থেকে পাওয়া নিজের API Key ও Secret Key এখানে দিন। Ozzyl-এর কোনো shared courier account ব্যবহৃত হবে না।</p>
        <label>API Key <input type="password" autoComplete="off" placeholder={courier?.configured?'সেট করা আছে—বদলাতে হলে লিখুন':'Steadfast API Key'} value={apiKey} onChange={e=>setApiKey(e.target.value)}/></label>
        <label>Secret Key <input type="password" autoComplete="off" placeholder={courier?.configured?'গোপন রাখা হয়েছে':'Steadfast Secret Key'} value={secretKey} onChange={e=>setSecretKey(e.target.value)}/></label>
        <label className="oz-integration-check"><input type="checkbox" checked={autoBook} onChange={e=>setAutoBook(e.target.checked)}/> অর্ডার গ্রহণের পর স্বয়ংক্রিয় Courier Booking</label>
        <button type="button" disabled={Boolean(busy)||!courierReady&&autoBook} onClick={()=>void run('courier',async()=>{
          await api(path+'/courier','PUT',{
            autoBook,...(apiKey||secretKey?{apiKey,secretKey}:{})
          });
          setApiKey('');setSecretKey('');
        })}>{busy==='courier'?'সংরক্ষণ হচ্ছে...':'Courier সেটিংস সেভ'}</button>
        <small><ShieldCheck size={14}/> এই দোকানের credential আলাদাভাবে encrypted থাকে এবং UI-তে ফেরত দেওয়া হয় না। নতুন credential দিলে শুধু এই দোকানেরটি বদলাবে। Network error হলে booking আবার পাঠানো হবে না।</small>
      </section>
      <section className="oz-integration-card">
        <h4><Globe size={18}/> Custom Domain</h4>
        <p>নিজের দোকানের সাবডোমেইন (যেমন shop.example.com) ব্যবহার করুন। HTTPS চালু না হওয়া পর্যন্ত স্টোর সক্রিয় হবে না।</p>
        <label>আপনার Domain<input placeholder="shop.example.com" value={hostname} onChange={e=>setHostname(e.target.value)} disabled={Boolean(busy)||domain?.status==='ACTIVE'}/></label>
        {domain&&<div className="oz-integration-dns">
          <strong>Status: {domain.status} · TLS: {domain.sslStatus}</strong>
          <p>DNS TXT রেকর্ড</p><code>{domain.txtName}</code><code>{domain.txtValue}</code>
          <p>DNS CNAME রেকর্ড: <code>{domain.hostname} → {domain.cnameTarget||'(Ozzyl edge setup প্রয়োজন)'}</code></p>
          {domain.status==='ACTIVE'&&<a href={'https://'+domain.hostname} target="_blank" rel="noreferrer"><ExternalLink size={15}/> Live Store খুলুন</a>}
        </div>}
        <div className="oz-integration-actions">
          <button type="button" disabled={Boolean(busy)||(Boolean(domain)&&domain?.hostname===hostname&&domain?.status!=='DISABLED')} onClick={()=>void run('domain',()=>api(path+'/domain','PUT',{hostname}))}>Domain সেট করুন</button>
          {domain&&domain.status==='PENDING'&&<button type="button" disabled={Boolean(busy)} onClick={()=>void run('verify',()=>api(path+'/domain/verify','POST',{}))}>DNS Verify</button>}
          {domain&&domain.status==='DNS_VERIFIED'&&<button type="button" disabled={Boolean(busy)||!domain.edgeConfigured} onClick={()=>void run('provision',()=>api(path+'/domain/provision','POST',{}))}>HTTPS Provision</button>}
          {domain&&domain.status==='PROVISIONING'&&<button type="button" disabled={Boolean(busy)} onClick={()=>void run('refresh',()=>api(path+'/domain/refresh','POST',{}))}><RefreshCw size={15}/> TLS Status</button>}
          {domain&&['ACTIVE','PROVISIONING','DNS_VERIFIED','PENDING'].includes(domain.status)&&<button type="button" disabled={Boolean(busy)} onClick={()=>{if(window.confirm('এই domain বন্ধ করবেন? এর HTTPS connection আর কাজ করবে না।'))void run('disable',()=>api(path+'/domain/disable','POST',{}));}}>Domain বন্ধ করুন</button>}
        </div>
        {!domain?.edgeConfigured&&<small><AlertTriangle size={14}/> Live Custom Domain-এর জন্য Ozzyl Cloudflare SaaS zone, token এবং CNAME target আগে সেট করতে হবে।</small>}
      </section>
    </div>
    <section className="oz-integration-card">
      <h4>Courier Booking Status</h4>
      {shipments.length===0?<p>এখনো কোনো courier booking তৈরি হয়নি।</p>:
      <div className="oz-integration-shipments">{shipments.map(row=><article key={row.invoiceId}>
        <div><strong>Invoice {row.invoiceId.slice(0,8)}</strong><small>{row.bookingRef}</small></div>
        <span className={'oz-courier-'+row.status.toLowerCase()}>{row.status}</span>
        {row.trackingUrl&&<a href={row.trackingUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> Tracking</a>}
        {row.status==='READY'&&<button disabled={Boolean(busy)} onClick={()=>void run('dispatch',()=>api(path+'/courier/shipments/'+row.invoiceId+'/dispatch','POST',{}))}>Booking পাঠান</button>}
        {row.status==='DISPATCHING'&&<button disabled={Boolean(busy)} onClick={()=>void run('recover',()=>api(path+'/courier/shipments/'+row.invoiceId+'/recover','POST',{}))}>পুরোনো Booking যাচাইয়ে নিন</button>}
        {row.status==='REJECTED'&&<button disabled={Boolean(busy)} onClick={()=>void run('retry',()=>api(path+'/courier/shipments/'+row.invoiceId+'/retry','POST',{}))}>আবার চেষ্টা</button>}
        {row.status==='RECONCILE_REQUIRED'&&<><small>Provider-এর booking অনিশ্চিত—নতুন booking পাঠাবেন না।</small>
          <button disabled={Boolean(busy)} onClick={()=>void run('reconcile',()=>api(path+'/courier/shipments/'+row.invoiceId+'/reconcile','POST',{}))}>Courier-এ যাচাই করুন</button></>}
      </article>)}</div>}
      <button type="button" className="oz-integration-refresh" disabled={Boolean(busy)} onClick={()=>void run('reload',reload)}><RefreshCw size={15}/> তালিকা রিফ্রেশ</button>
    </section>
  </div>;
}
