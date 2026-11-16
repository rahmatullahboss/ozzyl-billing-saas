import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {BillingWorkspace,type BillingRow,type BillingWorkspaceProps} from '../web/BillingWorkspace.js';
import {InvoicePaper,previewInvoice} from '../web/InvoiceTemplates.js';
import {LanguageProvider} from '../web/i18n.js';
import {emptyCustomer} from '../web/customer-api.js';
import {calculateLines,takaToMinor} from '../src/money.js';
import {labelProductForSellingUnit} from '../web/commerce/selling-unit-presentation.js';
import {renderLabel,defaultLabelOptions} from '../src/labels.js';
import type {ShopProduct} from '../web/StoreTools.js';
import '../web/style.css';
import '../web/retail/theme-tokens.css';

const shopId='00000000-0000-4000-8000-000000000102';
const productId='00000000-0000-4000-8000-000000000201';
const profiles=[
  {id:'unit-piece',productId,code:'PCS',label:'Piece',baseUnitsPerUnit:'1',retailPriceMinor:'1500',
    wholesalePriceMinor:null,wholesaleMinQuantity:null,parentUnitId:null,
    barcode:'O123456',isDefault:true,active:true,version:1},
  {id:'unit-box',productId,code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'14999',
    wholesalePriceMinor:'12999',wholesaleMinQuantity:'5',parentUnitId:'unit-piece',
    barcode:'O654321',isDefault:false,active:true,version:3}
] as const;
const product:ShopProduct&{sellingUnits:typeof profiles;wholesaleAuthorized:boolean}={
  id:productId,sku:'SOAP',name:'Test Soap',wholesaleAuthorized:false,
  unitCode:'PCS',unitPriceMinor:1500,active:true,trackStock:true,
  barcodeCode:'O123456',stockOnHand:125,availablePieces:125,sellingUnits:profiles
};
const startingRow:BillingRow={
  id:'row-1',description:product.name,quantity:'1',price:'15.00',productId:product.id
};

function Fixture(){
  const [rows,setRows]=useState<BillingRow[]>([startingRow]);
  const [customer,setCustomer]=useState(emptyCustomer);
  const [walkIn,setWalkIn]=useState(false);
  const [scanValue,setScanValue]=useState('');
  const [scanned,setScanned]=useState('');
  const [submits,setSubmits]=useState(0);
  const [discountMode,setDiscountMode]=useState<'NONE'|'FIXED'|'PERCENT'>('NONE');
  const [discountValue,setDiscountValue]=useState('');
  const [loyaltyMode,setLoyaltyMode]=useState<'STANDARD'|'TIER'|'WHOLESALE'|'POINTS'>('STANDARD');
  const [loyaltyPoints,setLoyaltyPoints]=useState('');
  const [loyaltyReferralCode,setLoyaltyReferralCode]=useState('');
  const [couponCode,setCouponCode]=useState('');
  const [method,setMethod]=useState('CASH');
  const [tier,setTier]=useState<'RETAIL'|'WHOLESALE'>('RETAIL');
  const [labelUnit,setLabelUnit]=useState<'unit-piece'|'unit-box'>('unit-box');
  const [printKind,setPrintKind]=useState<'CODE128'|'QR'>('CODE128');
  let total:number|null=null;
  try{total=calculateLines(rows.map(r=>({
    description:r.description.trim(),quantity:r.quantity,unitPriceMinor:takaToMinor(r.price)
  }))).totalMinor;}catch{total=null;}
  const chooseUnit=(rowId:string,id:string)=>{
    setRows(current=>current.map(r=>r.id===rowId?
      {...r,sellingUnitId:id,sellingUnitQuoteVerified:false,quantity:'1',price:''}:r));
  };
  const changeRow:BillingWorkspaceProps['onChangeRow']=(id,key,value)=>
    setRows(current=>current.map(row=>row.id===id?{
      ...row,[key]:value,
      ...(key==='quantity'&&row.sellingUnitId?{sellingUnitQuoteVerified:false}:{})
    }:row));
  const printed=labelProductForSellingUnit(product,profiles.find(p=>p.id===labelUnit)!);
  const output=renderLabel(printed,{...defaultLabelOptions,kind:printKind,
    widthMm:printKind==='QR'?50:38,heightMm:printKind==='QR'?40:25});
  return <div className="app">
    <div style={{padding:8,display:'flex',gap:12,flexWrap:'wrap'}}>
      <button type="button" data-testid="qa-quote" onClick={()=>setRows(current=>current.map(r=>
        r.sellingUnitId==='unit-box'?{...r,sellingUnitQuoteVerified:true,price:'149.99'}:r))}>QA simulate authenticated quote</button>
      <button type="button" data-testid="qa-dark" onClick={()=>document.documentElement.dataset.ozzylTheme=
        document.documentElement.dataset.ozzylTheme==='dark'?'light':'dark'}>Toggle dark</button>
      <output data-testid="qa-scanned">{scanned}</output>
      <output data-testid="qa-submits">{submits}</output>
    </div>
    <BillingWorkspace shopId={shopId} customer={customer} onChangeCustomer={setCustomer}
      walkInAllowed={true} walkIn={walkIn} onChangeWalkIn={setWalkIn}
      rows={rows} products={[product]} total={total} netTotal={total}
      discountMode={discountMode} discountValue={discountValue} discountMinor={0} discountError=""
      couponCode={couponCode} couponQuote={null} couponSignature=""
      couponLines={[]} couponCustomerId={null}
      onCouponCode={setCouponCode} onCouponQuote={()=>{}}
      loyaltyMode={loyaltyMode} loyaltyPoints={loyaltyPoints} loyaltyReferralCode={loyaltyReferralCode}
      onLoyaltyMode={setLoyaltyMode} onLoyaltyPoints={setLoyaltyPoints}
      onLoyaltyReferralCode={setLoyaltyReferralCode} onLoyaltyPointDiscount={()=>{}}
      onDiscountMode={setDiscountMode} onDiscountValue={setDiscountValue}
      method={method} scanValue={scanValue} scanBusy={false} busy={false} locked={false}
      subscriptionBlocked={false} onChangeRow={changeRow}
      onChooseProduct={(rowId,productId)=>setRows(current=>current.map(r=>r.id===rowId?
        {...r,productId,description:product.name,quantity:'1',price:'15.00',sellingUnitId:undefined}:r))}
      onChooseSellingUnit={chooseUnit}
      onChooseUnitTier={(rowId,next)=>{setTier(next);setRows(current=>current.map(r=>r.id===rowId?
        {...r,priceTier:next,sellingUnitQuoteVerified:false,price:''}:r));}}
      canSaveCatalog={false} onToggleCatalogSave={()=>{}}
      onAddRow={()=>setRows(current=>[...current,{...startingRow,id:String(current.length+1)}])}
      onRemoveRow={id=>setRows(current=>current.filter(r=>r.id!==id))}
      onQuickAdd={()=>{}} onQuickAddProduct={()=>{}} onChangeMethod={setMethod}
      onChangeScan={setScanValue} onScan={()=>{setScanned(scanValue);setScanValue('');}}
      onScanCode={setScanned} onScanBatch={()=>{}} onSubmit={()=>setSubmits(x=>x+1)}
      onAdvanced={()=>{}} onReset={()=>setRows([startingRow])}/>
    <section data-testid="qa-labels" style={{padding:16}}>
      <label>Unit label
        <select aria-label="Unit label" value={labelUnit} onChange={e=>setLabelUnit(e.target.value as typeof labelUnit)}>
          <option value="unit-piece">Piece</option><option value="unit-box">Box</option>
        </select>
      </label>
      <label>Symbol
        <select aria-label="Label symbol" value={printKind} onChange={e=>setPrintKind(e.target.value as typeof printKind)}>
          <option value="CODE128">Code 128</option><option value="QR">QR</option>
        </select>
      </label>
      <div data-testid="qa-label-preview" dangerouslySetInnerHTML={{__html:output}}/>
    </section>
    <section data-testid="qa-receipt">
      <InvoicePaper bill={{
        ...previewInvoice,number:'MUS-QA',totalMinor:14999,
        lines:[{description:'Test Soap',quantity:'12',unitCode:'PCS',unitPriceMinor:1500,
          lineTotalMinor:14999,sellingUnitId:'unit-box',sellingUnitCode:'BOX',sellingUnitLabel:'Box',
          sellingQuantity:'1',sellingFactor:'12',sellingUnitPriceMinor:'14999',
          sellingUnitVersion:3,baseStockUnits:'12',priceMode:'RETAIL'}],
        payments:[{method:'CASH',amountMinor:14999}]
      }} template="pos80_classic" paper="POS80"/>
    </section>
  </div>;
}
createRoot(document.getElementById('root')!).render(<LanguageProvider><Fixture/></LanguageProvider>);
