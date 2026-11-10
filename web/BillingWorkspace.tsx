import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ArrowRight,Barcode,CalendarDays,Check,ChevronDown,Keyboard,Package,Plus,Receipt,RefreshCw,Search,ShieldCheck,ShoppingBag,Trash2,Wallet} from 'lucide-react';
import {calculateLines,formatBDT,takaToMinor} from '../src/money.js';
import {formatStockQuantity,UNIT_LABEL,defaultCartQuantity,baseUnitsToQuantity,quantityToBaseUnits} from '../shared/quantity-units.js';
import type {ShopProduct} from './StoreTools.js';
import {usePosKeyboardShortcuts,PosShortcutHints,PosSearchFeedback} from './retail/PosEnhancements.js';
import {ProductImageThumbnail} from './retail/ProductImageThumbnail.js';
import './billing-workspace.css';
import './billing-mobile.css';
import './walkin-checkout.css';
import './pos-held-drafts.css';
import {CustomerPicker} from './CustomerPicker.js';
import type {CustomerDraft} from './customer-api.js';

export type BillingRow={id:string;description:string;quantity:string;price:string;productId?:string};

export type BillingWorkspaceProps={
  shopId:string;
  customer:CustomerDraft;
  onChangeCustomer:(draft:CustomerDraft)=>void;
  owner:boolean;
  walkInAllowed:boolean;
  walkIn:boolean;
  onChangeWalkIn:(checked:boolean)=>void;
  onChangeWalkInAllowed:(enabled:boolean)=>void;
  rows:BillingRow[];
  products:ShopProduct[];
  total:number|null;
  netTotal:number|null;
  discountMode:'NONE'|'FIXED'|'PERCENT';
  discountValue:string;
  discountMinor:number;
  discountError:string;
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
  onChooseProduct:(rowId:string,productId:string)=>void;
  onAddRow:()=>void;
  onRemoveRow:(rowId:string)=>void;
  onQuickAdd:(productId:string)=>void;
  onQuickAddProduct:(product:ShopProduct)=>void;
  onChangeMethod:(method:string)=>void;
  onChangeScan:(value:string)=>void;
  onScan:()=>void;
  onScanCode:(code:string)=>void;
  onSubmit:()=>void;
  onAdvanced:()=>void;
  onReset:()=>void;
};

function amountForRow(row:BillingRow):number|null{
  if(!row.description.trim())return null;
  try{return calculateLines([{description:row.description.trim(),quantity:row.quantity,unitPriceMinor:takaToMinor(row.price)}]).totalMinor;}
  catch{return null;}
}

function BillingItem({row,index,count,locked,products,onChangeRow,onChooseProduct,onRemoveRow}:{
  row:BillingRow;index:number;count:number;locked:boolean;products:ShopProduct[];
  onChangeRow:BillingWorkspaceProps['onChangeRow'];
  onChooseProduct:BillingWorkspaceProps['onChooseProduct'];
  onRemoveRow:BillingWorkspaceProps['onRemoveRow'];
}){
  const lineTotal=amountForRow(row);
  const product=products.find(p=>p.id===row.productId);
  const unit=product?.unitCode??'PCS';
  const changeByStep=(delta:number)=>{
    try{
      const now=quantityToBaseUnits(row.quantity,unit),step=quantityToBaseUnits(defaultCartQuantity(unit),unit);
      if(now+delta*step>0)onChangeRow(row.id,'quantity',baseUnitsToQuantity(now+delta*step,unit));
    }catch{/* malformed quantity is corrected by user typing */}
  };
  const quickPresets=unit==='KG'?[['0.100','১০০ গ্রাম'],['0.200','২০০ গ্রাম'],['0.250','২৫০ গ্রাম'],['0.500','৫০০ গ্রাম'],['1','১ কেজি']]:unit==='L'?[['0.100','১০০ মিলি'],['0.250','২৫০ মিলি'],['0.500','৫০০ মিলি'],['1','১ লিটার']]:unit==='M'?[['0.100','১০ সেমি'],['0.500','৫০ সেমি'],['1','১ মিটার']]:[];
  return <div className="pos-line" data-testid="billing-item-row">
    <span className="pos-line-index">{String(index+1).padStart(2,'0')}</span>
    <div className="pos-line-name">
      <input aria-label="পণ্যের নাম" placeholder="পণ্য বা সেবার নাম লিখুন" value={row.description} disabled={locked}
        onChange={e=>onChangeRow(row.id,'description',e.target.value)}/>
      {products.length>0&&<select aria-label="সেভ করা পণ্য" value={row.productId||''} disabled={locked}
        onChange={e=>onChooseProduct(row.id,e.target.value)}>
        <option value="">সেভ করা পণ্য বাছুন…</option>
        {products.map(p=><option key={p.id} value={p.id}>{p.name} — {formatBDT(p.unitPriceMinor)}{p.trackStock?' (স্টক '+formatStockQuantity(p.stockOnHand,p.unitCode??'PCS')+')':''}</option>)}
      </select>}
    </div>
    <div className="pos-quantity-field"><div className="pos-quantity">
      <button type="button" aria-label={'আইটেম '+(index+1)+' কমান'} disabled={locked||!Number.isFinite(Number(row.quantity))||Number(row.quantity)<=Number(defaultCartQuantity(unit))}
        onClick={()=>changeByStep(-1)}>−</button>
      <input aria-label="পরিমাণ" inputMode="decimal" value={row.quantity} disabled={locked} onChange={e=>onChangeRow(row.id,'quantity',e.target.value)} title={'পরিমাণ ('+UNIT_LABEL[unit]+')'}/>
      <button type="button" aria-label={'আইটেম '+(index+1)+' বাড়ান'} disabled={locked||!Number.isFinite(Number(row.quantity))}
        onClick={()=>changeByStep(1)}>+</button>
    </div>
    {product&&<small className="pos-quantity-unit">{UNIT_LABEL[unit]}</small>}
    {quickPresets.length>0&&<select className="pos-quick-unit" aria-label="দ্রুত পরিমাণ" value="" disabled={locked} onChange={e=>onChangeRow(row.id,'quantity',e.target.value)}><option value="">দ্রুত মাপ…</option>{quickPresets.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>}
    </div>
    <div className="pos-price"><span className="pos-mobile-field-label">একক দর / {UNIT_LABEL[unit]}</span>
      <input aria-label="দাম" inputMode="decimal" placeholder="0.00" value={row.price} disabled={locked}
        onChange={e=>onChangeRow(row.id,'price',e.target.value)}/>
    </div>
    <strong className="pos-line-total">{lineTotal===null?'—':formatBDT(lineTotal)}</strong>
    <button type="button" className="pos-remove" disabled={locked||count===1} aria-label={'আইটেম '+(index+1)+' সরান'}
      title="আইটেম সরান" onClick={()=>onRemoveRow(row.id)}><Trash2 size={16}/></button>
  </div>;
}

export function BillingWorkspace({
  shopId,customer,onChangeCustomer,owner,walkInAllowed,walkIn,onChangeWalkIn,onChangeWalkInAllowed,rows,products,total,netTotal,discountMode,discountValue,discountMinor,discountError,onDiscountMode,onDiscountValue,method,taxEnabled=false,scanValue,scanBusy,busy,locked:requestLocked,postedBillNumber,heldCarts=[],onHold,onResumeHeld,onDiscardHeld,subscriptionBlocked,onChangeRow,onChooseProduct,
  onAddRow,onRemoveRow,onQuickAdd,onQuickAddProduct,onChangeMethod,onChangeScan,onScan,onScanCode,onSubmit,onAdvanced,onReset
}:BillingWorkspaceProps){
  const locked=requestLocked||subscriptionBlocked||!!postedBillNumber;
  const [query,setQuery]=useState('');
  const [lookup,setLookup]=useState<{key:string;products:ShopProduct[];failed:boolean}|null>(null);
  const [mobileLookupMode,setMobileLookupMode]=useState<'search'|'scan'>('search');
  const scanFieldRef=useRef<HTMLInputElement>(null);
  const searchInputRef=useRef<HTMLInputElement>(null);
  const scanFocusAfterSubmit=useRef(false);
  const scannerBurst=useRef({text:'',first:0,last:0});
  // HID keyboard-wedge scanners emit rapid characters followed by Enter.
  // Only observe while a non-editable part of Billing has focus: scanner
  // keystrokes must never overwrite customer details or other form controls.
  useEffect(()=>{
    if(locked){scannerBurst.current={text:'',first:0,last:0};return;}
    const capture=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.repeat||event.isComposing||event.ctrlKey||event.altKey||event.metaKey)return;
      if(event.target instanceof Element&&event.target.closest('input,textarea,select,[contenteditable],[role="textbox"]'))return;
      if([...document.querySelectorAll<HTMLElement>('[role="dialog"],[aria-modal="true"],.modal-wrap,[data-pos-shortcut-block]')]
        .some(element=>element.getClientRects().length>0&&getComputedStyle(element).visibility!=='hidden'))return;
      const now=performance.now();
      const burst=scannerBurst.current;
      if(event.key==='Enter'){
        const code=burst.text;
        const duration=now-burst.first;
        const recent=now-burst.last<=140;
        scannerBurst.current={text:'',first:0,last:0};
        if(/^O[0-9]{6,12}$/.test(code)&&duration<=1800&&recent){
          event.preventDefault();
          onScanCode(code);
        }
        return;
      }
      if(event.key.length!==1||!/[A-Za-z0-9]/.test(event.key)){
        scannerBurst.current={text:'',first:0,last:0};return;
      }
      if(!burst.text||now-burst.last>140){
        scannerBurst.current=event.key.toUpperCase()==='O'
          ?{text:'O',first:now,last:now}:{text:'',first:0,last:0};
        return;
      }
      if(burst.text.length>=13){scannerBurst.current={text:'',first:0,last:0};return;}
      burst.text+=event.key.toUpperCase();
      burst.last=now;
    };
    document.addEventListener('keydown',capture,true);
    return ()=>document.removeEventListener('keydown',capture,true);
  },[locked,onScanCode]);
  // The scanner input can lose focus during asynchronous product lookup.
  // Restore it only when the cashier originally submitted from that field.
  useEffect(()=>{
    if(!scanBusy&&scanFocusAfterSubmit.current&&!locked){
      scanFocusAfterSubmit.current=false;
      requestAnimationFrame(()=>{
        const active=document.activeElement;
        if(active===document.body||active===scanFieldRef.current)scanFieldRef.current?.focus({preventScroll:true});
      });
    }
  },[scanBusy,locked]);
  const searchText=query.trim();
  const searchKey=shopId+'|'+searchText.toLocaleLowerCase();
  const serverSearch=searchText.length>=2;
  useEffect(()=>{if(mobileLookupMode==='scan'&&window.matchMedia('(max-width:680px)').matches)scanFieldRef.current?.focus();},[mobileLookupMode]);
  useEffect(()=>{
    if(!serverSearch||locked){setLookup(null);return;}
    const controller=new AbortController();
    const timer=window.setTimeout(()=>{
      void fetch('/api/shops/'+encodeURIComponent(shopId)+'/products?search='+encodeURIComponent(searchText)+'&limit=8&status=active',{
        credentials:'same-origin',signal:controller.signal,cache:'no-store',
        headers:{'x-ozzyl-client':'1'}
      }).then(async response=>{
        if(!response.ok)throw Error('পণ্য অনুসন্ধান এখন পাওয়া যাচ্ছে না');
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
  const dateLabel=new Date().toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'long',year:'numeric'});
  return <div className="pos-workspace">
    <header className="pos-hero">
      <div className="pos-hero-title">
        <h1>নতুন বিল তৈরি করুন</h1>
      </div>
      <div className="pos-hero-meta">
        <span className="pos-live-date"><CalendarDays size={16}/>{dateLabel}</span>
        <span className="pos-draft-state"><span/> নতুন বিল</span>
      </div>
    </header>

    <div className="pos-layout">
      <div className="pos-left-col">
        <div className="pos-entry-row">
        <div className="panel pos-customer-panel">
          <div className="pos-walkin-options">
            {owner&&<label className="pos-walkin-setting">
              <input type="checkbox" aria-label="Walk-in বিক্রি অনুমোদন" checked={walkInAllowed}
                disabled={locked} onChange={e=>onChangeWalkInAllowed(e.target.checked)}/>
              দোকানে Walk-in বিল চালু রাখুন
            </label>}
            {walkInAllowed&&<label className="pos-walkin-setting">
              <input type="checkbox" aria-label="নাম ছাড়া Walk-in Customer" checked={walkIn}
                disabled={locked} onChange={e=>onChangeWalkIn(e.target.checked)}/>
              নাম/নম্বর ছাড়া Walk-in Customer
            </label>}
          </div>
          {walkIn&&walkInAllowed?<div role="status" className="pos-walkin-notice">
            <strong>Walk-in Customer</strong>
            <p>শুধু সম্পূর্ণ পরিশোধ ও তাৎক্ষণিক ডেলিভারির বিল। কোনো ভুয়া নাম বা নম্বর সেভ হবে না।
              বাকিতে বিক্রি বা পরে ডেলিভারি দিতে হলে গ্রাহকের তথ্য দিন।</p>
          </div>:<CustomerPicker shopId={shopId} value={customer} onChange={onChangeCustomer} disabled={locked}/>}
        </div>
        <section className="panel pos-catalog-panel" aria-label="পণ্য খোঁজা ও বারকোড">
          <div className="pos-section-heading">
            <div className="pos-icon-tile"><ShoppingBag size={20}/></div>
            <div><h2>পণ্য যোগ করুন</h2><p>পণ্য খুঁজুন অথবা বারকোড স্ক্যান করুন</p></div>
          </div>
          <div className="pos-mobile-search-tabs" role="group" aria-label="পণ্য খোঁজার পদ্ধতি">
            <button type="button" className={mobileLookupMode==='search'?'selected':''} aria-pressed={mobileLookupMode==='search'} onClick={()=>setMobileLookupMode('search')}><Search size={17}/>পণ্য খুঁজুন</button>
            <button type="button" className={mobileLookupMode==='scan'?'selected':''} aria-pressed={mobileLookupMode==='scan'} onClick={()=>setMobileLookupMode('scan')}><Barcode size={17}/>বারকোড স্ক্যান</button>
          </div>
          <div className={'pos-search-grid mode-'+mobileLookupMode}>
            <label className="pos-search-box"><Search size={18} aria-hidden="true"/>
              <input ref={searchInputRef} aria-label="পণ্য খুঁজুন" placeholder="পণ্যের নাম, SKU বা কোড দিয়ে খুঁজুন" value={query} onChange={e=>setQuery(e.target.value)} disabled={locked}/>
              <span>SEARCH</span>
            </label>
            <div className="pos-barcode-box">
              <Barcode size={19} aria-hidden="true"/>
              <input id="scan-product-code" ref={scanFieldRef} aria-label="বারকোড স্ক্যান" placeholder="বারকোড স্ক্যান / কোড লিখুন" value={scanValue}
                disabled={locked} onChange={e=>onChangeScan(e.target.value)}
                onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(scanValue.trim()){scanFocusAfterSubmit.current=true;onScan();}}}}/>
              <button type="button" disabled={scanBusy||locked||!scanValue.trim()} onClick={()=>{scanFocusAfterSubmit.current=true;onScan();}}>যোগ করুন <ArrowRight size={14}/></button>
            </div>
          </div>
          <details className="pos-disclosure pos-shortcut-disclosure"><summary>কিবোর্ড শর্টকাট</summary><PosShortcutHints disabled={locked}/></details>
        </section>
        </div>
        <section className="panel pos-quick-panel" aria-label="দ্রুত যোগ করুন">
          {query&&(!searchPending?<PosSearchFeedback query={query} count={matching.length}/>:<p role="status" className="ozzyl-pos-search-feedback">পুরো পণ্য তালিকায় খোঁজা হচ্ছে…</p>)}
          {searchFailed&&<p role="status" className="ozzyl-pos-search-feedback">সার্ভারে খোঁজা যায়নি; সাময়িকভাবে প্রথম লোড হওয়া পণ্যগুলো দেখানো হচ্ছে।</p>}
          {products.length>0
            ? <div className="pos-products-section" role="region" aria-label="দ্রুত পণ্য তালিকা" tabIndex={0}>
                <div className="pos-products-heading"><span><Package size={15}/> {query.trim()?'খোঁজার ফলাফল':'দ্রুত যোগ করুন'}</span><small>{matching.length}টি পণ্য</small></div>
                {searchPending
                  ? <p role="status" className="pos-no-match">পুরো পণ্য তালিকা খোঁজা হচ্ছে…</p>
                  : matching.length>0
                  ? <div className="pos-product-grid">{matching.map(p=><button type="button" key={p.id} className={'pos-product-card'+(p.id===highlightedProductId?' ozzyl-pos-search-highlight':'')}
                    disabled={locked||Boolean(p.trackStock&&(p.availablePieces??p.stockOnHand)<=0)} onClick={()=>serverSearch?onQuickAddProduct(p):onQuickAdd(p.id)}>
                    <span className="pos-product-avatar"><ProductImageThumbnail shopId={shopId} productId={p.id}/></span>
                    <span className="pos-product-detail"><strong title={p.name}>{p.name}</strong><small>{p.sku||'সেভ করা পণ্য'}{p.trackStock?' · স্টক '+formatStockQuantity(p.stockOnHand,p.unitCode??'PCS'):''}</small></span>
                    <span className="pos-product-price"><b>{formatBDT(p.unitPriceMinor)} / {UNIT_LABEL[p.unitCode??'PCS']}</b><Plus size={15}/></span>
                  </button>)}</div>
                  : <div className="pos-no-match">এই নামে কোনো পণ্য পাওয়া যায়নি। নিচের তালিকায় নতুন পণ্য/সেবা লিখতে পারবেন।</div>}
              </div>
            : <div className="pos-empty-catalog"><Keyboard size={17}/> সেভ করা পণ্য না থাকলেও নিচে সরাসরি নাম ও দাম লিখে বিল তৈরি করতে পারবেন।</div>}
          <details className="pos-disclosure pos-scan-disclosure"><summary>স্ক্যান ও স্টক সম্পর্কে</summary><div className="pos-scan-hint"><Check size={14}/> স্ক্যান করা পণ্য বিলে যুক্ত হবে; স্টক কমবে শুধু বিল কনফার্ম হলে।</div></details>
        </section>

        <section className="panel pos-bill-items" aria-label="বিলের আইটেম">
          <div className="pos-items-top">
            <div className="pos-section-heading">
              <div className="pos-icon-tile pos-invoice-tile"><Receipt size={20}/></div>
              <div><h2>বিলের আইটেম</h2><p>পণ্য, পরিমাণ ও দাম যাচাই করুন</p></div>
            </div>
            <span className="pos-count-badge">{visibleItemCount} টি আইটেম</span>
          </div>
          <div className="pos-lines-scroll" role="region" aria-label="বিলের আইটেম তালিকা" tabIndex={0}>
            <div className="pos-line-head"><span>#</span><span>পণ্য / সেবা</span><span>পরিমাণ</span><span>দাম (৳)</span><span>মোট</span><span/></div>
            {rows.map((row,i)=><BillingItem key={row.id} row={row} index={i} count={rows.length}
              locked={locked} products={products} onChangeRow={onChangeRow} onChooseProduct={onChooseProduct} onRemoveRow={onRemoveRow}/>)}
          </div>
          <div className="pos-items-footer">
            <button type="button" className="addline pos-add-item" disabled={locked} onClick={onAddRow}>
              <Plus size={17}/>আরেকটি আইটেম যোগ করুন
            </button>
            <details className="pos-disclosure pos-pricing-disclosure"><summary>হিসাব যাচাই</summary><small><ShieldCheck size={14}/> মূল্য ও মোটের হিসাব সার্ভারেও যাচাই হবে</small></details>
          </div>
        </section>
      </div>

      <aside className="panel pos-checkout" aria-label="বিলের সারাংশ">
        <div className="pos-checkout-heading"><div className="pos-checkout-heading-icon"><Receipt size={19}/></div>
          <div><span>CHECKOUT</span><h2>বিলের সারাংশ</h2></div>
          <span className="pos-checkout-dot"/></div>
        <div className="pos-checkout-content">
          <div className="pos-order-row"><span>মোট মূল্য</span><strong>{total===null?'—':formatBDT(total)}</strong></div>
          <div className="pos-discount">
            <div className="pos-discount-heading"><strong>ডিসকাউন্ট</strong><small>যেকোনো একটি ঘরে লিখুন</small></div>
            <div className="pos-discount-direct">
              <label className={discountMode==='PERCENT'?'is-active':''}>শতাংশ (%)
                <input aria-label="শতাংশে ডিসকাউন্ট" inputMode="decimal" placeholder="০"
                  disabled={locked} value={discountMode==='PERCENT'?discountValue:''}
                  onChange={e=>changeDirectDiscount('PERCENT',e.target.value)}/>
              </label>
              <label className={discountMode==='FIXED'?'is-active':''}>টাকার অঙ্ক (৳)
                <input aria-label="টাকায় ডিসকাউন্ট" inputMode="decimal" placeholder="০.০০"
                  disabled={locked} value={discountMode==='FIXED'?discountValue:''}
                  onChange={e=>changeDirectDiscount('FIXED',e.target.value)}/>
              </label>
            </div>
            {discountError&&<small className="pos-discount-error" role="alert">{discountError}</small>}
            {discountMode!=='NONE'&&<div className="pos-order-row pos-discount-saved"><span>ছাড় (-)</span><strong>{netTotal===null?'—':'−'+formatBDT(discountMinor)}</strong></div>}
          </div>
          {taxEnabled&&<p role="status" className="manual-note">কর চালু আছে। বিল নিশ্চিত করার আগে সার্ভার থেকে করসহ চূড়ান্ত মোট দেখানো হবে।</p>}
           <div className="pos-total-block"><div><span>{taxEnabled?'পণ্যের মূল্য':'সর্বমোট বিল'}</span><small>{taxEnabled?'কর বাদে, চূড়ান্ত মোট নিশ্চিতকরণে':'প্রদেয় পরিমাণ'}</small></div>
            <strong className="grand-total">{netTotal===null?'—':formatBDT(netTotal)}</strong></div>
          <div className="pos-method">
            <label className="payment-label" htmlFor="pos-payment-method"><Wallet size={17}/>পেমেন্ট পদ্ধতি</label>
            <div className="pos-select-wrap"><select id="pos-payment-method" aria-label="পেমেন্ট পদ্ধতি" value={method} disabled={locked}
              onChange={e=>onChangeMethod(e.target.value)}>
              <option value="CASH">নগদ টাকা</option>
              <option value="MANUAL_MOBILE">মোবাইল ব্যাংকিং (ম্যানুয়াল)</option>
              <option value="MANUAL_BANK">ব্যাংক (ম্যানুয়াল)</option>
            </select><ChevronDown size={16} aria-hidden="true"/></div>
            {method!=='CASH'&&<p className="manual-note">মোবাইল/ব্যাংক পেমেন্টের সত্যতা স্বয়ংক্রিয়ভাবে যাচাই হয় না।</p>}
          </div>
          <button className="primary submit pos-checkout-button" disabled={busy||!!postedBillNumber||subscriptionBlocked||netTotal===null||total===null||total<=0} onClick={onSubmit}>
            <Receipt size={19}/>{busy?'সেভ হচ্ছে…':postedBillNumber?'বিল সেভ হয়েছে':subscriptionBlocked?'সাবস্ক্রিপশন বন্ধ':requestLocked?'আগের বিল রিট্রাই করুন':'বিল কনফার্ম করুন'}<ArrowRight size={18}/>
          </button>
          <button type="button" className="secondary tracked-option-button" disabled={busy||!!postedBillNumber||subscriptionBlocked||requestLocked||netTotal===null||total===null||total<=0} onClick={onAdvanced}><CalendarDays size={16}/>বাকি / পরে ডেলিভারি (ঐচ্ছিক)</button>
          <button className="clearbtn pos-reset" disabled={busy||(requestLocked&&!postedBillNumber)} onClick={onReset}><RefreshCw size={15}/>নতুন করে শুরু</button>
          {onHold&&<button type="button" className="secondary pos-hold-button" onClick={onHold} disabled={locked||busy}>বিল হোল্ড করুন (সাময়িক)</button>}
          {heldCarts.length>0&&<section className="pos-held-panel" aria-label="হোল্ড করা বিল">
            <strong>হোল্ড করা বিল ({heldCarts.length}/৫)</strong>
            {heldCarts.map(draft=><div className="pos-held-item" key={draft.id}>
              <span><b>{draft.label}</b><small>{draft.itemCount}টি আইটেম · {new Date(draft.createdAt).toLocaleTimeString('bn-BD',{timeZone:'Asia/Dhaka',hour:'numeric',minute:'2-digit'})}</small></span>
              <button type="button" className="secondary" disabled={locked||busy||!onResumeHeld} onClick={()=>onResumeHeld?.(draft.id)}>ফিরিয়ে আনুন</button>
              <button type="button" className="secondary" disabled={locked||busy||!onDiscardHeld} onClick={()=>onDiscardHeld?.(draft.id)}>মুছুন</button>
            </div>)}
            <small>শুধু বর্তমান ট্যাবে থাকবে; রিফ্রেশ/লগআউটে হারাবে। স্টক রিজার্ভ নয়।</small>
          </section>}
          {requestLocked&&!postedBillNumber&&<p role="status" className="manual-note">আগের বিলের ফল নিশ্চিত হয়নি। একই অনুরোধ আবার চেষ্টা করুন; নতুন বিল শুরু করা সাময়িকভাবে বন্ধ।</p>}
          <details className="pos-disclosure pos-protection-disclosure"><summary>নিরাপদ বিলিং</summary><div className="protection pos-protection"><ShieldCheck size={17}/>একই অনুরোধে ডুপ্লিকেট বিল তৈরি হয় না।</div></details>
        </div>
      </aside>
    </div>
    <div className="pos-mobile-checkout" aria-label="মোবাইল চেকআউট">
      <div className="pos-mobile-checkout-top">
        <div className="pos-mobile-payment"><Wallet size={17}/><span><small>পেমেন্ট পদ্ধতি</small><strong>{method==='CASH'?'নগদ টাকা':method==='MANUAL_MOBILE'?'মোবাইল ব্যাংকিং':'ব্যাংক'}</strong></span></div>
        <div className="pos-mobile-grand"><small>{taxEnabled?'কর বাদে মূল্য':'সর্বমোট'}</small><strong aria-live="polite">{netTotal===null?'—':formatBDT(netTotal)}</strong></div>
      </div>
      <button type="button" className="pos-mobile-confirm" disabled={busy||!!postedBillNumber||subscriptionBlocked||netTotal===null||total===null||total<=0} onClick={onSubmit}>
        <Receipt size={19}/>{busy?'সেভ হচ্ছে…':postedBillNumber?'বিল সেভ হয়েছে':subscriptionBlocked?'সাবস্ক্রিপশন বন্ধ':requestLocked?'আগের বিল রিট্রাই করুন':'বিল কনফার্ম করুন'}<ArrowRight size={19}/>
      </button>
      <button type="button" className="tracked-mobile-option" disabled={busy||!!postedBillNumber||subscriptionBlocked||requestLocked||netTotal===null||total===null||total<=0} onClick={onAdvanced}>বাকি / পরে ডেলিভারি</button>
    </div>
  </div>;
}
