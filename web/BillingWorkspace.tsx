import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ArrowRight,Barcode,CalendarDays,Check,ChevronDown,Keyboard,Package,Plus,Receipt,RefreshCw,Search,ShieldCheck,ShoppingBag,Trash2,Wallet} from 'lucide-react';
import {calculateLines,formatBDT,takaToMinor} from '../src/money.js';
import {formatStockQuantity,UNIT_LABEL,defaultCartQuantity,baseUnitsToQuantity,quantityToBaseUnits} from '../shared/quantity-units.js';
import type {ShopProduct} from './StoreTools.js';
import {activeSellingUnits,availableInSellingUnit,selectedSellingUnit,sellingUnitPriceHint,stepSellingQuantity,type SellingUnitProduct} from './commerce/selling-unit-presentation.js';
import {SerialSelection} from './SerialSelection.js';
import type {BatchPriceSuggestion} from './pharmacy-batch-draft-split.js';
import {PharmacyBatchPricePreview} from './PharmacyBatchPricePreview.js';
import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
const serialUiEnabled=commerceDeploymentEnabled('SERIAL_TRACKING','web',import.meta.env);
import {usePosKeyboardShortcuts,PosShortcutHints,PosSearchFeedback} from './retail/PosEnhancements.js';
import {ProductImageThumbnail} from './retail/ProductImageThumbnail.js';
import {DocumentScanAssist} from './DocumentScanAssist.js';
import {KeyboardBarcodeCollector} from './retail/barcode-capture.js';
import './billing-workspace.css';
import './billing-mobile.css';
import './walkin-checkout.css';
import './pos-held-drafts.css';
import './pos-catalog-save.css';
import {CustomerPicker} from './CustomerPicker.js';
import {NativeCameraScanner,androidCameraScannerAvailable} from './NativeCameraScanner.js';
import type {NativeSelection} from './retail/native-scanner-cart.js';
import type {CustomerDraft} from './customer-api.js';
import {useLanguage} from './i18n.js';
import {G11CouponCheckoutField,type G11CheckoutLine,type G11CheckoutQuote} from './G11CouponCheckoutField.js';
import {G11LoyaltyCheckoutField} from './G11LoyaltyCheckoutField.js';

export type BillingRow={id:string;description:string;quantity:string;price:string;productId?:string;saveToCatalog?:boolean;sellingUnitId?:string;sellingUnitQuoteVerified?:boolean;priceTier?:'RETAIL'|'WHOLESALE';bundleRecipeId?:string;bundleRecipeVersion?:string;bundleQuantity?:string;bundleQuoteVerified?:boolean;scaleBarcode?:string;scaleQuoteVerified?:boolean;serialNumbers?:string[];physicalPackIds?:string[]};

export type BillingWorkspaceProps={
  shopId:string;
  sourceLocationId?:string;
  customer:CustomerDraft;
  onChangeCustomer:(draft:CustomerDraft)=>void;
  walkInAllowed:boolean;
  walkIn:boolean;
  onChangeWalkIn:(checked:boolean)=>void;
  rows:BillingRow[];
  products:ShopProduct[];
  total:number|null;
  netTotal:number|null;
  discountMode:'NONE'|'FIXED'|'PERCENT';
  discountValue:string;
  discountMinor:number;
  discountError:string;
  couponCode:string;couponQuote:G11CheckoutQuote|null;couponSignature:string;
  couponLines:G11CheckoutLine[];couponCustomerId:string|null;
  loyaltyMode:'STANDARD'|'TIER'|'WHOLESALE'|'POINTS';
  loyaltyPoints:string;loyaltyReferralCode:string;
  onLoyaltyMode:(mode:'STANDARD'|'TIER'|'WHOLESALE'|'POINTS')=>void;
  onLoyaltyPoints:(points:string)=>void;onLoyaltyReferralCode:(code:string)=>void;
  onLoyaltyPointDiscount:(discountMinor:number|null)=>void;
  onCouponCode:(value:string)=>void;
  onCouponQuote:(value:G11CheckoutQuote|null)=>void;
  onDiscountMode:(mode:'NONE'|'FIXED'|'PERCENT')=>void;
  onDiscountValue:(value:string)=>void;
  method:string;
  taxEnabled?:boolean;
  scanValue:string;
  scanBusy:boolean;
  busy:boolean;
  locked:boolean;
  postedBillNumber?:string;
  heldCarts?:Array<{id:string;label:string;itemCount:number;createdAt:string}>;
  onHold?:()=>void;
  onResumeHeld?:(id:string)=>void;
  onDiscardHeld?:(id:string)=>void;
  subscriptionBlocked:boolean;
  onChangeRow:(id:string,key:'description'|'quantity'|'price',value:string)=>void;
  onApplyPharmacyBatchQuote?:(rowId:string,quote:BatchPriceSuggestion)=>void;
  onChooseProduct:(rowId:string,productId:string)=>void;
  /** A00 wires this after server-authorized quote/checkout ships. */
  onChooseSellingUnit?:(rowId:string,unitId:string)=>void;
  onChooseUnitTier?:(rowId:string,tier:'RETAIL'|'WHOLESALE')=>void;
  onSerialNumbersChange:(rowId:string,serialNumbers:string[],pack?:boolean)=>void;
  canSaveCatalog:boolean;
  onToggleCatalogSave:(rowId:string,checked:boolean)=>void;
  onAddRow:()=>void;
  onRemoveRow:(rowId:string)=>void;
  onQuickAdd:(productId:string)=>void;
  onQuickAddProduct:(product:ShopProduct)=>void;
  onChangeMethod:(method:string)=>void;
  onChangeScan:(value:string)=>void;
  onScan:()=>void;
  onScanCode:(code:string)=>void;
  onScanBatch:(items:NativeSelection[])=>void;
  onSubmit:()=>void;
  onAdvanced:()=>void;
  onReset:()=>void;
};

function amountForRow(row:BillingRow):number|null{
  if(!row.description.trim())return null;
  try{return calculateLines([{description:row.description.trim(),quantity:row.quantity,unitPriceMinor:takaToMinor(row.price)}]).totalMinor;}
  catch{return null;}
}

function BillingItem({row,index,count,locked,products,shopId,sourceLocationId,onChangeRow,onChooseProduct,onSerialNumbersChange,onChooseSellingUnit,onChooseUnitTier,onRemoveRow,canSaveCatalog,onToggleCatalogSave,onApplyPharmacyBatchQuote}:{
  row:BillingRow;index:number;count:number;locked:boolean;products:ShopProduct[];shopId:string;sourceLocationId?:string;
  onSerialNumbersChange:BillingWorkspaceProps['onSerialNumbersChange'];
  onChangeRow:BillingWorkspaceProps['onChangeRow'];
  onChooseProduct:BillingWorkspaceProps['onChooseProduct'];
  onChooseSellingUnit:BillingWorkspaceProps['onChooseSellingUnit'];
  onChooseUnitTier:BillingWorkspaceProps['onChooseUnitTier'];
  onApplyPharmacyBatchQuote:BillingWorkspaceProps['onApplyPharmacyBatchQuote'];
  onRemoveRow:BillingWorkspaceProps['onRemoveRow'];
  canSaveCatalog:boolean;
  onToggleCatalogSave:BillingWorkspaceProps['onToggleCatalogSave'];
}){
  const {t,language}=useLanguage();
  const usingBundle=Boolean(row.bundleRecipeId);
  const usingScale=Boolean(row.scaleBarcode);
  const lineTotal=(row.sellingUnitId&&row.sellingUnitQuoteVerified!==true)||
    (usingBundle&&row.bundleQuoteVerified!==true)||
    (usingScale&&row.scaleQuoteVerified!==true)?null:amountForRow(row);
  const product=products.find(p=>p.id===row.productId);
  const unit=product?.unitCode??'PCS';
  const profileProduct=product as (ShopProduct&SellingUnitProduct)|undefined;
  const units=profileProduct?activeSellingUnits(profileProduct):[];
  const selected=profileProduct?selectedSellingUnit(profileProduct,row.sellingUnitId):undefined;
  const usingUnit=Boolean(row.sellingUnitId);
  const changeByStep=(delta:number)=>{
    try{
      if(usingUnit){
        const next=stepSellingQuantity(row.quantity,delta as -1|1);
        if(next!==null)onChangeRow(row.id,'quantity',next);
        return;
      }
      const now=quantityToBaseUnits(row.quantity,unit),step=quantityToBaseUnits(defaultCartQuantity(unit),unit);
      if(now+delta*step>0)onChangeRow(row.id,'quantity',baseUnitsToQuantity(now+delta*step,unit));
    }catch{/* malformed quantity is corrected by user typing */}
  };
  const quickPresets=unit==='KG'?[['0.100','১০০ গ্রাম'],['0.200','২০০ গ্রাম'],['0.250','২৫০ গ্রাম'],['0.500','৫০০ গ্রাম'],['1','১ কেজি']]:unit==='L'?[['0.100','১০০ মিলি'],['0.250','২৫০ মিলি'],['0.500','৫০০ মিলি'],['1','১ লিটার']]:unit==='M'?[['0.100','১০ সেমি'],['0.500','৫০ সেমি'],['1','১ মিটার']]:[];
  return <div className="pos-line" data-testid="billing-item-row">
    <span className="pos-line-index">{String(index+1).padStart(2,'0')}</span>
    <div className="pos-line-name">
      <input aria-label={t('bill.name')} placeholder={t('bill.namePlaceholder')} value={row.description} disabled={locked||usingBundle||usingScale}
        onChange={e=>onChangeRow(row.id,'description',e.target.value)}/>
      {products.length>0&&!usingBundle&&!usingScale&&<select aria-label={t('bill.savedProduct')} value={row.productId||''} disabled={locked}
        onChange={e=>onChooseProduct(row.id,e.target.value)}>
        <option value="">{t('bill.chooseProduct')}</option>
        {products.map(p=><option key={p.id} value={p.id}>{p.name} — {formatBDT(p.unitPriceMinor)}{p.trackStock?' ('+t('bill.stock')+' '+formatStockQuantity(p.stockOnHand,p.unitCode??'PCS')+')':''}</option>)}
      </select>}
      {units.length>1&&onChooseSellingUnit&&<div className="pos-selling-unit-choice">
        <label>বিক্রয়ের ইউনিট
          <select aria-label="Selling unit" value={row.sellingUnitId??selected?.id??''} disabled={locked}
            onChange={e=>onChooseSellingUnit(row.id,e.target.value)}>
            {units.map(u=><option key={u.id} value={u.id}>{u.label} — {sellingUnitPriceHint(u)}</option>)}
          </select>
        </label>
        {selected&&<small className="pos-selling-unit-stock">
          {profileProduct?.trackStock?'Available '+(availableInSellingUnit(profileProduct.availablePieces??profileProduct.stockOnHand,selected)??'—')+' '+selected.label:'Stock untracked'}
          {' · '}1 {selected.label} = {selected.baseUnitsPerUnit} base
        </small>}
        {selected&&profileProduct?.wholesaleAuthorized===true&&selected.wholesalePriceMinor!=null&&onChooseUnitTier&&<label>Price tier
          <select aria-label="Selling unit price tier" value={row.priceTier??'RETAIL'} disabled={locked}
            onChange={e=>onChooseUnitTier(row.id,e.target.value as 'RETAIL'|'WHOLESALE')}>
            <option value="RETAIL">Retail</option>
            <option value="WHOLESALE">Wholesale (requires server authorization)</option>
          </select>
        </label>}
        {usingUnit&&row.sellingUnitQuoteVerified!==true&&<small role="status" className="pos-selling-unit-warning">Authoritative unit quote pending</small>}
      </div>}
      {usingBundle&&<small role="status">Mixed Bundle · মূল্য ও উপকরণ সার্ভারে যাচাইকৃত · পরিমাণ বদলাতে নতুন করে যোগ করুন</small>}
      {usingScale&&<small role="status">Scale weight · scanned quantity fixed · পুনরায় ওজন করতে হলে লাইন বাদ দিয়ে স্ক্যান করুন</small>}
      {canSaveCatalog&&!row.productId&&!usingBundle&&!usingScale&&<label className="pos-catalog-save-choice">
        <input type="checkbox" checked={row.saveToCatalog!==false} disabled={locked}
          onChange={e=>onToggleCatalogSave(row.id,e.target.checked)}/>
        {language==='bn'?'বিলের সঙ্গে পণ্য সেভ করুন (পরের বিলেও পাবেন)':'Save this item for future bills'}
      </label>}
    </div>
    <div className="pos-quantity-field"><div className="pos-quantity">
      <button type="button" aria-label={t('bill.item')+' '+(index+1)+' '+t('bill.decrease')} disabled={locked||usingBundle||usingScale||!Number.isFinite(Number(row.quantity))||Number(row.quantity)<=(usingUnit?1:Number(defaultCartQuantity(unit)))}
        onClick={()=>changeByStep(-1)}>−</button>
      <input aria-label={t('bill.quantity')} inputMode="decimal" value={row.quantity} disabled={locked||usingBundle||usingScale} onChange={e=>onChangeRow(row.id,'quantity',e.target.value)} title={t('bill.quantity')+' ('+(usingUnit?selected?.label??'unit':UNIT_LABEL[unit])+')'}/>
      <button type="button" aria-label={t('bill.item')+' '+(index+1)+' '+t('bill.increase')} disabled={locked||usingBundle||usingScale||!Number.isFinite(Number(row.quantity))}
        onClick={()=>changeByStep(1)}>+</button>
    </div>
    {product&&<small className="pos-quantity-unit">{usingUnit?selected?.label??'unit':UNIT_LABEL[unit]}</small>}
    {!usingUnit&&!usingScale&&!usingBundle&&quickPresets.length>0&&<select className="pos-quick-unit" aria-label={t('bill.quickQuantity')} value="" disabled={locked} onChange={e=>onChangeRow(row.id,'quantity',e.target.value)}><option value="">{t('bill.quickSize')}</option>{quickPresets.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>}
    </div>
    <div className="pos-price"><span className="pos-mobile-field-label">{t('bill.unitPrice')} / {usingUnit?selected?.label??'unit':UNIT_LABEL[unit]}</span>
      <input aria-label={t('bill.price')} inputMode="decimal" placeholder="0.00" value={usingUnit&&row.sellingUnitQuoteVerified!==true?'':row.price} disabled={locked||usingBundle||usingScale||usingUnit&&row.sellingUnitQuoteVerified!==true} readOnly={usingUnit||usingBundle||usingScale}
        onChange={e=>onChangeRow(row.id,'price',e.target.value)}/>
    </div>
    <strong className="pos-line-total">{lineTotal===null?'—':formatBDT(lineTotal)}</strong>
    <button type="button" className="pos-remove" disabled={locked||count===1} aria-label={t('bill.item')+' '+(index+1)+' '+t('bill.removeVerb')}
      title={t('bill.removeItem')} onClick={()=>onRemoveRow(row.id)}><Trash2 size={16}/></button>
    {row.productId&&sourceLocationId&&unit==='PCS'&&!usingBundle&&!usingScale&&<PharmacyBatchPricePreview
      shopId={shopId} productId={row.productId} locationId={sourceLocationId}
      quantity={row.quantity} sellingUnitId={row.sellingUnitId} price={row.price}
      disabled={locked} language={language}
      onApply={!usingUnit&&!row.serialNumbers?.length&&!row.physicalPackIds?.length&&onApplyPharmacyBatchQuote
        ?quote=>onApplyPharmacyBatchQuote(row.id,quote):undefined}/>}
    {serialUiEnabled&&row.productId&&<SerialSelection shopId={shopId} productId={row.productId} sourceLocationId={sourceLocationId}
      quantity={row.quantity} sellingFactor={row.sellingUnitId?(selected?.baseUnitsPerUnit??'0'):'1'}
      packSellingUnitId={sourceLocationId&&selected&&['BOX','CARTON'].includes(selected.code)?selected.id:undefined}
      value={sourceLocationId&&selected&&['BOX','CARTON'].includes(selected.code)?row.physicalPackIds??[]:row.serialNumbers??[]}
      onChange={serials=>onSerialNumbersChange(row.id,serials,Boolean(sourceLocationId&&selected&&['BOX','CARTON'].includes(selected.code)))} disabled={locked}/>}
  </div>;
}

export function BillingWorkspace({
  shopId,sourceLocationId,customer,onChangeCustomer,walkInAllowed,walkIn,onChangeWalkIn,rows,products,total,netTotal,discountMode,discountValue,discountMinor,discountError,couponCode,couponQuote,couponSignature,couponLines,couponCustomerId,onCouponCode,onCouponQuote,loyaltyMode,loyaltyPoints,loyaltyReferralCode,onLoyaltyMode,onLoyaltyPoints,onLoyaltyReferralCode,onLoyaltyPointDiscount,onDiscountMode,onDiscountValue,method,taxEnabled=false,scanValue,scanBusy,busy,locked:requestLocked,postedBillNumber,heldCarts=[],onHold,onResumeHeld,onDiscardHeld,subscriptionBlocked,onChangeRow,onChooseProduct,
  canSaveCatalog,onToggleCatalogSave,onAddRow,onRemoveRow,onQuickAdd,onQuickAddProduct,onChangeMethod,onChangeScan,onScan,onScanCode,onScanBatch,onSubmit,onAdvanced,onReset,onChooseSellingUnit,onChooseUnitTier,onSerialNumbersChange,onApplyPharmacyBatchQuote
}:BillingWorkspaceProps){
  const {t,language,number}=useLanguage();
  const locked=requestLocked||subscriptionBlocked||!!postedBillNumber;
  const [query,setQuery]=useState('');
  const [lookup,setLookup]=useState<{key:string;products:ShopProduct[];failed:boolean}|null>(null);
  const [mobileLookupMode,setMobileLookupMode]=useState<'search'|'scan'>('search');
  const [nativeScanOpenSignal,setNativeScanOpenSignal]=useState(0);
  const nativeCamera=androidCameraScannerAvailable();
  const scanFieldRef=useRef<HTMLInputElement>(null);
  const searchInputRef=useRef<HTMLInputElement>(null);
  const scanCodeCallback=useRef(onScanCode);
  scanCodeCallback.current=onScanCode;
  useEffect(()=>{
    if(locked)return;
    const detector=new KeyboardBarcodeCollector(import.meta.env.VITE_ENABLE_MUS01_SELLING_UNITS==='true');
    const onScannerKey=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.isComposing||event.repeat||event.ctrlKey||event.altKey||event.metaKey||document.visibilityState==='hidden'){
        detector.reset();return;
      }
      const modalOpen=[...document.querySelectorAll<HTMLElement>('[role="dialog"],[aria-modal="true"],.modal-wrap')]
        .some(node=>node.getClientRects().length>0);
      if(modalOpen){detector.reset();return;}
      if(event.key==='F8'){
        event.preventDefault();
        detector.reset();
        if(window.matchMedia('(max-width:680px)').matches)setMobileLookupMode('scan');
        if(nativeCamera)setNativeScanOpenSignal(signal=>signal+1);
        else window.requestAnimationFrame(()=>scanFieldRef.current?.focus({preventScroll:true}));
        return;
      }
      // Keyboard-wedge data must not leak into customer names, amounts or search fields.
      // The dedicated barcode field already owns its Enter handler.
      if(event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')){
        detector.reset();return;
      }
      const code=detector.feed(event.key,event.timeStamp);
      if(code){
        event.preventDefault();
        scanCodeCallback.current(code);
        if(!nativeCamera)scanFieldRef.current?.focus({preventScroll:true});
      }
    };
    document.addEventListener('keydown',onScannerKey,true);
    return ()=>document.removeEventListener('keydown',onScannerKey,true);
  },[locked]);
  useEffect(()=>{
    if(!locked&&window.matchMedia('(min-width:681px)').matches&&document.activeElement===document.body)
      scanFieldRef.current?.focus({preventScroll:true});
  },[shopId,locked]);
  const searchText=query.trim();
  const searchKey=shopId+'|'+searchText.toLocaleLowerCase();
  const serverSearch=searchText.length>=2;
  useEffect(()=>{if(!nativeCamera&&mobileLookupMode==='scan'&&window.matchMedia('(max-width:680px)').matches)scanFieldRef.current?.focus();},[mobileLookupMode,nativeCamera]);
  useEffect(()=>{
    if(!serverSearch||locked){setLookup(null);return;}
    const controller=new AbortController();
    const timer=window.setTimeout(()=>{
      void fetch('/api/shops/'+encodeURIComponent(shopId)+'/products?search='+encodeURIComponent(searchText)+'&limit=8&status=active',{
        credentials:'same-origin',signal:controller.signal,cache:'no-store',
        headers:{'x-ozzyl-client':'1'}
      }).then(async response=>{
        if(!response.ok)throw Error(t('bill.missingSearch'));
        return await response.json() as {products:ShopProduct[]};
      }).then(data=>{
        if(!controller.signal.aborted)setLookup({key:searchKey,products:data.products,failed:false});
      }).catch(()=>{
        if(!controller.signal.aborted)setLookup({key:searchKey,products:[],failed:true});
      });
    },250);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[shopId,searchText,searchKey,serverSearch,locked]);
  const currentLookup=serverSearch&&lookup?.key===searchKey?lookup:null;
  const searchPending=serverSearch&&!locked&&!currentLookup;
  const searchFailed=Boolean(currentLookup?.failed);
  const searchableProducts=serverSearch?(currentLookup?.failed?products:currentLookup?.products??[]):products;
  const {highlightedProductId}=usePosKeyboardShortcuts({
    searchInputRef,query,onQueryChange:setQuery,products:searchableProducts,
    onChooseProduct:id=>{const product=searchableProducts.find(p=>p.id===id);if(product)onQuickAddProduct(product);},
    enabled:!locked,scannerActive:scanBusy,onRequestSearch:()=>setMobileLookupMode('search')
  });
  const matching=useMemo(()=>{
    const q=query.trim().toLocaleLowerCase();
    if(!q)return searchableProducts.slice(0,8);
    return searchableProducts.filter(p=>p.name.toLocaleLowerCase().includes(q)||p.sku.toLocaleLowerCase().includes(q)||p.barcodeCode.toLocaleLowerCase().includes(q)).slice(0,8);
  },[searchableProducts,query]);
  const visibleItemCount=rows.filter(r=>r.description.trim()).length;
  const unquotedUnitRows=rows.some(r=>r.sellingUnitId&&r.sellingUnitQuoteVerified!==true);
  // Only one order-level discount can be active. Typing in the other box
  // atomically replaces the old mode/value; clearing the active box means no discount.
  function changeDirectDiscount(mode:'FIXED'|'PERCENT',value:string){
    if(value===''){
      if(discountMode===mode){onDiscountMode('NONE');onDiscountValue('');}
      return;
    }
    onDiscountMode(mode);
    onDiscountValue(value);
  }
  const dateLabel=new Date().toLocaleDateString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'long',year:'numeric'});
  return <div className="pos-workspace">
    <header className="pos-hero">
      <div className="pos-hero-title">
        <h1>{t('bill.createTitle')}</h1>
        {walkInAllowed&&<label className="pos-walkin-setting pos-walkin-title-toggle">
          <input type="checkbox" aria-label={t('bill.walkin')} checked={walkIn}
            disabled={locked} onChange={e=>onChangeWalkIn(e.target.checked)}/>
          <span>{t('bill.walkin')}</span>
        </label>}
      </div>
      <div className="pos-hero-meta">
        <span className="pos-live-date"><CalendarDays size={16}/>{dateLabel}</span>
        <span className="pos-draft-state"><span/> {t('bill.draft')}</span>
      </div>
    </header>

    <div className="pos-layout">
      <div className="pos-left-col">
        <div className="pos-entry-row">
        <div className="panel pos-customer-panel">
          {walkIn&&walkInAllowed?<div role="status" className="pos-walkin-notice">
            <strong>Walk-in Customer</strong>
            <p>শুধু সম্পূর্ণ পরিশোধ ও তাৎক্ষণিক ডেলিভারির বিল। কোনো ভুয়া নাম বা নম্বর সেভ হবে না।
              বাকিতে বিক্রি বা পরে ডেলিভারি দিতে হলে গ্রাহকের তথ্য দিন।</p>
          </div>:<CustomerPicker shopId={shopId} value={customer} onChange={onChangeCustomer} disabled={locked}/>}
        </div>

        <section className="panel pos-catalog-panel" aria-label={t('bill.searchAndBarcode')}>
          <div className="pos-section-heading">
            <div className="pos-icon-tile"><ShoppingBag size={20}/></div>
            <div><h2>{t('bill.addProduct')}</h2><p>{t(locked?'bill.searchOrScan':'bill.scannerReady')}</p></div>
          </div>
          <div className="pos-mobile-search-tabs" role="group" aria-label={t('bill.lookupMethod')}>
            <button type="button" className={mobileLookupMode==='search'?'selected':''} aria-pressed={mobileLookupMode==='search'} onClick={()=>setMobileLookupMode('search')}><Search size={17}/>{t('bill.searchProducts')}</button>
            <button type="button" className={mobileLookupMode==='scan'?'selected':''} aria-pressed={mobileLookupMode==='scan'} onClick={()=>{setMobileLookupMode('scan');if(nativeCamera)setNativeScanOpenSignal(signal=>signal+1);}}><Barcode size={17}/>{t('bill.scanBarcode')}</button>
          </div>
          <div className={'pos-search-grid mode-'+mobileLookupMode}>
            <label className="pos-search-box"><Search size={18} aria-hidden="true"/>
              <input ref={searchInputRef} aria-label={t('bill.searchProducts')} placeholder={t('bill.searchPlaceholder')} value={query} onChange={e=>setQuery(e.target.value)} disabled={locked}/>
              <span>SEARCH</span>
            </label>
            <div className="pos-barcode-box">
              <Barcode size={19} aria-hidden="true"/>
              {!nativeCamera&&<>
                <input id="scan-product-code" ref={scanFieldRef} aria-label={t('bill.scanBarcode')} placeholder={t('bill.scanPlaceholder')} value={scanValue}
                  disabled={locked} onChange={e=>onChangeScan(e.target.value)}
                  onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();onScan();}}}/>
                <button type="button" disabled={scanBusy||locked||!scanValue.trim()} onClick={onScan}>{t('bill.add')} <ArrowRight size={14}/></button>
              </>}
              {nativeCamera&&<NativeCameraScanner shopId={shopId} disabled={scanBusy||locked}
                openSignal={nativeScanOpenSignal} onBatchScanned={onScanBatch}/>}
            </div>
          </div>
          <DocumentScanAssist compact shopId={shopId} disabled={locked}
            fields={[
              {key:'productName',label:'ফাঁকা আইটেম লাইনে পণ্যের নাম'},
              {key:'quantity',label:'পরিমাণ'},
              {key:'price',label:'প্রতি ইউনিট মূল্য (BDT)'}
            ]}
            onApply={draft=>{
              const target=rows.find(row=>!row.description.trim()&&!row.productId);
              if(!target)return;
              if(draft.productName)onChangeRow(target.id,'description',draft.productName);
              if(draft.quantity)onChangeRow(target.id,'quantity',draft.quantity);
              if(draft.price)onChangeRow(target.id,'price',draft.price);
            }}/>
          <details className="pos-disclosure pos-shortcut-disclosure"><summary>{t('bill.shortcuts')}</summary><PosShortcutHints disabled={locked}/></details>
        </section>
        </div>
        <section className="panel pos-quick-panel" aria-label={t('bill.quickAdd')}>
          {query&&(!searchPending?<PosSearchFeedback query={query} count={matching.length}/>:<p role="status" className="ozzyl-pos-search-feedback">{t('bill.searching')}</p>)}
          {searchFailed&&<p role="status" className="ozzyl-pos-search-feedback">{t('bill.searchFailed')}</p>}
          {products.length>0
            ? <div className="pos-products-section" role="region" aria-label={t('bill.quickList')} tabIndex={0}>
                <div className="pos-products-heading"><span><Package size={15}/> {t(query.trim()?'bill.searchResults':'bill.quickAdd')}</span><small>{number(matching.length)} {t('bill.products')}</small></div>
                {searchPending
                  ? <p role="status" className="pos-no-match">{t('bill.fullSearch')}</p>
                  : matching.length>0
                  ? <div className="pos-product-grid">{matching.map(p=><button type="button" key={p.id} className={'pos-product-card'+(p.id===highlightedProductId?' ozzyl-pos-search-highlight':'')}
                    disabled={locked||Boolean(p.trackStock&&(p.availablePieces??p.stockOnHand)<=0)} onClick={()=>serverSearch?onQuickAddProduct(p):onQuickAdd(p.id)}>
                    <span className="pos-product-avatar"><ProductImageThumbnail shopId={shopId} productId={p.id}/></span>
                    <span className="pos-product-detail"><strong title={p.name}>{p.name}</strong><small>{p.sku||t('bill.saved')}{p.trackStock?' · '+t('bill.stock')+' '+formatStockQuantity(p.stockOnHand,p.unitCode??'PCS'):''}</small></span>
                    <span className="pos-product-price"><b>{formatBDT(p.unitPriceMinor)} / {UNIT_LABEL[p.unitCode??'PCS']}</b><Plus size={15}/></span>
                  </button>)}</div>
                  : <div className="pos-no-match">{t('bill.noMatch')}</div>}
              </div>
            : <div className="pos-empty-catalog"><Keyboard size={17}/> {t('bill.noCatalog')}</div>}
          <details className="pos-disclosure pos-scan-disclosure"><summary>{t('bill.scanInfo')}</summary><div className="pos-scan-hint"><Check size={14}/> {t('bill.scanNote')}</div></details>
        </section>

        <section className="panel pos-bill-items" aria-label={t('bill.items')}>
          <div className="pos-items-top">
            <div className="pos-section-heading">
              <div className="pos-icon-tile pos-invoice-tile"><Receipt size={20}/></div>
              <div><h2>{t('bill.items')}</h2><p>{t('bill.verifyItems')}</p></div>
            </div>
            <span className="pos-count-badge">{number(visibleItemCount)} {t('bill.itemCount')}</span>
          </div>
          <div className="pos-lines-scroll" role="region" aria-label={t('bill.items')} tabIndex={0}>
            <div className="pos-line-head"><span>#</span><span>{t('bill.productService')}</span><span>{t('bill.quantity')}</span><span>{t('bill.price')} (৳)</span><span>{t('bill.total')}</span><span/></div>
            {rows.map((row,i)=><BillingItem key={row.id} row={row} index={i} count={rows.length}
              locked={locked} products={products} shopId={shopId} sourceLocationId={sourceLocationId} onSerialNumbersChange={onSerialNumbersChange} onChangeRow={onChangeRow} onChooseProduct={onChooseProduct} onChooseSellingUnit={onChooseSellingUnit} onChooseUnitTier={onChooseUnitTier} onApplyPharmacyBatchQuote={onApplyPharmacyBatchQuote} onRemoveRow={onRemoveRow}
              canSaveCatalog={canSaveCatalog} onToggleCatalogSave={onToggleCatalogSave}/>)}
          </div>
          <div className="pos-items-footer">
            <button type="button" className="addline pos-add-item" disabled={locked} onClick={onAddRow}>
              <Plus size={17}/>{t('bill.addAnother')}
            </button>
            <details className="pos-disclosure pos-pricing-disclosure"><summary>{t('bill.verifyCalc')}</summary><small><ShieldCheck size={14}/> {t('bill.verifyCalcNote')}</small></details>
          </div>
        </section>
      </div>

      <aside className="panel pos-checkout" aria-label={t('bill.summary')}>
        <div className="pos-checkout-heading"><div className="pos-checkout-heading-icon"><Receipt size={19}/></div>
          <div><span>CHECKOUT</span><h2>{t('bill.summary')}</h2></div>
          <span className="pos-checkout-dot"/></div>
        <div className="pos-checkout-content">
          <div className="pos-order-row"><span>{t('bill.totalPrice')}</span><strong>{total===null?'—':formatBDT(total)}</strong></div>
          <div className="pos-discount">
            <div className="pos-discount-heading"><strong>{t('bill.discount')}</strong><small>{t('bill.discountHelp')}</small></div>
            <div className="pos-discount-direct">
              <label className={discountMode==='PERCENT'?'is-active':''}>{t('bill.percent')}
                <input aria-label={t('bill.discountPercent')} inputMode="decimal" placeholder="০"
                  disabled={locked||!!couponCode||loyaltyMode!=='STANDARD'} value={discountMode==='PERCENT'?discountValue:''}
                  onChange={e=>changeDirectDiscount('PERCENT',e.target.value)}/>
              </label>
              <label className={discountMode==='FIXED'?'is-active':''}>{t('bill.fixed')}
                <input aria-label={t('bill.discountAmount')} inputMode="decimal" placeholder="০.০০"
                  disabled={locked||!!couponCode||loyaltyMode!=='STANDARD'} value={discountMode==='FIXED'?discountValue:''}
                  onChange={e=>changeDirectDiscount('FIXED',e.target.value)}/>
              </label>
            </div>
            {discountError&&<small className="pos-discount-error" role="alert">{discountError}</small>}
            <G11CouponCheckoutField shopId={shopId} customerId={couponCustomerId}
              lines={couponLines} signature={couponSignature} subtotalMinor={total}
              manualDiscountActive={discountMode!=='NONE'||loyaltyMode!=='STANDARD'} taxEnabled={taxEnabled}
              locked={locked} code={couponCode} onCode={onCouponCode}
              quote={couponQuote} onQuote={onCouponQuote}/>
            <G11LoyaltyCheckoutField shopId={shopId} customerId={couponCustomerId}
              productIds={rows.filter(r=>r.productId).map(r=>r.productId!)}
              subtotalMinor={total} mode={loyaltyMode} points={loyaltyPoints}
              referralCode={loyaltyReferralCode} locked={locked}
              manualDiscountActive={discountMode!=='NONE'} couponActive={!!couponCode}
              taxEnabled={taxEnabled} onMode={onLoyaltyMode}
              onPoints={onLoyaltyPoints} onReferralCode={onLoyaltyReferralCode}
              onPointsQuote={onLoyaltyPointDiscount}
              onApplyPrices={prices=>{
                for(const row of rows){
                  const match=prices.find(p=>p.productId===row.productId);
                  if(match)onChangeRow(row.id,'price',(Number(match.appliedUnitPriceMinor)/100).toFixed(2));
                }
              }}/>
            {discountMode!=='NONE'&&<div className="pos-order-row pos-discount-saved"><span>{t('bill.discountGiven')}</span><strong>{netTotal===null?'—':'−'+formatBDT(discountMinor)}</strong></div>}
          </div>
          {taxEnabled&&<p role="status" className="manual-note">{t('bill.taxEnabled')}</p>}
           <div className="pos-total-block"><div><span>{t(taxEnabled?'bill.taxExcl':'bill.grandTotal')}</span><small>{t(taxEnabled?'bill.beforeTax':'bill.payable')}</small></div>
            <strong className="grand-total">{netTotal===null?'—':formatBDT(netTotal)}</strong></div>
          <div className="pos-method">
            <label className="payment-label" htmlFor="pos-payment-method"><Wallet size={17}/>{t('bill.method')}</label>
            <div className="pos-select-wrap"><select id="pos-payment-method" aria-label={t('bill.method')} value={method} disabled={locked}
              onChange={e=>onChangeMethod(e.target.value)}>
              <option value="CASH">{t('bill.cash')}</option>
              <option value="MANUAL_MOBILE">{t('bill.mobile')}</option>
              <option value="MANUAL_BANK">{t('bill.bank')}</option>
            </select><ChevronDown size={16} aria-hidden="true"/></div>
            {method!=='CASH'&&<p className="manual-note">{t('bill.manualNote')}</p>}
          </div>
          {unquotedUnitRows&&<p className="pos-selling-unit-warning" role="alert">Server unit quote is required before checkout.</p>}
          <button className="primary submit pos-checkout-button" disabled={busy||!!postedBillNumber||subscriptionBlocked||unquotedUnitRows||netTotal===null||total===null||total<=0} onClick={onSubmit}>
            <Receipt size={19}/>{t(busy?'bill.saving':postedBillNumber?'bill.savedBill':subscriptionBlocked?'bill.subscriptionOff':requestLocked?'bill.retryPrevious':'bill.confirm')}<ArrowRight size={18}/>
          </button>
          <button type="button" className="secondary tracked-option-button" disabled={busy||!!postedBillNumber||subscriptionBlocked||requestLocked||unquotedUnitRows||netTotal===null||total===null||total<=0} onClick={onAdvanced}><CalendarDays size={16}/>{t('bill.advanced')}</button>
          <button className="clearbtn pos-reset" disabled={busy||(requestLocked&&!postedBillNumber)} onClick={onReset}><RefreshCw size={15}/>{t('bill.reset')}</button>
          {onHold&&<button type="button" className="secondary pos-hold-button" onClick={onHold} disabled={locked||busy}>{t('bill.hold')}</button>}
          {heldCarts.length>0&&<section className="pos-held-panel" aria-label={t('bill.held')}>
            <strong>{t('bill.held')} ({number(heldCarts.length)}/{number(5)})</strong>
            {heldCarts.map(draft=><div className="pos-held-item" key={draft.id}>
              <span><b>{draft.label}</b><small>{number(draft.itemCount)} {t('bill.itemCount')} · {new Date(draft.createdAt).toLocaleTimeString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka',hour:'numeric',minute:'2-digit'})}</small></span>
              <button type="button" className="secondary" disabled={locked||busy||!onResumeHeld} onClick={()=>onResumeHeld?.(draft.id)}>{t('bill.resume')}</button>
              <button type="button" className="secondary" disabled={locked||busy||!onDiscardHeld} onClick={()=>onDiscardHeld?.(draft.id)}>{t('bill.delete')}</button>
            </div>)}
            <small>{t('bill.holdNote')}</small>
          </section>}
          {requestLocked&&!postedBillNumber&&<p role="status" className="manual-note">{t('bill.pendingNote')}</p>}
          <details className="pos-disclosure pos-protection-disclosure"><summary>{t('bill.secure')}</summary><div className="protection pos-protection"><ShieldCheck size={17}/>{t('bill.idempotency')}</div></details>
        </div>
      </aside>
    </div>
    <div className="pos-mobile-checkout" aria-label={t('bill.mobileCheckout')}>
      <div className="pos-mobile-checkout-top">
        <div className="pos-mobile-payment"><Wallet size={17}/><span><small>{t('bill.method')}</small><strong>{t(method==='CASH'?'bill.cash':method==='MANUAL_MOBILE'?'orders.mobileBank':'orders.bank')}</strong></span></div>
        <div className="pos-mobile-grand"><small>{t(taxEnabled?'bill.exclTax':'bill.grandShort')}</small><strong aria-live="polite">{netTotal===null?'—':formatBDT(netTotal)}</strong></div>
      </div>
      <button type="button" className="pos-mobile-confirm" disabled={busy||!!postedBillNumber||subscriptionBlocked||unquotedUnitRows||netTotal===null||total===null||total<=0} onClick={onSubmit}>
        <Receipt size={19}/>{t(busy?'bill.saving':postedBillNumber?'bill.savedBill':subscriptionBlocked?'bill.subscriptionOff':requestLocked?'bill.retryPrevious':'bill.confirm')}<ArrowRight size={19}/>
      </button>
      <button type="button" className="tracked-mobile-option" disabled={busy||!!postedBillNumber||subscriptionBlocked||requestLocked||unquotedUnitRows||netTotal===null||total===null||total<=0} onClick={onAdvanced}>{t('bill.advancedShort')}</button>
    </div>
  </div>;
}
