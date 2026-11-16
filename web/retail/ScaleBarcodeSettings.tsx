import React,{useCallback,useEffect,useState} from 'react';
import type {ShopProduct} from '../StoreTools.js';

type Format={prefix:string;plu_digits:number;value_digits:number;
  value_kind:'WEIGHT'|'PRICE';value_decimals:number;unit_code:string|null;
  max_base_units:string;active:boolean};
type Binding={format_prefix:string;plu:string;product_id:string;product_name:string};
type Choice='KG'|'G'|'L'|'ML'|'M'|'CM';
type Draft={prefix:string;pluDigits:number;valueDigits:number;
  valueKind:'WEIGHT'|'PRICE';valueDecimals:number;unitCode:Choice|null;
  maxBaseUnits:string;reason:string};
async function send<T>(url:string,method='GET',body?:unknown):Promise<T>{
  const result=await fetch(url,{method,credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1'},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await result.json().catch(()=>({code:'INVALID_RESPONSE'}));
  if(!result.ok)throw Error(data.message||data.code||'Scale setup failed');
  return data as T;
}
const initial=():Draft=>({prefix:'28',pluDigits:5,valueDigits:5,
  valueKind:'WEIGHT',valueDecimals:3,unitCode:'KG',
  maxBaseUnits:'1000000000',reason:''});
export function ScaleBarcodeSettings({shopId,products}:{
  shopId:string;products:ShopProduct[]
}){
  const root='/api/shops/'+encodeURIComponent(shopId)+'/scale';
  const [formats,setFormats]=useState<Format[]>([]);
  const [bindings,setBindings]=useState<Binding[]>([]);
  const [config,setConfig]=useState<Draft>(initial);
  const [currentPrefix,setCurrentPrefix]=useState('');
  const [plu,setPlu]=useState(''),[productId,setProductId]=useState('');
  const [linkReason,setLinkReason]=useState('');
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const refresh=useCallback(async()=>{
    const data=await send<{formats:Format[];bindings:Binding[]}>(root+'/formats');
    setFormats(data.formats);setBindings(data.bindings);
  },[root]);
  useEffect(()=>{
    let alive=true;setFormats([]);setBindings([]);setLoading(true);setError('');
    void send<{formats:Format[];bindings:Binding[]}>(root+'/formats')
      .then(data=>{if(alive){setFormats(data.formats);setBindings(data.bindings);}})
      .catch(e=>{if(alive)setError((e as Error).message);})
      .finally(()=>{if(alive)setLoading(false);});
    return ()=>{alive=false;};
  },[root]);
  async function create(e:React.FormEvent){
    e.preventDefault();if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      if(config.prefix.length+config.pluDigits+config.valueDigits!==12)
        throw Error('EAN13 label-এর প্রথম ১২ digit: Prefix + PLU + Weight/Price হতে হবে');
      await send(root+'/formats','POST',config);
      await refresh();setConfig(initial());
      setNotice('Scale label format সেভ হয়েছে। PLU-এর সঙ্গে পণ্য যুক্ত করুন।');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function link(e:React.FormEvent){
    e.preventDefault();if(busy)return;
    const format=formats.find(f=>f.prefix===currentPrefix&&f.active);
    if(!format||format.value_kind!=='WEIGHT')return setError('Active weight format নির্বাচন করুন');
    if(plu.length!==format.plu_digits||!/^[0-9]+$/.test(plu))
      return setError('PLU digit সংখ্যা format-এর সঙ্গে মিলতে হবে; শুরুর zero বাদ দেবেন না');
    setBusy(true);setError('');setNotice('');
    try{
      await send(root+'/formats/'+format.prefix+'/plu','POST',{
        plu,productId,reason:linkReason
      });
      await refresh();setPlu('');setLinkReason('');
      setNotice('পণ্যটি scale PLU-এর সঙ্গে যুক্ত হয়েছে।');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function disable(format:Format){
    if(busy||!format.active)return;
    const why=window.prompt('Format বন্ধ করার কারণ (কমপক্ষে ৮ অক্ষর)');
    if(!why||why.trim().length<8)return;
    setBusy(true);setError('');setNotice('');
    try{
      await send(root+'/formats/'+format.prefix+'/disable','POST',{reason:why.trim()});
      await refresh();setNotice('Format বন্ধ হয়েছে। আগের invoice history অক্ষত আছে।');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const chosen=formats.find(f=>f.prefix===currentPrefix&&f.active);
  const compatible=products.filter(p=>p.trackStock&&p.active&&
    p.unitCode===chosen?.unit_code);
  return <section className="panel mus04-scale-settings" aria-label="Scale barcode configuration">
    <h3>Digital Scale / EAN13 PLU Setup</h3>
    <p>Format সেট করুন, তারপর barcode-এর PLU-কে বর্তমান দোকানের ওজনভিত্তিক পণ্যের সঙ্গে যুক্ত করুন।
      Barcode থেকে পণ্যের নাম ও ওজন নেওয়া হবে; দাম অবশ্যই Server থেকে যাচাই হবে।</p>
    {loading&&<p role="status">Setup লোড হচ্ছে…</p>}
    {error&&<p className="alert error" role="alert">{error}</p>}
    {notice&&<p className="alert success" role="status">{notice}</p>}
    <form className="mus01-form" onSubmit={e=>void create(e)}>
      <h4>নতুন Barcode Format</h4>
      <label>Prefix (২–৪ digit)<input required value={config.prefix} inputMode="numeric"
        onChange={e=>setConfig(p=>({...p,prefix:e.target.value}))}/></label>
      <label>PLU digit সংখ্যা<input type="number" min={3} max={7} value={config.pluDigits}
        onChange={e=>setConfig(p=>({...p,pluDigits:Number(e.target.value)}))}/></label>
      <label>ওজন/মূল্য digit সংখ্যা<input type="number" min={3} max={7} value={config.valueDigits}
        onChange={e=>setConfig(p=>({...p,valueDigits:Number(e.target.value)}))}/></label>
      <label>Label type<select value={config.valueKind} onChange={e=>
        setConfig(p=>({...p,valueKind:e.target.value as Draft['valueKind'],
          unitCode:e.target.value==='WEIGHT'?'KG':null}))}>
        <option value="WEIGHT">Weight (সরাসরি checkout করা যায়)</option>
        <option value="PRICE">Embedded price (weight independently required)</option>
      </select></label>
      <label>Decimals<input type="number" min={0} max={3} value={config.valueDecimals}
        onChange={e=>setConfig(p=>({...p,valueDecimals:Number(e.target.value)}))}/></label>
      {config.valueKind==='WEIGHT'&&<label>ওজনের ইউনিট<select value={config.unitCode??'KG'}
        onChange={e=>setConfig(p=>({...p,unitCode:e.target.value as Choice}))}>
        {(['KG','G','L','ML','M','CM'] as Choice[]).map(u=><option key={u} value={u}>{u}</option>)}
      </select></label>}
      <label>সর্বোচ্চ base stock units<input inputMode="numeric" required
        value={config.maxBaseUnits} onChange={e=>setConfig(p=>({...p,maxBaseUnits:e.target.value}))}/></label>
      <label>কারণ<input required minLength={8} maxLength={240} value={config.reason}
        onChange={e=>setConfig(p=>({...p,reason:e.target.value}))}/></label>
      <p><small>Format: প্রথম ১২ digit-এর মধ্যে {config.prefix.length} prefix + {config.pluDigits} PLU +
        {config.valueDigits} value; শেষ digit EAN13 checksum।
        প্রতিটি scale-এর নিজস্ব label layout দেখে সঠিক মান দিন।</small></p>
      <button className="primary" disabled={busy}>Format সেভ করুন</button>
    </form>
    <h4>Existing formats</h4>
    <div className="mus04-formats">{formats.map(f=><p key={f.prefix}>
      <strong>{f.prefix}</strong> · {f.value_kind} · {f.unit_code??'price'} ·
      PLU {f.plu_digits} digit · value {f.value_digits} digit · decimals {f.value_decimals} ·
      {f.active?'Active':'Disabled'}
      {f.active&&<button type="button" className="secondary" disabled={busy}
        onClick={()=>void disable(f)}>Disable</button>}
    </p>)}</div>
    <form className="mus01-form" onSubmit={e=>void link(e)}>
      <h4>PLU → পণ্য সংযুক্ত করুন</h4>
      <label>Active Weight Prefix<select required value={currentPrefix}
        onChange={e=>{setCurrentPrefix(e.target.value);setPlu('');setProductId('');}}>
        <option value="">নির্বাচন করুন</option>
        {formats.filter(f=>f.active&&f.value_kind==='WEIGHT').map(f=>
          <option key={f.prefix} value={f.prefix}>{f.prefix} · {f.unit_code} · PLU {f.plu_digits} digit</option>)}
      </select></label>
      <label>PLU code<input required inputMode="numeric" value={plu}
        onChange={e=>setPlu(e.target.value)} placeholder="00123"/></label>
      <label>পণ্য<select required value={productId} onChange={e=>setProductId(e.target.value)}>
        <option value="">একই weight unit-এর পণ্য নির্বাচন করুন</option>
        {compatible.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      <label>কারণ<input required minLength={8} maxLength={240} value={linkReason}
        onChange={e=>setLinkReason(e.target.value)}/></label>
      <button className="primary" disabled={!currentPrefix||busy}>PLU যুক্ত করুন</button>
    </form>
    {bindings.length>0&&<details><summary>বর্তমান PLU bindings ({bindings.length})</summary>
      <ol>{bindings.map(item=><li key={item.format_prefix+'|'+item.plu}>
        {item.format_prefix} / {item.plu}: {item.product_name}</li>)}</ol>
    </details>}
  </section>;
}
