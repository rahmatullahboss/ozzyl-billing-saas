import React,{useCallback,useEffect,useState} from 'react';
import {Globe,Truck,ShieldCheck,CheckCircle2,Copy,RefreshCw,ExternalLink,AlertTriangle} from 'lucide-react';
import './storefront-integrations.css';
type CourierSettings={
  provider:'STEADFAST'|'PATHAO';autoBook:boolean;configured:boolean;
  steadfastConfigured:boolean;pathaoConfigured:boolean;
  pathaoStoreId:number|null;pathaoEnvironment:'SANDBOX'|'PRODUCTION'|null;
  pathaoLiveEnabled:boolean;
};
type Shipment={invoiceId:string;provider:'STEADFAST'|'PATHAO';environment:'SANDBOX'|'PRODUCTION';status:string;bookingRef:string;trackingCode:string|null;trackingUrl:string|null;errorCode:string|null;updatedAt:string};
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
  const [pathaoStatuses,setPathaoStatuses]=useState<Record<string,string>>({});
  const [domain,setDomain]=useState<Domain|null>(null);
  const [hostname,setHostname]=useState('');
  const [apiKey,setApiKey]=useState('');
  const [secretKey,setSecretKey]=useState('');
  const [autoBook,setAutoBook]=useState(false);
  const [provider,setProvider]=useState<'STEADFAST'|'PATHAO'>('STEADFAST');
  const [pathaoClientId,setPathaoClientId]=useState('');
  const [pathaoClientSecret,setPathaoClientSecret]=useState('');
  const [pathaoUsername,setPathaoUsername]=useState('');
  const [pathaoPassword,setPathaoPassword]=useState('');
  const [pathaoStoreId,setPathaoStoreId]=useState('');
  const [pathaoEnvironment,setPathaoEnvironment]=useState<'SANDBOX'|'PRODUCTION'>('SANDBOX');
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const reload=useCallback(async()=>{
    const [settings,shipmentsResult,domainResult]=await Promise.all([
      api<CourierSettings>(path+'/courier'),
      api<{shipments:Shipment[]}>(path+'/courier/shipments'),
      api<Domain|null>(path+'/domain')
    ]);
    setCourier(settings);setAutoBook(settings.autoBook);setProvider(settings.provider);
    if(settings.pathaoStoreId)setPathaoStoreId(String(settings.pathaoStoreId));
    if(settings.pathaoEnvironment)setPathaoEnvironment(settings.pathaoEnvironment);
    setShipments(shipmentsResult.shipments);
    setDomain(domainResult);
    setHostname(domainResult?.hostname??'');
  },[path]);
  useEffect(()=>{void reload().catch(err=>setError(err.message));},[reload]);
  async function run(action:string,perform:()=>Promise<unknown>,
    successMessage='পরিবর্তন সংরক্ষিত হয়েছে'){
    setBusy(action);setError('');setSuccess('');
    try{await perform();await reload();setSuccess(successMessage);}
    catch(err){setError((err as Error).message);}
    finally{setBusy('');}
  }
  const courierReady=provider==='PATHAO'?
    Boolean(courier?.pathaoConfigured):Boolean(courier?.steadfastConfigured||apiKey&&secretKey);
  const pathaoComplete=Boolean(
    pathaoClientId&&pathaoClientSecret&&pathaoUsername&&pathaoPassword&&
    /^[1-9][0-9]*$/.test(pathaoStoreId)&&Number.isSafeInteger(Number(pathaoStoreId))
  );
  return <div className="oz-integration-root">
    <h3><Truck size={21}/> আমার দোকানের Courier & Custom Domain</h3>
    <p>এই সেটিংস শুধু আপনার দোকানের জন্য। অনলাইন COD অর্ডার গ্রহণের পরে আপনার নিজের courier account দিয়ে booking হবে। অন্য দোকানের সেটিংস এখানে ব্যবহার করা হয় না।</p>
    {error&&<div role="alert" className="oz-integration-error">{error}</div>}
    {success&&<div role="status" className="oz-integration-success"><CheckCircle2 size={17}/>{success}</div>}
    <div className="oz-integration-grid">
      <section className="oz-integration-card">
        <h4><Truck size={18}/> আমার Courier Account</h4>
        <p>প্রত্যেক দোকান নিজের Courier Merchant Account সংযুক্ত করবে। Ozzyl-এর কোনো shared account ব্যবহার করা হবে না।</p>
        <label>Courier Provider
          <select value={provider} onChange={e=>{
            setProvider(e.target.value as 'STEADFAST'|'PATHAO');
            setAutoBook(false);
          }}>
            <option value="STEADFAST">Steadfast</option>
            <option value="PATHAO">Pathao Courier</option>
          </select>
        </label>
        {provider==='STEADFAST'?<>
          <p>{courier?.steadfastConfigured?'Steadfast account সংযুক্ত আছে।':'নিজের Steadfast API credentials দিন।'}</p>
          <label>API Key <input type="password" autoComplete="off" value={apiKey} onChange={e=>setApiKey(e.target.value)} placeholder={courier?.steadfastConfigured?'সেট করা আছে—বদলাতে হলে লিখুন':'Steadfast API Key'}/></label>
          <label>Secret Key <input type="password" autoComplete="off" value={secretKey} onChange={e=>setSecretKey(e.target.value)} placeholder={courier?.steadfastConfigured?'গোপন রাখা হয়েছে':'Steadfast Secret Key'}/></label>
        </>:<>
          <p>Pathao merchant-এর Client ID, Client Secret, Email, Password ও Store ID দিন। এগুলো শুধু আপনার দোকানের জন্য।</p>
          <label>Pathao Environment
            <select value={pathaoEnvironment} onChange={e=>setPathaoEnvironment(e.target.value as 'SANDBOX'|'PRODUCTION')}>
              <option value="SANDBOX">Sandbox / Test</option>
              <option value="PRODUCTION">Production</option>
            </select>
          </label>
          <label>Client ID<input value={pathaoClientId} maxLength={80} autoComplete="off" onChange={e=>setPathaoClientId(e.target.value)}/></label>
          <label>Client Secret<input type="password" value={pathaoClientSecret} maxLength={300} autoComplete="off" onChange={e=>setPathaoClientSecret(e.target.value)}/></label>
          <label>Merchant Email<input type="email" value={pathaoUsername} maxLength={250} autoComplete="off" onChange={e=>setPathaoUsername(e.target.value)}/></label>
          <label>Merchant Password<input type="password" value={pathaoPassword} maxLength={300} autoComplete="new-password" onChange={e=>setPathaoPassword(e.target.value)}/></label>
          <label>Pathao Store ID<input inputMode="numeric" value={pathaoStoreId} onChange={e=>setPathaoStoreId(e.target.value)}/></label>
          <button type="button" disabled={Boolean(busy)||!pathaoComplete} onClick={()=>void run('pathao',async()=>{
            await api(path+'/courier/pathao','PUT',{
              clientId:pathaoClientId,clientSecret:pathaoClientSecret,
              username:pathaoUsername,password:pathaoPassword,
              storeId:Number(pathaoStoreId),environment:pathaoEnvironment
            });
            setPathaoClientId('');setPathaoClientSecret('');
            setPathaoUsername('');setPathaoPassword('');
          }).then(()=>setProvider('PATHAO'))}>
            {busy==='pathao'?'সেভ হচ্ছে...':'আমার Pathao Account সেভ'}
          </button>
          {courier?.pathaoConfigured&&<small><ShieldCheck size={14}/> সংরক্ষিত: Store ID {courier.pathaoStoreId} · {courier.pathaoEnvironment}</small>}
          {courier?.pathaoConfigured&&
            <button type="button" className="oz-integration-refresh"
              disabled={Boolean(busy)}
              onClick={()=>void run('pathao-verify',async()=>{
                const result=await api<{connected:boolean;storeVerified:boolean}>(
                  path+'/courier/pathao/verify','POST',{});
                if(!result.connected||!result.storeVerified)
                  throw new Error('এই Pathao account-এ আপনার Store ID পাওয়া যায়নি অথবা store নিষ্ক্রিয়।');
              },'আপনার Pathao Pickup Store ID যাচাই সফল হয়েছে')}>
              <ShieldCheck size={15}/> Pathao Store ID যাচাই করুন
            </button>}
          {pathaoEnvironment==='PRODUCTION'&&!courier?.pathaoLiveEnabled&&<small><AlertTriangle size={14}/> Live Pathao booking operator approval পর্যন্ত বন্ধ। Sandbox ব্যবহার করুন।</small>}
          <small>Pathao বুকিংয়ের সময় প্রতিটি প্যাকেটের প্রকৃত ওজন (০.৫–১০ কেজি) দিতে হবে। বিস্তারিত ঠিকানা থেকে Pathao ডেলিভারি এলাকা শনাক্ত করে।</small>
        </>}
        <label className="oz-integration-check"><input type="checkbox" checked={autoBook} onChange={e=>setAutoBook(e.target.checked)}/> অর্ডার গ্রহণের পর {provider} দিয়ে স্বয়ংক্রিয় Courier Booking</label>
        <button type="button" disabled={Boolean(busy)||(!courierReady&&autoBook)} onClick={()=>void run('courier',async()=>{
          await api(path+'/courier','PUT',{
            provider,autoBook,...(provider==='STEADFAST'&&(apiKey||secretKey)?{apiKey,secretKey}:{})
          });
          setApiKey('');setSecretKey('');
        })}>{busy==='courier'?'সংরক্ষণ হচ্ছে...':'Courier নির্বাচন ও Auto-book সেভ'}</button>
        <small><ShieldCheck size={14}/> প্রতিটি provider-এর credential এই দোকানের নামে encrypted থাকে। Courier API fail বা timeout হলে একই অর্ডার অন্ধভাবে আবার পাঠানো হয় না।</small>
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
        <span className={'oz-courier-'+row.status.toLowerCase()}>{row.environment==='SANDBOX'?'TEST '+row.status:row.status}</span>
        <small>{row.provider}{row.environment==='SANDBOX'?' · Sandbox (আসল booking নয়)':''}</small>
        {row.trackingUrl&&<a href={row.trackingUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> Tracking</a>}
        {row.provider==='PATHAO'&&row.status==='BOOKED'&&<>
          <button disabled={Boolean(busy)} onClick={()=>{
            setBusy('status-'+row.invoiceId);setError('');
            void api<{status:string;environment:string}>(
              path+'/courier/shipments/'+row.invoiceId+'/status'
            ).then(result=>{
              setPathaoStatuses(curr=>({...curr,[row.invoiceId]:result.status}));
            }).catch(err=>setError((err as Error).message)).finally(()=>setBusy(''));
          }}>Pathao Status দেখুন</button>
          {pathaoStatuses[row.invoiceId]&&<small>Pathao: {pathaoStatuses[row.invoiceId]} · শুধু provider status, POS delivery/payment নয়</small>}
        </>}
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
