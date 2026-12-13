import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Check,ImagePlus,PackagePlus,Save,Search,RotateCcw,Palette,Barcode,Boxes,PackageCheck,PackageX,Printer,Pencil,History,Plus,SlidersHorizontal,ChevronUp} from 'lucide-react';
import {formatBDT,takaToMinor} from '../src/money.js';
import {quantityToBaseUnits,formatStockQuantity,UNIT_LABEL,type UnitCode} from '../shared/quantity-units.js';
import {InvoicePaper,InvoiceTemplateGallery,previewInvoice} from './InvoiceTemplates.js';
import {DocumentScanAssist} from './DocumentScanAssist.js';
import {useLanguage,translate,getStoredLanguage,type TranslationKey} from './i18n.js';
import {ProductImageEditor} from './retail/ProductImageEditor.js';
import {ProductSellingUnitsEditor} from './retail/ProductSellingUnitsEditor.js';
import {ProductImageThumbnail} from './retail/ProductImageThumbnail.js';
import {defaultPrinterForPaper,papersForPrinter,resolvedPreferences,resolvedTemplateForPaper,type PrintTemplateId,type PrinterType,type TemplatePreferences} from '../shared/print-profile-contract.js';
export type {PrintPaper,ReceiptTemplate} from '../shared/print-profile-contract.js';
import type {PrintPaper,ReceiptTemplate} from '../shared/print-profile-contract.js';
import './catalog-refresh.css';
import './stock-labels.css';
const StockLabels=React.lazy(async()=>({default:(await import('./StockLabels.js')).StockLabels}));
const ProductCsvImport=React.lazy(async()=>({default:(await import('./retail/ProductCsvImport.js')).ProductCsvImport}));
const GlobalPriceCenter=React.lazy(async()=>({default:(await import('./retail/GlobalPriceCenter.js')).GlobalPriceCenter}));
const PharmacyReadinessPanel=React.lazy(async()=>({default:(await import('./pharmacy/PharmacyReadinessPanel.js')).PharmacyReadinessPanel}));
const HardwareSelfTest=React.lazy(async()=>({default:(await import('./retail/HardwareSelfTest.js')).HardwareSelfTest}));
const StockCycleCounts=React.lazy(async()=>({default:(await import('./retail/StockCycleCounts.js')).StockCycleCounts}));
const ProductVariantManager=React.lazy(async()=>({default:(await import('./retail/ProductVariantManager.js')).ProductVariantManager}));
const SmartPackManager=React.lazy(async()=>({default:(await import('./retail/SmartPackManager.js')).default}));
const MixedBundleManager=React.lazy(async()=>({default:(await import('./retail/MixedBundleManager.js')).MixedBundleManager}));
const ScaleBarcodeSettings=React.lazy(async()=>({default:(await import('./retail/ScaleBarcodeSettings.js')).ScaleBarcodeSettings}));
// Schema-backed features remain hidden until A00 clears deployment gates.
const g07CycleCountEnabled=import.meta.env.VITE_ENABLE_G07_CYCLE_COUNT==='true';
const g08ProductVariantEnabled=import.meta.env.VITE_ENABLE_G08_PRODUCT_VARIANTS==='true';
const smartPackEnabled=import.meta.env.VITE_OZZYL_SMART_PACK_ENABLED==='true';
// A00 enables only after numbered migration, integrated checkout, and security acceptance.
const sellingUnitsEnabled=import.meta.env.VITE_ENABLE_MUS01_SELLING_UNITS==='true';

export const templateOptions:{value:ReceiptTemplate;label:string;detail:string;color:boolean}[]=[
  {value:'classic',label:'Timeless Classic',detail:'মার্জিত, কেন্দ্রিক ব্র্যান্ড হেডার',color:false},
  {value:'minimal',label:'Nordic Minimal',detail:'প্রচুর সাদা জায়গা, পরিষ্কার টাইপোগ্রাফি',color:false},
  {value:'modern',label:'Midnight Modern',detail:'প্রিমিয়াম ডার্ক হেডার ও স্পষ্ট টোটাল',color:false},
  {value:'ledger',label:'Heritage Ledger',detail:'ফরমাল টেবিল ও অফিসিয়াল লেআউট',color:false},
  {value:'blue',label:'Corporate Blue',detail:'ইন্টারন্যাশনাল ব্যবসায়িক ডিজাইন',color:true},
  {value:'emerald',label:'Emerald Signature',detail:'সফট সবুজ, আধুনিক ব্র্যান্ডিং',color:true}
];
export type ShopProduct={id:string;name:string;sku:string;storefrontPublished?:boolean;unitPriceMinor:number;costPriceMinor?:number|null;categoryId?:string|null;active:boolean;trackStock:boolean;stockOnHand:number;reservedPieces?:number;availablePieces?:number;barcodeCode:string;manufacturerBarcodes?:string[];imageUrl?:string;unitCode?:UnitCode;sellingUnits?:import('./commerce/selling-unit-presentation.js').SellingUnitView[];wholesaleAuthorized?:boolean};
type CatalogCategory={id:string;name:string;archivedAt:string|null};
export type ShopBranding={
  name:string;address:string;phone:string;footer:string;
  logoDataUrl:string|null;defaultPaper:PrintPaper;defaultTemplate:ReceiptTemplate;
  printerType?:PrinterType;templatePreferences?:TemplatePreferences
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
const stockMovementName=(kind:string):string=>{
  const keys:Record<string,TranslationKey>={INITIAL:'catalogEx.mInitial',IN:'catalogEx.mIn',OUT:'catalogEx.mOut',CORRECTION:'catalogEx.mCorrection',SALE:'catalogEx.mSale',VOID:'catalogEx.mVoid',DAMAGE:'catalogEx.mDamage',REFUND:'catalogEx.mRefund'};
  return keys[kind]?translate(keys[kind],getStoredLanguage()):kind;
};

export function ProductCatalog({shopId,onSaved,stockAdjustProductId,onStockAdjustmentOpened}:{shopId:string;onSaved?:()=>void;stockAdjustProductId?:string|null;onStockAdjustmentOpened?:()=>void}){
  const {t,number,language}=useLanguage();
  const [items,setItems]=useState<ShopProduct[]>([]);
  const [categories,setCategories]=useState<CatalogCategory[]>([]),[categoryId,setCategoryId]=useState('');
  const [name,setName]=useState(''),[sku,setSku]=useState(''),[price,setPrice]=useState(''),[costPrice,setCostPrice]=useState('');
  const [manufacturerCodes,setManufacturerCodes]=useState('');
  const [editing,setEditing]=useState<string|null>(null);
  const [trackStock,setTrackStock]=useState(false),[initialStock,setInitialStock]=useState('0');
  const [unitCode,setUnitCode]=useState<UnitCode>('PCS');
  const [autoPublishDefault,setAutoPublishDefault]=useState<boolean|null>(null);
  const [publicationChoice,setPublicationChoice]=useState<boolean|undefined>(undefined);
  const [confirmStockResume,setConfirmStockResume]=useState(false);
  const [selected,setSelected]=useState<string[]>([]),[printSelection,setPrintSelection]=useState<ShopProduct[]>([]);
  const [adjusting,setAdjusting]=useState<ShopProduct|null>(null);
  const [counting,setCounting]=useState<ShopProduct|null>(null);
  const [variantsOpen,setVariantsOpen]=useState(false);
  const [inventoryAccess,setInventoryAccess]=useState<{
    shopId:string;g07:boolean;g08:boolean
  }|null>(null);
  useEffect(()=>{
    let active=true;
    setInventoryAccess(null);
    setVariantsOpen(false);
    setCounting(null);
    if(!g07CycleCountEnabled&&!g08ProductVariantEnabled)
      return ()=>{active=false;};
    // Even if the Web bundle has the feature compiled in, another merchant
    // must never see its controls without authenticated server readback.
    void storeFetch<{g07:boolean;g08:boolean}>(
      '/shops/'+shopId+'/inventory/pilot-modules'
    ).then(access=>{
      if(active)setInventoryAccess({shopId,g07:access.g07===true,g08:access.g08===true});
    }).catch(()=>{
      if(active)setInventoryAccess({shopId,g07:false,g08:false});
    });
    return ()=>{active=false;};
  },[shopId]);
  const showG07=g07CycleCountEnabled&&inventoryAccess?.shopId===shopId&&inventoryAccess.g07;
  const showG08=g08ProductVariantEnabled&&inventoryAccess?.shopId===shopId&&inventoryAccess.g08;

  const [imageProductId,setImageProductId]=useState<string|null>(null);
  const [smartPackOpen,setSmartPackOpen]=useState(false);
  useEffect(()=>{
    if(!imageProductId)return;
    const onEscape=(event:KeyboardEvent)=>{if(event.key==='Escape')setImageProductId(null);};
    window.addEventListener('keydown',onEscape);
    return ()=>window.removeEventListener('keydown',onEscape);
  },[imageProductId]);
  const [imageRevision,setImageRevision]=useState(0);
  const [movementKind,setMovementKind]=useState<'IN'|'OUT'|'CORRECTION'>('IN'),[movementQty,setMovementQty]=useState('1'),[movementReason,setMovementReason]=useState('');
  const [history,setHistory]=useState<{product:ShopProduct;rows:{kind:string;deltaPieces:number;beforePieces:number;afterPieces:number;reason:string;createdAt:string}[]}|null>(null);
  const [filter,setFilter]=useState('');
  const [csvOpen,setCsvOpen]=useState(false);
  const [priceCenterOpen,setPriceCenterOpen]=useState(false);
  const [pharmacyStatusOpen,setPharmacyStatusOpen]=useState(false);
  const [statusFilter,setStatusFilter]=useState<'all'|'active'|'inactive'>('all');
  const [pageBusy,setPageBusy]=useState(false),[hasMore,setHasMore]=useState(false);
  const [listSummary,setListSummary]=useState<{totalCount:number;activeCount:number;trackedCount:number;matchingCount:number}|null>(null);
  const pageRequest=useRef(0),loadMoreFlight=useRef(false);
  const searchKey=shopId+'|'+filter.trim().toLocaleLowerCase()+'|'+statusFilter;
  const currentSearchKey=useRef(searchKey);
  currentSearchKey.current=searchKey;
  const [formOpen,setFormOpen]=useState(()=>typeof window==='undefined'||!window.matchMedia('(max-width:680px)').matches);
  const formRef=useRef<HTMLElement|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const pendingAdjustment=useRef<{productId:string;key:string;body:{kind:'IN'|'OUT'|'CORRECTION';quantity:string|number;reason:string}}|null>(null);
  async function loadPage(append=false){
    if(append&&(pageBusy||loadMoreFlight.current||!hasMore))return;
    const seq=append?pageRequest.current:++pageRequest.current;
    const queryAtStart=searchKey;
    if(append)loadMoreFlight.current=true;
    setPageBusy(true);
    try{
      const offset=append?items.length:0;
      const params=new URLSearchParams({limit:'100',offset:String(offset),search:filter.trim(),status:statusFilter,summary:'1'});
      const result=await storeFetch<{products:ShopProduct[];hasMore:boolean;totalCount:number;activeCount:number;trackedCount:number;matchingCount:number}>(
        '/shops/'+shopId+'/products?'+params.toString());
      if(seq!==pageRequest.current||queryAtStart!==currentSearchKey.current)return;
      setItems(previous=>append?[...previous,...result.products]:result.products);
      if(!append)setSelected([]);
      setHasMore(result.hasMore);
      setListSummary({totalCount:result.totalCount,activeCount:result.activeCount,trackedCount:result.trackedCount,matchingCount:result.matchingCount});
    }catch(e){
      if(seq===pageRequest.current&&queryAtStart===currentSearchKey.current)setError((e as Error).message);
    }finally{
      if(seq===pageRequest.current&&queryAtStart===currentSearchKey.current)setPageBusy(false);
      if(append)loadMoreFlight.current=false;
    }
  }
  async function reload(){await loadPage(false);}
  useEffect(()=>{
    setItems([]);setHasMore(false);setSelected([]);setListSummary(null);
    const task=setTimeout(()=>{void reload();},filter.trim()?250:0);
    return ()=>{clearTimeout(task);pageRequest.current++;};
  },[shopId,filter,statusFilter]);
  useEffect(()=>{
    setCategories([]);
    void storeFetch<{categories:CatalogCategory[]}>('/shops/'+shopId+'/retail/categories')
      .then(result=>setCategories(result.categories)).catch(e=>setError(e.message));
  },[shopId]);
  useEffect(()=>{let current=true;setAutoPublishDefault(null);setPublicationChoice(undefined);void storeFetch<{autoPublish:boolean;enabled:boolean}>('/shops/'+shopId+'/storefront/settings').then(r=>{if(current)setAutoPublishDefault(r.autoPublish===true&&r.enabled===true);}).catch(()=>{});return ()=>{current=false;};},[shopId]);
  useEffect(()=>{if(!stockAdjustProductId)return;const target=items.find(p=>p.id===stockAdjustProductId);if(!target)return;setAdjusting(target);onStockAdjustmentOpened?.();},[stockAdjustProductId,items,onStockAdjustmentOpened]);
  function clear(){setPublicationChoice(undefined);setEditing(null);setName('');setSku('');setPrice('');setCostPrice('');setManufacturerCodes('');setCategoryId('');setTrackStock(false);setInitialStock('0');setUnitCode('PCS');setConfirmStockResume(false);}
  const editingProduct=items.find(p=>p.id===editing);
  const resumingStock=!!editingProduct&&!editingProduct.trackStock&&trackStock;
  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(resumingStock&&!confirmStockResume){setError(t('catalogEx.resumeCheck'));return;}
    setBusy(true);setError('');setNotice('');
    try{
      const costPriceMinor=costPrice.trim()===''?null:takaToMinor(costPrice);
      if(costPriceMinor!==null&&costPriceMinor>10_000_000_000)throw new Error(t('catalogEx.maxCost'));
      const initial=initialStock.trim()||'0';
      if(!editing&&trackStock)quantityToBaseUnits(initial,unitCode);
      const manufacturerBarcodes=manufacturerCodes.split(/[,\n\r]+/).map(s=>s.trim()).filter(Boolean);
      const payload={name,sku,manufacturerBarcodes,unitPriceMinor:takaToMinor(price),costPriceMinor,categoryId:categoryId||null,active:editing?(items.find(p=>p.id===editing)?.active??true):true,trackStock,unitCode,...(publicationChoice===undefined?{}:{storefrontPublished:unitCode==='PCS'&&publicationChoice}),...(editing?{}:unitCode==='PCS'?{initialStockPieces:Number(initial)}:{initialStockQuantity:initial})};
      await storeFetch('/shops/'+shopId+'/products'+(editing?'/'+editing:''),editing?'PATCH':'POST',payload);
      await reload();onSaved?.();clear();
      if(window.matchMedia('(max-width:680px)').matches)setFormOpen(false);
      setNotice(t(resumingStock?'catalogEx.resumed':editing?'catalogEx.updated':'catalogEx.saved'));
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function toggle(p:ShopProduct){
    setError('');
    try{
      await storeFetch('/shops/'+shopId+'/products/'+p.id,'PATCH',{
        name:p.name,sku:p.sku,unitPriceMinor:p.unitPriceMinor,active:!p.active,trackStock:p.trackStock
      });
      await reload();onSaved?.();
    }catch(e){setError((e as Error).message);}
  }
  // The server filters across the full shop catalog; local filtering misses rows beyond page 1.
  const filtered=items;
  const activeCount=listSummary?.activeCount??items.filter(p=>p.active).length;
  const trackedCount=listSummary?.trackedCount??items.filter(p=>p.trackStock).length;
  const totalCount=listSummary?.totalCount??items.length;
  function beginEdit(p:ShopProduct){
    setPublicationChoice(undefined);setEditing(p.id);setName(p.name);setSku(p.sku);setManufacturerCodes((p.manufacturerBarcodes??[]).join('\n'));setPrice(priceText(p.unitPriceMinor));setCostPrice(p.costPriceMinor==null?'':priceText(p.costPriceMinor));setCategoryId(p.categoryId??'');setTrackStock(p.trackStock);setUnitCode(p.unitCode??'PCS');
    setConfirmStockResume(false);setError('');setNotice('');setFormOpen(true);
    if(window.matchMedia('(max-width:680px)').matches)window.requestAnimationFrame(()=>formRef.current?.scrollIntoView({behavior:'smooth',block:'start'}));
  }
  async function adjustStock(e:React.FormEvent){
    e.preventDefault();if(!adjusting)return;
    let q:number;
    try{q=quantityToBaseUnits(movementQty.trim(),adjusting.unitCode??'PCS');}
    catch{setError(t('catalogEx.stockInvalid'));return;}
    setBusy(true);setError('');
    try{
      const body={kind:movementKind,quantity:(adjusting.unitCode??'PCS')==='PCS'?q:movementQty.trim(),reason:movementReason};
      const pending=pendingAdjustment.current;
      if(!pending||pending.productId!==adjusting.id||JSON.stringify(pending.body)!==JSON.stringify(body))pendingAdjustment.current={productId:adjusting.id,key:crypto.randomUUID(),body};
      const res=await fetch('/api/shops/'+shopId+'/products/'+adjusting.id+'/stock',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':pendingAdjustment.current!.key},body:JSON.stringify(body)});
      const data=await res.json();if(!res.ok)throw Error(data.message||t('catalogEx.stockFailed'));
      pendingAdjustment.current=null;
      setAdjusting(null);setMovementReason('');await reload();onSaved?.();setNotice(t('catalogEx.stockSaved'));
    }catch(err){setError((err as Error).message)}finally{setBusy(false)}
  }
  async function showHistory(p:ShopProduct){
    setError('');
    try{const data=await storeFetch<{movements:typeof history extends never ? never : {kind:string;deltaPieces:number;beforePieces:number;afterPieces:number;reason:string;createdAt:string}[]}>('/shops/'+shopId+'/products/'+p.id+'/stock-history');setHistory({product:p,rows:data.movements});}
    catch(err){setError((err as Error).message)}
  }
  return <div className="catalog-workspace">
    <div className="catalog-overview" aria-label={t('catalogEx.overview')}>
      <div className="catalog-overview-card"><span className="catalog-overview-icon"><Boxes size={20}/></span><div><small>{t('catalog.total')}</small><strong>{totalCount}</strong></div></div>
      <div className="catalog-overview-card"><span className="catalog-overview-icon"><PackageCheck size={20}/></span><div><small>{t('catalog.active')}</small><strong>{activeCount}</strong></div></div>
      <div className="catalog-overview-card"><span className="catalog-overview-icon"><Barcode size={20}/></span><div><small>{t('catalog.stockTracking')}</small><strong>{trackedCount}</strong></div></div>
    </div>
    <div className="catalog-import-toggle">
      <button type="button" className="secondary" aria-expanded={csvOpen} onClick={()=>setCsvOpen(x=>!x)}>{t(csvOpen?'catalog.closeCsv':'catalog.importCsv')}</button>
      <button type="button" className="secondary" aria-expanded={priceCenterOpen} onClick={()=>setPriceCenterOpen(v=>!v)}>{language==='bn'?'Global Price Center':'Global Price Center'}</button>
      <button type="button" className="secondary" aria-expanded={pharmacyStatusOpen} onClick={()=>setPharmacyStatusOpen(v=>!v)}>{language==='bn'?'Pharmacy প্রস্তুতি':'Pharmacy readiness'}</button>
      {showG08&&<button type="button" className="secondary" onClick={()=>setVariantsOpen(true)}>{language==='bn'?'সাইজ / রঙের ভ্যারিয়েন্ট':'Manage Size / Color Variants'}</button>}
      {smartPackEnabled&&<button type="button" className="secondary" onClick={()=>setSmartPackOpen(true)}>{language==='bn'?'বক্স / শেলফ QR':'Smart Pack / Shelf QR'}</button>}
    </div>
    {csvOpen&&<React.Suspense fallback={<p role="status">{t('catalog.csvLoading')}</p>}>
      <ProductCsvImport key={shopId} shopId={shopId} categories={categories}
        onImported={async()=>{await reload();onSaved?.();}}/>
    </React.Suspense>}
    {priceCenterOpen&&<React.Suspense fallback={<p role="status">{language==='bn'?'মূল্য ব্যবস্থাপনা লোড হচ্ছে…':'Loading Price Center…'}</p>}><GlobalPriceCenter key={shopId} shopId={shopId} onChanged={()=>{void reload();onSaved?.();}}/></React.Suspense>}
    {pharmacyStatusOpen&&<React.Suspense fallback={<p role="status">{language==='bn'?'Pharmacy তথ্য লোড হচ্ছে…':'Loading Pharmacy readiness…'}</p>}><PharmacyReadinessPanel key={shopId} shopId={shopId} language={language}/></React.Suspense>}
    {(error||notice)&&<div className="catalog-feedback">{error&&<p className="alert error" role="alert">{error}</p>}{notice&&<p className="alert success">{notice}</p>}</div>}
    <div className="store-tools-layout catalog-main-grid">
      <section ref={formRef} className={'panel store-tool-card catalog-form-panel'+(formOpen?' is-expanded':'')}>
        <div className="catalog-form-header">
          <div className="catalog-heading-cluster">
            <span className="catalog-heading-icon"><PackagePlus size={21}/></span>
            <div><div className="tool-eyebrow">{editing?'EDIT PRODUCT':'ADD NEW PRODUCT'}</div>
              <h2>{t(editing?'catalog.editTitle':'catalog.addTitle')}</h2>
              <p className="catalog-heading-description">{t('catalog.formHelp')}</p>
            </div>
          </div>
          <button type="button" className="catalog-form-toggle" aria-label={t(formOpen?'catalog.closeForm':'catalog.openForm')} aria-expanded={formOpen} onClick={()=>setFormOpen(v=>!v)}>
            {formOpen?<ChevronUp size={18}/>:<Plus size={18}/>}
            <span>{t(formOpen?'catalog.closeForm':'catalog.openForm')}</span>
          </button>
        </div>
        {formOpen&&<>
          <form className="tool-fields catalog-fields" onSubmit={submit}>
            <div style={{gridColumn:'1 / -1'}}>
              <DocumentScanAssist shopId={shopId} disabled={busy}
                fields={[
                  {key:'name',label:'পণ্যের নাম'},
                  {key:'sku',label:'SKU / কোড'},
                  {key:'price',label:'বিক্রয় মূল্য (BDT)'},
                  {key:'costPrice',label:'ক্রয় মূল্য (BDT)'}
                ]}
                onApply={draft=>{
                  if(draft.name)setName(draft.name);
                  if(draft.sku)setSku(draft.sku);
                  if(draft.price)setPrice(draft.price);
                  if(draft.costPrice)setCostPrice(draft.costPrice);
                }}
              />
            </div>
            <label>{t('catalog.productName')}<input required maxLength={160} value={name} onChange={e=>setName(e.target.value)} placeholder={t('catalog.productExample')}/></label>
            <label>{t('catalog.sku')}<input maxLength={48} value={sku} onChange={e=>setSku(e.target.value)} placeholder="PRD-001"/></label>
            <label>প্যাকেটের EAN/UPC/GTIN বারকোড (ঐচ্ছিক)
              <textarea rows={2} value={manufacturerCodes} onChange={e=>setManufacturerCodes(e.target.value)}
                placeholder="036000291452" aria-label="প্রস্তুতকারকের বারকোড"
                title="সর্বোচ্চ ৫টি; প্রতিটি আলাদা লাইনে বা কমা দিয়ে লিখুন"/>
              <small>প্যাকেটে থাকা আসল বারকোড স্ক্যান করে এখানে দিন। Check digit যাচাই হয়; নিজস্ব Ozzyl বারকোড অপরিবর্তিত থাকবে।</small>
            </label>
            <label>{t('catalog.category')}
              <select aria-label={t('catalog.selectCategory')} value={categoryId} onChange={e=>setCategoryId(e.target.value)}>
                <option value="">{t('catalog.noCategory')}</option>
                {categories.filter(c=>!c.archivedAt).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
                {categoryId&&!categories.some(c=>c.id===categoryId&&!c.archivedAt)&&<option value={categoryId}>{t('catalog.archiveCategory')}</option>}
              </select>
            </label>
            <label>{t('catalog.salesUnit')}
              <select aria-label={t('catalogEx.salesUnit')} value={unitCode} disabled={!!editing} onChange={e=>{setUnitCode(e.target.value as UnitCode);setInitialStock('0');}}>
                <option value="PCS">{t('catalogEx.pcs')}</option><option value="KG">{t('catalogEx.kg')}</option>
                <option value="G">{t('catalogEx.g')}</option><option value="L">{t('catalogEx.l')}</option>
                <option value="ML">{t('catalogEx.ml')}</option><option value="M">{t('catalogEx.m')}</option>
                <option value="CM">{t('catalogEx.cm')}</option>
              </select>
            </label>
            <div className="catalog-pricing-fields">
              <label>{t('catalogEx.cost')}<input aria-label={t('catalogEx.cost')} inputMode="decimal" value={costPrice} onChange={e=>setCostPrice(e.target.value)} placeholder="অজানা"/><small className="tool-muted">{t('catalog.ownerOnly')}</small></label>
              <label>{t('catalogEx.sale')} / {UNIT_LABEL[unitCode]}<input required inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)} placeholder="0.00"/></label>
            </div>
            {costPrice.trim()!==''&&Number(price)>0&&Number.isFinite(Number(costPrice))&&Number(costPrice)>=0&&
              <p className="catalog-margin-hint" role="status">{t('catalogEx.margin')} {UNIT_LABEL[unitCode]}
                <strong>{(((Number(price)-Number(costPrice))/Number(price))*100).toFixed(1)}%</strong>
                <small>{t('catalogEx.marginHelp')}</small>
              </p>}
            <label className="stock-form-extra catalog-stock-option"><input type="checkbox" checked={trackStock} onChange={e=>{setTrackStock(e.target.checked);setConfirmStockResume(false);}}/> <span><strong>{t(unitCode==='PCS'?'catalogEx.trackPcs':'catalogEx.trackUnit')}</strong><small>{t('catalogEx.unitHint')}</small></span></label>
            <label className="stock-form-extra catalog-stock-option"><input type="checkbox" checked={unitCode==='PCS'&&(publicationChoice??(editing?editingProduct?.storefrontPublished===true:autoPublishDefault===true))} disabled={unitCode!=='PCS'||(!!editing&&editingProduct?.active===false&&!editingProduct.storefrontPublished)} onChange={e=>setPublicationChoice(e.target.checked)}/><span><strong>{language==='bn'?'অনলাইন স্টোরে দেখান':'Show in online store'}</strong><small>{language==='bn'?'শুধু সক্রিয় পিসভিত্তিক পণ্য; স্টোর চালু থাকলে ক্রেতারা দেখতে পাবেন।':'Active piece-based items only; visible when the public store is enabled.'}</small></span></label>
            {resumingStock&&<div role="alert" className="alert"><p>{formatStockQuantity(editingProduct!.stockOnHand,editingProduct!.unitCode??'PCS')}. {t('catalogEx.resumeWarning')}</p><label><input type="checkbox" checked={confirmStockResume} onChange={e=>setConfirmStockResume(e.target.checked)}/> {t('catalogEx.resumeConfirm')}</label></div>}
            {editingProduct?.trackStock&&!trackStock&&<p className="tool-muted">{formatStockQuantity(editingProduct.stockOnHand,editingProduct.unitCode??'PCS')}. {t('catalogEx.offWarning')}</p>}
            {!editing&&trackStock&&<label>{t('catalogEx.initial')} ({UNIT_LABEL[unitCode]})<input aria-label={t('catalogEx.initial')} inputMode="decimal" type="number" min="0" max="1000000" step={unitCode==='PCS'?'1':'0.001'} value={initialStock} onChange={e=>setInitialStock(e.target.value)}/><small>{t('catalogEx.initialExample')}</small></label>}
            {editing&&<p className="tool-muted">{t('catalogEx.adjustHint')}</p>}
            <button className="primary catalog-save-btn" disabled={busy||(resumingStock&&!confirmStockResume)}><Save size={17}/>{t(busy?'bill.saving':editing?'catalog.saveChanges':'catalog.saveProduct')}</button>
            {editing&&<button type="button" className="secondary catalog-cancel" onClick={clear}><RotateCcw size={16}/>{t('catalogEx.close')}</button>}
          </form>
          <div className="catalog-form-tip"><Check size={15}/>{t('catalogEx.trackingOptional')}</div>
          {sellingUnitsEnabled&&editingProduct&&<ProductSellingUnitsEditor key={editingProduct.id} shopId={shopId} productId={editingProduct.id}/>}
        </>}
        {!formOpen&&<p className="catalog-closed-hint">{t('catalogEx.openForm')}</p>}
      </section>
      <section className="panel store-tool-card catalog-list-panel">
        <div className="catalog-list-header">
          <div className="catalog-heading-cluster">
            <span className="catalog-heading-icon"><Boxes size={21}/></span>
            <div><div className="tool-eyebrow">PRODUCT CATALOG</div><h2>{t('catalog.searchHeading')}</h2>
              <p className="catalog-heading-description">{t('catalog.searchHelp')}</p>
            </div>
          </div>
          <span className="catalog-results-count">{number(filtered.length)} / {number(listSummary?.matchingCount??filtered.length)} {t('catalog.results')}</span>
        </div>
        {(!formOpen)&&<button type="button" className="catalog-new-mobile primary" onClick={()=>{setFormOpen(true);window.requestAnimationFrame(()=>formRef.current?.scrollIntoView({behavior:'smooth',block:'start'}));}}><Plus size={17}/>{t('catalog.addTitle')}</button>}
        <label className="catalog-search-field"><Search size={18}/><input className="catalog-search" aria-label={t('catalog.search')} placeholder={t('catalog.searchPlaceholder')} value={filter} onChange={e=>setFilter(e.target.value)}/></label>
        <div className="catalog-filter-row" role="group" aria-label={t('catalogEx.filterAria')}>
          <span className="catalog-filter-caption"><SlidersHorizontal size={15}/> {t('catalog.filter')}</span>
          <button type="button" className={statusFilter==='all'?'active':''} aria-pressed={statusFilter==='all'} onClick={()=>setStatusFilter('all')}>{t('catalog.all')} ({number(totalCount)})</button>
          <button type="button" className={statusFilter==='active'?'active':''} aria-pressed={statusFilter==='active'} onClick={()=>setStatusFilter('active')}>{t('catalog.enabled')} ({number(activeCount)})</button>
          <button type="button" className={statusFilter==='inactive'?'active':''} aria-pressed={statusFilter==='inactive'} onClick={()=>setStatusFilter('inactive')}>{t('catalog.disabled')} ({number(totalCount-activeCount)})</button>
        </div>
        <div className="stock-batch-list catalog-batch-toolbar">
          <span className="catalog-selection-count">{number(selected.length)} {t('catalog.selected')}</span>
          <button type="button" className="secondary catalog-batch-print" disabled={!selected.length} onClick={()=>setPrintSelection(items.filter(p=>selected.includes(p.id)))}><Printer size={15}/>{t('catalog.batchLabels')}</button>
          <button type="button" className="text-btn" onClick={()=>setSelected(v=>Array.from(new Set([...v,...filtered.map(p=>p.id)])))}>{t('catalog.selectAll')}</button>
          <button type="button" className="text-btn" onClick={()=>setSelected([])}>{t('catalog.deselect')}</button>
        </div>
        <div className="catalog-list" aria-label={t('catalog.list')}>
          {filtered.map(p=><article className="catalog-item" key={p.id}>
            <div className="catalog-item-main">
              <div className="catalog-item-ident">
                <label className="stock-product-actions catalog-product-title">
                  <input aria-label={p.name+' '+t('catalogEx.selectItem')} type="checkbox" checked={selected.includes(p.id)} onChange={e=>setSelected(v=>e.target.checked?[...v.filter(id=>id!==p.id),p.id]:v.filter(id=>id!==p.id))}/>
                  <span className="catalog-product-icon"><ProductImageThumbnail key={p.id+'-'+imageRevision} shopId={shopId} productId={p.id}/></span>
                  <span className="catalog-product-name"><strong>{p.name}</strong><small>{p.sku||t('catalog.noSku')}{p.categoryId?' · '+(categories.find(c=>c.id===p.categoryId)?.name??t('catalogEx.archived')):''}</small></span>
                </label>
                <div className="catalog-badges">
                  <span className={'catalog-status '+(p.active?'status-active':'status-inactive')}>{t(p.active?'catalog.enabled':'catalog.disabled')}</span>
                  {p.trackStock&&<span className={'catalog-stock-tag'+((p.availablePieces??p.stockOnHand)<=0?' empty':'')}>{formatStockQuantity(p.stockOnHand,p.unitCode??'PCS')} {t('catalogEx.inStock')} · {formatStockQuantity(p.availablePieces??p.stockOnHand,p.unitCode??'PCS')} {t('catalogEx.available')}</span>}
                </div>
                <span className="stock-product-meta"><Barcode size={14}/>{p.barcodeCode}{p.manufacturerBarcodes?.length?' · EAN/UPC '+p.manufacturerBarcodes.join(', '):''} · {p.trackStock?t('catalogEx.stock')+' '+formatStockQuantity(p.stockOnHand,p.unitCode??'PCS')+((p.reservedPieces??0)>0?' · '+t('catalogEx.reserved')+' '+formatStockQuantity(p.reservedPieces??0,p.unitCode??'PCS'):''):t('catalogEx.untracked')}</span>
              </div>
              <div className="catalog-price"><small>{t('catalog.salePrice')}</small><strong>{formatBDT(p.unitPriceMinor)}</strong><small>{t('catalog.costPrice')}: {p.costPriceMinor==null?t('catalog.unknown'):formatBDT(p.costPriceMinor)}</small></div>
            </div>
            <div className="catalog-actions">
              <button type="button" className="catalog-action-primary" onClick={()=>beginEdit(p)} aria-label={p.name+' '+t('catalogEx.edit')}><Pencil size={15}/>{t('catalog.edit')}</button>
              <button type="button" className="secondary" onClick={()=>setImageProductId(p.id)} aria-label={p.name+' '+t('catalogEx.photo')}><ImagePlus size={15}/>{t('catalog.image')}</button>
              <button type="button" className="secondary" onClick={()=>setPrintSelection([p])}><Printer size={15}/>{t('catalog.printLabel')}</button>
              <button type="button" className="secondary" disabled={!p.trackStock} onClick={()=>{pendingAdjustment.current=null;setAdjusting(p);setMovementKind('IN');setMovementQty('1');setMovementReason('');}}><PackageCheck size={15}/>{t('catalog.stockAdjust')}</button>
              {showG07&&<button type="button" className="secondary" disabled={!p.trackStock||!p.active} onClick={()=>setCounting(p)}><History size={15}/>{language==='bn'?'স্টক গণনা':'Cycle Count'}</button>}
              <button type="button" className="text-btn" onClick={()=>void showHistory(p)}><History size={15}/>{t('catalog.history')}</button>
              <button type="button" className="text-btn" onClick={()=>void toggle(p)}>{p.active?<PackageX size={15}/>:<Check size={15}/>} {t(p.active?'catalog.disabled':'catalog.enabled')}</button>
            </div>
          </article>)}
          {pageBusy&&<p role="status">{t('catalogEx.loading')}</p>}
          {!pageBusy&&filtered.length===0&&<div className="catalog-empty"><Boxes size={27}/><strong>{t(items.length===0?'catalog.none':'catalog.notFound')}</strong><p>{t(items.length===0?'catalogEx.emptyNew':'catalogEx.emptySearch')}</p></div>}
        </div>
        {hasMore&&<button type="button" className="secondary catalog-more" disabled={pageBusy}
          onClick={()=>{void loadPage(true);}}>{t(pageBusy?'catalogEx.loadingMore':'catalogEx.more')}</button>}
        {!hasMore&&items.length>0&&<small className="catalog-results-count" role="status">{t('catalog.loadedAll')}</small>}
      </section>
    </div>
    {imageProductId&&typeof document!=='undefined'&&createPortal(<div className="stock-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="product-image-dialog-title" onMouseDown={e=>{if(e.target===e.currentTarget)setImageProductId(null);}}>
      <div className="stock-modal product-image-modal">
        <div className="stock-modal-head">
          <h2 id="product-image-dialog-title">{items.find(item=>item.id===imageProductId)?.name??t('catalogEx.photo')} — {t('catalogEx.image')}</h2>
          <button type="button" className="secondary" autoFocus onClick={()=>setImageProductId(null)}>{t('catalogEx.close')}</button>
        </div>
        <ProductImageEditor shopId={shopId} productId={imageProductId} onChange={()=>{setImageRevision(v=>v+1);void reload();onSaved?.();}}/>
      </div>
    </div>,document.body)}
    {smartPackOpen&&<React.Suspense fallback={<p role="status">Smart Pack লোড হচ্ছে…</p>}>
      <SmartPackManager shopId={shopId} onClose={()=>setSmartPackOpen(false)}/>
    </React.Suspense>}
    {variantsOpen&&<React.Suspense fallback={<p role="status">{language==='bn'?'ভ্যারিয়েন্ট লোড হচ্ছে…':'Loading variants…'}</p>}>
      <ProductVariantManager shopId={shopId} onClose={()=>setVariantsOpen(false)} onSaved={()=>{void reload();onSaved?.();}}/>
    </React.Suspense>}
    {counting&&<React.Suspense fallback={<p role="status">{language==='bn'?'স্টক গণনা লোড হচ্ছে…':'Loading stock count…'}</p>}>
      <StockCycleCounts shopId={shopId} product={counting} onClose={()=>setCounting(null)} onCommitted={()=>{void reload();onSaved?.();}}/>
    </React.Suspense>}
    {adjusting&&<div className="stock-modal-backdrop" role="dialog" aria-label={t('catalogEx.stockAdjustment')}><div className="stock-modal"><h2>{adjusting.name} — {t('catalogEx.stockAdjustment')}</h2><p>{t('catalogEx.current')}: {formatStockQuantity(adjusting.stockOnHand,adjusting.unitCode??'PCS')}</p><form className="tool-fields" onSubmit={e=>void adjustStock(e)}>
      <label>{t('catalogEx.changeKind')}<select value={movementKind} onChange={e=>setMovementKind(e.target.value as 'IN'|'OUT'|'CORRECTION')}><option value="IN">{t('catalogEx.addStock')}</option><option value="OUT">{t('catalogEx.removeStock')}</option><option value="CORRECTION">{t('catalogEx.setStock')}</option></select></label>
      <label>{t(movementKind==='CORRECTION'?'catalogEx.corrected':'catalogEx.quantity')} ({UNIT_LABEL[adjusting.unitCode??'PCS']})<input required aria-label={t('catalogEx.stockQty')} type="number" min={movementKind==='CORRECTION'?'0':(adjusting.unitCode??'PCS')==='PCS'?'1':'0.001'} max="1000000" step={(adjusting.unitCode??'PCS')==='PCS'?'1':'0.001'} value={movementQty} onChange={e=>setMovementQty(e.target.value)}/></label>
      <label>{t('catalogEx.reason')}<input required minLength={3} maxLength={300} value={movementReason} onChange={e=>setMovementReason(e.target.value)} placeholder={t('catalogEx.reasonHint')}/></label>
      <div className="stock-modal-actions"><button className="secondary" type="button" onClick={()=>{pendingAdjustment.current=null;setAdjusting(null);}}>{t('catalogEx.close')}</button><button className="primary" disabled={busy}>{t('catalogEx.saveStock')}</button></div>
    </form></div></div>}
    {history&&<div className="stock-modal-backdrop" role="dialog" aria-label={t('catalogEx.history')}><div className="stock-modal"><div className="stock-modal-head"><h2>{history.product.name} — {t('catalogEx.audit')}</h2><button className="secondary" onClick={()=>setHistory(null)}>{t('catalogEx.close')}</button></div>{history.rows.map((m,i)=><p key={i}>{new Date(m.createdAt).toLocaleString(getStoredLanguage()==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})} — {stockMovementName(m.kind)} {m.deltaPieces<0?'-':'+'}{formatStockQuantity(Math.abs(m.deltaPieces),history.product.unitCode??'PCS')} ({formatStockQuantity(m.beforePieces,history.product.unitCode??'PCS')}→{formatStockQuantity(m.afterPieces,history.product.unitCode??'PCS')}) — {m.reason}</p>)}{!history.rows.length&&<p>{t('catalogEx.noMovements')}</p>}</div></div>}
    {import.meta.env.VITE_ENABLE_MUS04_SCALE==='true'&&<React.Suspense fallback={<p role="status">Scale Setup লোড হচ্ছে…</p>}>
      <ScaleBarcodeSettings shopId={shopId} products={items}/>
    </React.Suspense>}
    {import.meta.env.VITE_ENABLE_MUS03_MIXED_BUNDLES==='true'&&<React.Suspense fallback={<p role="status">Bundle লোড হচ্ছে…</p>}>
      <MixedBundleManager shopId={shopId} products={items}/>
    </React.Suspense>}
    {printSelection.length>0&&<React.Suspense fallback={<p>{t('catalogEx.previewLoading')}</p>}><StockLabels shopId={shopId} products={printSelection} onClose={()=>setPrintSelection([])}/></React.Suspense>}
  </div>;
}
async function processLogo(file:File){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error(translate('catalogEx.photoType',getStoredLanguage()));
  if(file.size>4*1024*1024)throw new Error(translate('catalogEx.photoLarge',getStoredLanguage()));
  const bitmap=await createImageBitmap(file);
  try{
    const scale=Math.min(1,400/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error(translate('catalogEx.photoProcess',getStoredLanguage()));
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const encoded=canvas.toDataURL('image/webp',.74);
    if(encoded.length>175000)throw new Error(translate('catalogEx.logoSmaller',getStoredLanguage()));
    return encoded;
  }finally{bitmap.close();}
}
export function BrandingSettings({shopId,onSaved}:{shopId:string;onSaved:(value:ShopBranding)=>void}){
  const {t,language}=useLanguage();
  const [value,setValue]=useState<ShopBranding>({name:'',address:'',phone:'',footer:'ধন্যবাদ, আবার আসবেন।',logoDataUrl:null,defaultPaper:'POS80',defaultTemplate:'pos80_classic',
    printerType:'THERMAL',templatePreferences:{}});
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [savedProfile,setSavedProfile]=useState<{paper:PrintPaper;template:PrintTemplateId}>({paper:'POS80',template:'pos80_classic'});
  useEffect(()=>{setError('');setNotice('');void storeFetch<ShopBranding>('/shops/'+shopId+'/receipt-settings').then(data=>{
    const preferences=resolvedPreferences(data.templatePreferences,data.defaultTemplate);
    const template=preferences[data.defaultPaper]??resolvedTemplateForPaper(data.defaultPaper,data.defaultTemplate);
    setValue({...data,defaultTemplate:template,printerType:defaultPrinterForPaper(data.defaultPaper),templatePreferences:preferences});
    setSavedProfile({paper:data.defaultPaper,template});
  }).catch(e=>setError(e.message));},[shopId]);
  function choosePaper(paper:PrintPaper){
    setValue(current=>({...current,printerType:defaultPrinterForPaper(paper),defaultPaper:paper,
      defaultTemplate:current.templatePreferences?.[paper]??resolvedTemplateForPaper(paper,current.defaultTemplate)}));
  }
  function choosePrinter(printer:PrinterType){
    const paper=printer==='THERMAL'?'POS80':'A4';
    choosePaper(paper);
  }
  function chooseTemplate(template:PrintTemplateId){
    setValue(current=>({...current,defaultTemplate:template,templatePreferences:{...current.templatePreferences,[current.defaultPaper]:template}}));
  }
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
      const template=resolvedTemplateForPaper(value.defaultPaper,value.defaultTemplate);
      const payload={...value,printerType:defaultPrinterForPaper(value.defaultPaper),defaultTemplate:template,
        templatePreferences:{...value.templatePreferences,[value.defaultPaper]:template}};
      await storeFetch('/shops/'+shopId+'/receipt-settings','PUT',payload);
      setValue(payload);setSavedProfile({paper:payload.defaultPaper,template});
      setNotice(t('branding.saved'));onSaved(payload);
    }catch(err){setError((err as Error).message);}
    finally{setBusy(false);}
  }
  async function submit(e:React.FormEvent){e.preventDefault();await saveSettings();}
  return <div className="store-tools-layout">
    <section className="panel store-tool-card">
      <div className="tool-eyebrow"><ImagePlus size={17}/>{t('branding.identity')}</div>
      <h2>{t('branding.shopInfo')}</h2><p className="tool-muted">{t('branding.intro')}</p>
      {error&&<p role="alert" className="alert error">{error}</p>}
      {notice&&<p className="alert success">{notice}</p>}
      <form className="tool-fields" onSubmit={submit}>
        <label>{t('branding.shopName')}<input required maxLength={100} value={value.name} onChange={e=>change('name',e.target.value)}/></label>
        <label>{t('branding.address')}<textarea rows={2} maxLength={260} value={value.address} onChange={e=>change('address',e.target.value)} placeholder={t('branding.addressPlaceholder')}/></label>
        <label>{t('branding.contact')}<input maxLength={45} value={value.phone} onChange={e=>change('phone',e.target.value)} placeholder="+880…"/></label>
        <label>{t('branding.footer')}<input maxLength={160} value={value.footer} onChange={e=>change('footer',e.target.value)}/></label>
        <label>{t('branding.logo')}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>void updateLogo(e)}/></label>
        {value.logoDataUrl&&<div className="logo-control"><img src={value.logoDataUrl} alt={t('branding.logoAlt')}/><button type="button" className="secondary" onClick={()=>setValue(x=>({...x,logoDataUrl:null}))}>{t('branding.removeLogo')}</button></div>}
        <button className="primary" disabled={busy}><Save size={17}/>{t(busy?'bill.saving':'branding.saveShop')}</button>
      </form>
    </section>
    <section className="panel store-tool-card">
      <div className="tool-eyebrow"><Check size={17}/>{t('branding.preview')}</div>
      <div className="brand-preview">
        {value.logoDataUrl?<img src={value.logoDataUrl} alt={t('branding.logoPreview')}/>:<span className="brand-preview-placeholder">O</span>}
        <h2>{value.name||t('common.yourShop')}</h2>
        {value.address&&<p>{value.address}</p>}
        {value.phone&&<p>{t('receipt.phone')}: {value.phone}</p>}
        <div className="brand-preview-rule"/>
        <p>INVOICE · #000001</p><strong>৳ 1,250.00</strong>
        <div className="brand-preview-rule"/><p>{value.footer}</p>
      </div>
      <p className="tool-muted">{t('branding.previewDesc')}</p>
    </section>
    <section className="panel invoice-studio-settings">
      <div className="print-profile-selector" aria-label={t('branding.printerSelect')}>
        <div><span className="tool-eyebrow"><Printer size={17}/> {t('catalogEx.paperStep')}</span>
          <h2>{t('branding.printerSelect')}</h2>
          <p className="tool-muted">{t('branding.printerDesc')}</p>
        </div>
        <div className="print-profile-selectors">
          <label>{t('branding.printerType')}
            <select aria-label={t('branding.printerType')} value={value.printerType??defaultPrinterForPaper(value.defaultPaper)}
              onChange={e=>choosePrinter(e.target.value as PrinterType)}>
              <option value="THERMAL">{t('branding.thermal')}</option>
              <option value="PAGE">{t('branding.page')}</option>
            </select>
          </label>
          <label>{t('branding.paper')}
            <select aria-label={t('branding.paper')} value={value.defaultPaper} onChange={e=>choosePaper(e.target.value as PrintPaper)}>
              {papersForPrinter(value.printerType??defaultPrinterForPaper(value.defaultPaper)).map(p=><option key={p} value={p}>{t(({POS80:'catalogEx.paper80',POS58:'catalogEx.paper58',A5:'catalogEx.paperA5',A4:'catalogEx.paperA4',LETTER:'catalogEx.paperLetter'} as const)[p])}</option>)}
            </select>
          </label>
        </div>
      </div>
      <InvoiceTemplateGallery paper={value.defaultPaper} selected={value.defaultTemplate}
        defaultValue={savedProfile.paper===value.defaultPaper?savedProfile.template:undefined} onSelect={chooseTemplate}/>
      <div className={'invoice-settings-preview invoice-paper-preview-'+value.defaultPaper}>
        <div className="invoice-preview-toolbar"><div><h3>{t('branding.livePreview')} · {value.defaultPaper}</h3>
          <small>{t('branding.sample')}</small></div>
          <span className="print-profile-preview-size">{t('catalogEx.previewStep')}</span>
        </div>
        <div className={'invoice-studio-preview-surface format-'+value.defaultPaper}>
          <InvoicePaper bill={{...previewInvoice,storeName:value.name||previewInvoice.storeName,storeAddress:value.address,storePhone:value.phone,storeLogoDataUrl:value.logoDataUrl,footer:value.footer}}
            template={value.defaultTemplate} paper={value.defaultPaper}/>
        </div>
        <p className="invoice-preview-hint">{t('branding.previewNote')}</p>
      </div>
      <div className="invoice-settings-actions"><small>{t('branding.current')} {savedProfile.paper} · {savedProfile.template}. {t('branding.preferences')}</small>
        <button type="button" className="primary" disabled={busy} onClick={()=>void saveSettings()}><Save size={16}/>{t(busy?'bill.saving':'branding.saveDefault')}</button></div>
    </section>
    <React.Suspense fallback={<p role="status">{t('branding.hardwareLoading')}</p>}>
      <HardwareSelfTest key={value.defaultPaper} paper={value.defaultPaper}/>
    </React.Suspense>
  </div>;
}
