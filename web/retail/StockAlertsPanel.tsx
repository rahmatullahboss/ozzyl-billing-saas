import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AlertTriangle,CheckCircle2,PackageMinus,RefreshCw,Save,Search,ShieldAlert,SlidersHorizontal} from 'lucide-react';
import type {
  StockAlertProduct,StockAlertPageResponse,StockAlertSettingsResponse,StockDamageResponse
} from '../../src/retail/stock-alert-schema.js';
import './stock-alerts.css';
import {useLanguage} from '../i18n.js';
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
  const {t,number}=useLanguage();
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
    catch{setError(t('stock.invalidMin'));return;}
    setSaving(true);setError('');setNotice('');
    try{
      await call(base(shopId)+'/products/'+editing.id+'/stock-alert','PATCH',{
        minStockPieces:min,lowStockEnabled:enabled
      });
      setEditing(null);await reload();setNotice(t('stock.savedMin'));
    }catch(e){setError((e as Error).message);}
    finally{setSaving(false);}
  }
  async function submitDamage(e:React.FormEvent){
    e.preventDefault();
    const damaged=products.find(p=>p.id===damageProduct);
    if(!damaged){setError(t('stock.needProduct'));return;}
    let q:number;
    try{q=quantityToBaseUnits(quantity,stockUnit(damaged));if(q<=0)throw Error('INVALID_QUANTITY');}
    catch{setError(t('stock.invalidQty'));return;}
    if(reason.trim().length<3||reason.trim().length>300){setError(t('stock.invalidReason'));return;}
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
      setNotice(result.replayed?t('stock.damageReplay'):t('stock.damageSaved')+' '+formatStockQuantity(result.afterPieces,stockUnit(damaged)));
    }catch(e){setError((e as Error).message);}
    finally{setSaving(false);}
  }
  const maxAlertsPage=Math.max(1,Math.ceil((alerts?.count??0)/size));
  const maxSettingsPage=Math.max(1,Math.ceil((settings?.total??0)/size));
  return <section className="stock-intelligence" aria-label={t('stock.title')}>
    <header className="stock-intelligence-header">
      <div><span className="stock-intelligence-eyebrow">{t('stock.eyebrow')}</span>
        <h2>{t('stock.title')}</h2>
        <p>{t('stock.intro')}</p>
      </div>
      <button className="stock-intelligence-refresh" type="button" onClick={()=>void reload()} disabled={loading||saving}><RefreshCw size={17}/>{t(loading?'stock.loading':'common.refresh')}</button>
    </header>
    <div className="stock-intelligence-summary" aria-live="polite">
      <AlertTriangle size={22}/><div><strong>{alerts?.count===undefined?'—':number(alerts.count)}</strong><span>{t('stock.lowCount')}</span></div>
      <small>{t('stock.tracked')}</small>
    </div>
    <nav className="stock-intelligence-tabs" aria-label={t('stock.nav')}>
      <button type="button" aria-current={tab==='alerts'?'page':undefined} onClick={()=>setTab('alerts')}><AlertTriangle size={16}/>{t('stock.alerts')}</button>
      <button type="button" aria-current={tab==='settings'?'page':undefined} onClick={()=>setTab('settings')}><SlidersHorizontal size={16}/>{t('stock.thresholds')}</button>
      <button type="button" aria-current={tab==='damage'?'page':undefined} onClick={()=>setTab('damage')}><PackageMinus size={16}/>{t('stock.damage')}</button>
    </nav>
    {error&&<p role="alert" className="stock-intelligence-error">{error}</p>}
    {notice&&<p role="status" className="stock-intelligence-success"><CheckCircle2 size={16}/>{notice}</p>}
    {tab==='alerts'&&<div className="stock-intelligence-list">
      {!alerts?.alerts.length&&!loading&&<p className="stock-intelligence-empty"><CheckCircle2 size={23}/>{t('stock.noLow')}</p>}
      {alerts?.alerts.map(p=><article key={p.id} className="stock-intelligence-item">
        <div><strong>{p.name}</strong><small>{p.sku||p.barcodeCode}{p.active?'':' · '+t('stock.inactive')}</small></div>
        <div className="stock-intelligence-numbers"><span>{t('stock.current')} <b>{formatStockQuantity(p.stockOnHand,stockUnit(p))}</b></span><span>{t('stock.limit')} <b>{formatStockQuantity(p.minStockPieces,stockUnit(p))}</b></span></div>
        <div className="stock-intelligence-actions">
          <button type="button" onClick={()=>onOpenStockAdjustment(p.id)}>{t('stock.adjust')}</button>
          <button type="button" onClick={()=>beginThreshold(p)}>{t('stock.changeLimit')}</button>
        </div>
      </article>)}
      {maxAlertsPage>1&&<div className="stock-intelligence-pagination">
        <button type="button" disabled={alertPage===1} onClick={()=>setAlertPage(p=>p-1)}>{t('stock.prev')}</button>
        <span>{alertPage} / {maxAlertsPage}</span>
        <button type="button" disabled={alertPage>=maxAlertsPage} onClick={()=>setAlertPage(p=>p+1)}>{t('stock.next')}</button>
      </div>}
    </div>}
    {tab==='settings'&&<>
      <label className="stock-intelligence-search"><Search size={17}/><input value={search} onChange={e=>{setSearch(e.target.value);setSettingsPage(1);}} placeholder={t('stock.search')}/></label>
      <div className="stock-intelligence-list">
        {products.map(p=><article key={p.id} className="stock-intelligence-item">
          <div><strong>{p.name}</strong><small>{p.sku||p.barcodeCode} · {t(p.trackStock?'stock.trackingOn':'stock.trackingOff')}</small></div>
          <div className="stock-intelligence-numbers"><span>{t('labels.stock')} <b>{formatStockQuantity(p.stockOnHand,stockUnit(p))}</b></span><span>{t('stock.limit')} <b>{formatStockQuantity(p.minStockPieces,stockUnit(p))}</b></span><span>{t(p.lowStockEnabled?'stock.alertOn':'stock.alertOff')}</span></div>
          <button type="button" onClick={()=>beginThreshold(p)}>{t('stock.configure')}</button>
        </article>)}
        {!products.length&&!loading&&<p className="stock-intelligence-empty">{t('stock.empty')}</p>}
        {maxSettingsPage>1&&<div className="stock-intelligence-pagination">
          <button type="button" disabled={settingsPage===1} onClick={()=>setSettingsPage(p=>p-1)}>{t('stock.prev')}</button>
          <span>{settingsPage} / {maxSettingsPage}</span>
          <button type="button" disabled={settingsPage>=maxSettingsPage} onClick={()=>setSettingsPage(p=>p+1)}>{t('stock.next')}</button>
        </div>}
      </div>
      {editing&&<form className="stock-intelligence-form" onSubmit={saveThreshold}>
        <h3>{editing.name} — {t('stock.thresholdTitle')}</h3>
        <label>{t('stock.min')} ({UNIT_LABEL[stockUnit(editing)]})<input type="number" min="0" max={1000000000/UNIT_SCALE[stockUnit(editing)]} step={1/UNIT_SCALE[stockUnit(editing)]} required value={minPieces} onChange={e=>setMinPieces(e.target.value)}/></label>
        <label className="stock-intelligence-check"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>{t('stock.enable')}</label>
        {!editing.trackStock&&<p className="stock-intelligence-hint">{t('stock.disabledHint')}</p>}
        <div className="stock-intelligence-actions">
          <button disabled={saving} type="submit"><Save size={16}/>{t(saving?'bill.saving':'stock.save')}</button>
          <button type="button" disabled={saving} onClick={()=>setEditing(null)}>{t('stock.cancel')}</button>
        </div>
      </form>}
    </>}
    {tab==='damage'&&<form className="stock-intelligence-form" onSubmit={submitDamage}>
      <h3><ShieldAlert size={18}/>{t('stock.damageTitle')}</h3>
      <p>{t('stock.damageHelp')}</p>
      <label>{t('stock.searchName')}<input value={search} onChange={e=>{setSearch(e.target.value);setSettingsPage(1);}} placeholder={t('stock.searchPlaceholder')}/></label>
      <label>{t('stock.select')}
        <select required value={damageProduct} onChange={e=>setDamageProduct(e.target.value)}>
          <option value="">{t('stock.selectPlaceholder')}</option>
          {products.filter(p=>p.trackStock).map(p=><option key={p.id} value={p.id}>{p.name} — {formatStockQuantity(p.stockOnHand,stockUnit(p))}</option>)}
        </select>
      </label>
      <label>{t('stock.qty')} ({UNIT_LABEL[stockUnit(products.find(p=>p.id===damageProduct))]})<input type="number" min={1/UNIT_SCALE[stockUnit(products.find(p=>p.id===damageProduct))]} max={1000000000/UNIT_SCALE[stockUnit(products.find(p=>p.id===damageProduct))]} step={1/UNIT_SCALE[stockUnit(products.find(p=>p.id===damageProduct))]} value={quantity} required onChange={e=>setQuantity(e.target.value)}/></label>
      <label>{t('stock.reason')}<textarea required minLength={3} maxLength={300} value={reason} onChange={e=>setReason(e.target.value)} placeholder={t('stock.reasonPlaceholder')}/></label>
      <button type="submit" disabled={saving||!damageProduct}><PackageMinus size={17}/>{t(saving?'bill.saving':'stock.damageSave')}</button>
      {settings?.total!==undefined&&settings.total>settings.products.length&&<p className="stock-intelligence-hint">{t('stock.searchHint')}</p>}
    </form>}
  </section>;
}
export default StockAlertsPanel;
