import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AlertTriangle,CheckCircle2,PackageMinus,RefreshCw,Save,Search,ShieldAlert,SlidersHorizontal} from 'lucide-react';
import type {
  StockAlertProduct,StockAlertPageResponse,StockAlertSettingsResponse,StockDamageResponse
} from '../../src/retail/stock-alert-schema.js';
import './stock-alerts.css';
import {quantityToBaseUnits,baseUnitsToQuantity,formatStockQuantity,UNIT_SCALE,UNIT_LABEL,type UnitCode} from '../../shared/quantity-units.js';

type PanelProps={
  shopId:string;
  onOpenStockAdjustment:(productId:string)=>void;
  onStockChange?:()=>void;
};
type PendingDamage={productId:string;body:{quantity:number;reason:string};key:string};
async function call<T>(path:string,method='GET',body?:unknown,key?:string):Promise<T>{
  const response=await fetch('/api'+path,{
    method,credentials:'same-origin',
    headers:{'x-ozzyl-client':'1','content-type':'application/json',...(key?{'idempotency-key':key}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!response.ok)throw Error(data.message||'অনুরোধটি সফল হয়নি');
  return data as T;
}
const base=(shopId:string)=>'/shops/'+encodeURIComponent(shopId);
const size=50;
const stockUnit=(p?:{unitCode?:UnitCode}):UnitCode=>p?.unitCode??'PCS';

export function StockAlertsPanel({shopId,onOpenStockAdjustment,onStockChange}:PanelProps){
  const [tab,setTab]=useState<'alerts'|'settings'|'damage'>('alerts');
  const [alerts,setAlerts]=useState<StockAlertPageResponse|null>(null);
  const [settings,setSettings]=useState<StockAlertSettingsResponse|null>(null);
  const [alertPage,setAlertPage]=useState(1),[settingsPage,setSettingsPage]=useState(1);
  const [search,setSearch]=useState('');
  const [loading,setLoading]=useState(false),[saving,setSaving]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [editing,setEditing]=useState<StockAlertProduct|null>(null);
  const [minPieces,setMinPieces]=useState('0'),[enabled,setEnabled]=useState(false);
  const [damageProduct,setDamageProduct]=useState('');
  const [quantity,setQuantity]=useState('1'),[reason,setReason]=useState('');
  const pendingDamage=useRef<PendingDamage|null>(null);
  const currentRequest=useRef(0);

  const reload=useCallback(async()=>{
    const request=++currentRequest.current;
    setLoading(true);setError('');
    try{
      const [nextAlerts,nextSettings]=await Promise.all([
        call<StockAlertPageResponse>(base(shopId)+'/stock-alerts?page='+alertPage+'&pageSize='+size),
        call<StockAlertSettingsResponse>(base(shopId)+'/stock-alert-settings?page='+settingsPage+'&pageSize='+size+'&search='+encodeURIComponent(search))
      ]);
      if(request!==currentRequest.current)return;
      setAlerts(nextAlerts);setSettings(nextSettings);
    }catch(e){if(request===currentRequest.current)setError((e as Error).message);}
    finally{if(request===currentRequest.current)setLoading(false);}
  },[shopId,alertPage,settingsPage,search]);
  useEffect(()=>{void reload();return ()=>{currentRequest.current++;};},[reload]);
  useEffect(()=>{setAlertPage(1);setSettingsPage(1);setEditing(null);setDamageProduct('');pendingDamage.current=null;},[shopId]);
  const products=settings?.products??[];
  function beginThreshold(p:StockAlertProduct){
    setEditing(p);setMinPieces(baseUnitsToQuantity(p.minStockPieces,stockUnit(p)));setEnabled(p.lowStockEnabled);
    setError('');setNotice('');setTab('settings');
  }
  async function saveThreshold(e:React.FormEvent){
    e.preventDefault();
    if(!editing)return;
    let min:number;
    try{min=quantityToBaseUnits(minPieces,stockUnit(editing));}
    catch{setError('সর্বনিম্ন স্টক নির্ধারিত এককে সঠিক পরিমাণ দিন');return;}
    setSaving(true);setError('');setNotice('');
    try{
      await call(base(shopId)+'/products/'+editing.id+'/stock-alert','PATCH',{
        minStockPieces:min,lowStockEnabled:enabled
      });
      setEditing(null);await reload();setNotice('সর্বনিম্ন স্টকের সতর্কতা সেভ হয়েছে।');
    }catch(e){setError((e as Error).message);}
    finally{setSaving(false);}
  }
  async function submitDamage(e:React.FormEvent){
    e.preventDefault();
    const damaged=products.find(p=>p.id===damageProduct);
    if(!damaged){setError('পণ্য নির্বাচন করুন');return;}
    let q:number;
    try{q=quantityToBaseUnits(quantity,stockUnit(damaged));if(q<=0)throw Error('INVALID_QUANTITY');}
    catch{setError('ক্ষতির পরিমাণ নির্বাচিত এককে সঠিক ধনাত্মক সংখ্যা দিন');return;}
    if(reason.trim().length<3||reason.trim().length>300){setError('ক্ষতির কারণ ৩–৩০০ অক্ষরে লিখুন');return;}
    const body={quantity:q,reason:reason.trim()};
    const pending=pendingDamage.current;
    if(!pending||pending.productId!==damageProduct||JSON.stringify(pending.body)!==JSON.stringify(body)){
      pendingDamage.current={productId:damageProduct,body,key:crypto.randomUUID()};
    }
    setSaving(true);setError('');setNotice('');
    try{
      const result=await call<StockDamageResponse>(
        base(shopId)+'/products/'+damageProduct+'/damage','POST',body,pendingDamage.current!.key
      );
      pendingDamage.current=null;
      setReason('');setQuantity('1');
      await reload();onStockChange?.();
      setNotice(result.replayed?'পূর্বের ক্ষতির অনুরোধ নিশ্চিত হয়েছে; নতুন করে স্টক কমেনি।':`ক্ষতির হিসাব সেভ হয়েছে। অবশিষ্ট ${formatStockQuantity(result.afterPieces,stockUnit(damaged))}।`);
    }catch(e){setError((e as Error).message);}
    finally{setSaving(false);}
  }
  const maxAlertsPage=Math.max(1,Math.ceil((alerts?.count??0)/size));
  const maxSettingsPage=Math.max(1,Math.ceil((settings?.total??0)/size));
  return <section className="stock-intelligence" aria-label="স্টক সতর্কতা ও ক্ষতির হিসাব">
    <header className="stock-intelligence-header">
      <div><span className="stock-intelligence-eyebrow">INVENTORY CONTROL</span>
        <h2>স্টক সতর্কতা ও ক্ষতির হিসাব</h2>
        <p>সংরক্ষিত স্টক থেকে সতর্কতা দেখুন এবং ক্ষতিগ্রস্ত পণ্য আলাদাভাবে নথিভুক্ত করুন।</p>
      </div>
      <button className="stock-intelligence-refresh" type="button" onClick={()=>void reload()} disabled={loading||saving}><RefreshCw size={17}/>{loading?'লোড হচ্ছে…':'রিফ্রেশ'}</button>
    </header>
    <div className="stock-intelligence-summary" aria-live="polite">
      <AlertTriangle size={22}/><div><strong>{alerts?.count??'—'}</strong><span>টি পণ্যে স্টক কম</span></div>
      <small>শুধু Tracking ON ও সতর্কতা চালু থাকা পণ্য</small>
    </div>
    <nav className="stock-intelligence-tabs" aria-label="স্টক ম্যানেজমেন্ট">
      <button type="button" aria-current={tab==='alerts'?'page':undefined} onClick={()=>setTab('alerts')}><AlertTriangle size={16}/>সতর্কতা</button>
      <button type="button" aria-current={tab==='settings'?'page':undefined} onClick={()=>setTab('settings')}><SlidersHorizontal size={16}/>সীমা নির্ধারণ</button>
      <button type="button" aria-current={tab==='damage'?'page':undefined} onClick={()=>setTab('damage')}><PackageMinus size={16}/>ক্ষতির হিসাব</button>
    </nav>
    {error&&<p role="alert" className="stock-intelligence-error">{error}</p>}
    {notice&&<p role="status" className="stock-intelligence-success"><CheckCircle2 size={16}/>{notice}</p>}
    {tab==='alerts'&&<div className="stock-intelligence-list">
      {!alerts?.alerts.length&&!loading&&<p className="stock-intelligence-empty"><CheckCircle2 size={23}/>বর্তমানে কোনো Low Stock সতর্কতা নেই।</p>}
      {alerts?.alerts.map(p=><article key={p.id} className="stock-intelligence-item">
        <div><strong>{p.name}</strong><small>{p.sku||p.barcodeCode}{p.active?'':' · নিষ্ক্রিয় পণ্য'}</small></div>
        <div className="stock-intelligence-numbers"><span>বর্তমান <b>{formatStockQuantity(p.stockOnHand,stockUnit(p))}</b></span><span>সীমা <b>{formatStockQuantity(p.minStockPieces,stockUnit(p))}</b></span></div>
        <div className="stock-intelligence-actions">
          <button type="button" onClick={()=>onOpenStockAdjustment(p.id)}>স্টক সমন্বয়</button>
          <button type="button" onClick={()=>beginThreshold(p)}>সীমা বদলান</button>
        </div>
      </article>)}
      {maxAlertsPage>1&&<div className="stock-intelligence-pagination">
        <button type="button" disabled={alertPage===1} onClick={()=>setAlertPage(p=>p-1)}>আগের</button>
        <span>{alertPage} / {maxAlertsPage}</span>
        <button type="button" disabled={alertPage>=maxAlertsPage} onClick={()=>setAlertPage(p=>p+1)}>পরের</button>
      </div>}
    </div>}
    {tab==='settings'&&<>
      <label className="stock-intelligence-search"><Search size={17}/><input value={search} onChange={e=>{setSearch(e.target.value);setSettingsPage(1);}} placeholder="পণ্য, SKU বা বারকোড খুঁজুন"/></label>
      <div className="stock-intelligence-list">
        {products.map(p=><article key={p.id} className="stock-intelligence-item">
          <div><strong>{p.name}</strong><small>{p.sku||p.barcodeCode} · {p.trackStock?'Tracking ON':'Tracking OFF'}</small></div>
          <div className="stock-intelligence-numbers"><span>স্টক <b>{formatStockQuantity(p.stockOnHand,stockUnit(p))}</b></span><span>সীমা <b>{formatStockQuantity(p.minStockPieces,stockUnit(p))}</b></span><span>{p.lowStockEnabled?'সতর্কতা ON':'সতর্কতা OFF'}</span></div>
          <button type="button" onClick={()=>beginThreshold(p)}>কনফিগার করুন</button>
        </article>)}
        {!products.length&&!loading&&<p className="stock-intelligence-empty">এখানে কোনো পণ্য পাওয়া যায়নি।</p>}
        {maxSettingsPage>1&&<div className="stock-intelligence-pagination">
          <button type="button" disabled={settingsPage===1} onClick={()=>setSettingsPage(p=>p-1)}>আগের</button>
          <span>{settingsPage} / {maxSettingsPage}</span>
          <button type="button" disabled={settingsPage>=maxSettingsPage} onClick={()=>setSettingsPage(p=>p+1)}>পরের</button>
        </div>}
      </div>
      {editing&&<form className="stock-intelligence-form" onSubmit={saveThreshold}>
        <h3>{editing.name} — সতর্কতার সীমা</h3>
        <label>সর্বনিম্ন স্টক ({UNIT_LABEL[stockUnit(editing)]})<input type="number" min="0" max={1000000000/UNIT_SCALE[stockUnit(editing)]} step={1/UNIT_SCALE[stockUnit(editing)]} required value={minPieces} onChange={e=>setMinPieces(e.target.value)}/></label>
        <label className="stock-intelligence-check"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>Low Stock সতর্কতা চালু করুন</label>
        {!editing.trackStock&&<p className="stock-intelligence-hint">এই পণ্যের Tracking OFF। সেটিংস সেভ হবে, কিন্তু Tracking ON না করা পর্যন্ত সতর্কতা দেখাবে না।</p>}
        <div className="stock-intelligence-actions">
          <button disabled={saving} type="submit"><Save size={16}/>{saving?'সেভ হচ্ছে…':'সেভ করুন'}</button>
          <button type="button" disabled={saving} onClick={()=>setEditing(null)}>বাতিল</button>
        </div>
      </form>}
    </>}
    {tab==='damage'&&<form className="stock-intelligence-form" onSubmit={submitDamage}>
      <h3><ShieldAlert size={18}/>ক্ষতিগ্রস্ত পণ্য বাদ দিন</h3>
      <p>শুধু ট্র্যাক করা পণ্য থেকে নির্বাচিত একক অনুযায়ী স্টক কমবে। প্রতিটি ক্ষতি অপরিবর্তনীয় Stock History ও Audit-এ সংরক্ষিত হবে।</p>
      <label>পণ্য খুঁজুন<input value={search} onChange={e=>{setSearch(e.target.value);setSettingsPage(1);}} placeholder="নাম, SKU বা বারকোড"/></label>
      <label>পণ্য নির্বাচন
        <select required value={damageProduct} onChange={e=>setDamageProduct(e.target.value)}>
          <option value="">পণ্য নির্বাচন করুন</option>
          {products.filter(p=>p.trackStock).map(p=><option key={p.id} value={p.id}>{p.name} — {formatStockQuantity(p.stockOnHand,stockUnit(p))}</option>)}
        </select>
      </label>
      <label>ক্ষতিগ্রস্ত পরিমাণ ({UNIT_LABEL[stockUnit(products.find(p=>p.id===damageProduct))]})<input type="number" min={1/UNIT_SCALE[stockUnit(products.find(p=>p.id===damageProduct))]} max={1000000000/UNIT_SCALE[stockUnit(products.find(p=>p.id===damageProduct))]} step={1/UNIT_SCALE[stockUnit(products.find(p=>p.id===damageProduct))]} value={quantity} required onChange={e=>setQuantity(e.target.value)}/></label>
      <label>ক্ষতির কারণ<textarea required minLength={3} maxLength={300} value={reason} onChange={e=>setReason(e.target.value)} placeholder="যেমন: ভাঙা বা মেয়াদ শেষ"/></label>
      <button type="submit" disabled={saving||!damageProduct}><PackageMinus size={17}/>{saving?'সেভ হচ্ছে…':'ক্ষতির হিসাব সেভ করুন'}</button>
      {settings?.total!==undefined&&settings.total>settings.products.length&&<p className="stock-intelligence-hint">পণ্যের তালিকায় না পেলে ‘সীমা নির্ধারণ’ ট্যাবে সার্চ করুন।</p>}
    </form>}
  </section>;
}
export default StockAlertsPanel;
