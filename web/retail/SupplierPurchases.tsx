import React,{useEffect,useRef,useState} from 'react';
import {Plus,RefreshCw,PackageCheck,Truck,Save,CheckCircle2,XCircle} from 'lucide-react';
import {formatBDT,takaToMinor} from '../../src/money.js';
import {convertPurchasePack} from '../../shared/purchase-pack-conversion.js';
import {UNIT_LABEL,quantityToBaseUnits,baseUnitsToQuantity,type UnitCode} from '../../shared/quantity-units.js';
import './supplier-purchases.css';
import {useLanguage} from '../i18n.js';
import {SerialPackReceiptEditor,emptySerialPackReceipt,type SerialPackReceiptDraft} from './SerialPackReceiptEditor.js';
import {buildPurchaseReceiptDraft,type PharmacyReceiptBatch,type ReceiptPayload,type ReceivingAuthority} from './purchase-receipt-draft.js';
import {verifySupplierReturnReply,type SupplierReturnRequest} from './supplier-return-evidence.js';
import type {ReorderPurchasePrefill} from '../../shared/reorder-purchase-handoff.js';
import {verifySupplierSettlementReply} from './supplier-settlement-evidence.js';
import {DocumentScanAssist} from '../DocumentScanAssist.js';
import {appendPurchaseScanLine,purchaseScanCodes,purchaseScanLine,purchaseUnitBarcodeUpdate,type PurchaseScanReply} from './purchase-barcode.js';
import type {SellingUnitView} from '../../src/retail/selling-unit-schema.js';
import {manufacturerBarcode} from '../../shared/barcode-standards.js';

type Supplier={id:string;name:string;phone:string|null;contact:string|null;address:string|null;active:boolean};
type Product={id:string;name:string;sku:string;trackStock:boolean;active:boolean;unitCode?:UnitCode};
type PurchaseLine={productId:string;packageLabel:string;packQuantity:string;contentQuantity:string;unitCostText:string};
type PurchaseDraft={supplierId:string;reference:string|null;note:string|null;
  lines:Array<Omit<PurchaseLine,'unitCostText'>&{unitCostMinor:number}>};
type Order={
  id:string;supplierId:string;supplierName:string;status:'DRAFT'|'ORDERED'|'PART_RECEIVED'|'RECEIVED'|'CANCELLED';
  reference:string|null;totalMinor:string;createdAt:string
};
type OrderDetails=Order&{note:string|null;receiving?:ReceivingAuthority;lines:Array<{
  purchaseOrderLineId:string;productId:string;pharmacyBatchRequired:boolean;manufacturerRequired?:boolean;serialPackRequired?:boolean;
  lineNo:number;productName:string;saleUnitCode:UnitCode;
  packageLabel:string;packQuantity:string;baseUnitsPerPack:string;
  orderedBaseUnits:string;receivedBaseUnits:string;lineTotalMinor:string
}>};
type PayableLine={payableId:string;receiptLineId:string;productName:string;saleUnitCode:UnitCode;productId?:string;serialTracked?:boolean;pharmacyReturnLocation?:{id:string;name:string;availableBaseUnits:string}|null;damagedReturnLocations?:{id:string;name:string}[];
  receivedBaseUnits:string;receivedCostMinor:string;returnedBaseUnits:string};
type SupplierReturnEvidence={returnId:string;allocationId:string;creditMinor:string;
  apOffsetMinor:string;refundReceivableMinor:string;receivableId:string|null;
  refundReceivedMinor:string;refundDueMinor:string;creditNoteStatus:'AWAITING_NOTE'|'ACKNOWLEDGED'|'DISPUTED'|'VOIDED';
  creditNoteReference:string|null;returnedAt:string};
type Payable={payableId:string;receiptId:string;originalMinor:string;paidMinor:string;
  creditedMinor:string;returnCreditMinor:string;apOffsetMinor:string;refundReceivableMinor:string;
  refundReceivedMinor:string;refundDueMinor:string;dueMinor:string;createdAt:string;
  lines:PayableLine[];returns:SupplierReturnEvidence[];settlementHistory?:SupplierSettlementHistory[]};
type SupplierSettlementHistory={sourceId:string;kind:'PAYMENT'|'REFUND_RECEIPT';method:string;amountMinor:string;reference:string|null;recordedAt:string;eventAt:string;recordedBy:string;drawerEventId:string|null;shiftId:string|null;branchId:string|null;cashierUserId:string|null;actorUserId:string|null;settledAt:string|null};
type SupplierCashShift={id:string;branchId:string;branchName:string;cashierUserId:string;cashierName:string};
type PhysicalCash={shiftId:string;confirmed:true};
type SupplierPaymentPayload={amountMinor:number;method:'CASH'|'MANUAL_MOBILE'|'MANUAL_BANK';reference:string|null;physicalCash?:PhysicalCash;settlementBranchId?:string};
type SupplierReturnPayload=SupplierReturnRequest;
type SupplierRefundReceiptPayload={amountMinor:string;method:'CASH'|'MANUAL_MOBILE'|'MANUAL_BANK';
  reference:string;receivedAt:string;physicalCash?:PhysicalCash;settlementBranchId?:string};
type SupplierCreditNotePayload={supplierNoteReference:string;status:'ACKNOWLEDGED'|'DISPUTED'|'VOIDED';
  issuedOn:null;detail:null};
const emptyLine=():PurchaseLine=>({productId:'',packageLabel:'কার্টন',packQuantity:'1',
  contentQuantity:'12',unitCostText:''});
async function request<T>(path:string,method='GET',payload?:unknown,key?:string):Promise<T>{
  const result=await fetch('/api'+path,{method,credentials:'same-origin',headers:{
    'content-type':'application/json','x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})
  },...(payload===undefined?{}:{body:JSON.stringify(payload)})});
  const data=await result.json().catch(()=>({message:'সার্ভারের উত্তর পাওয়া যায়নি'}));
  if(!result.ok)throw Object.assign(new Error(data.message||'অনুরোধ সম্পন্ন হয়নি'),{status:result.status});
  return data as T;
}
function amount(value:string){
  const n=Number(value);
  return Number.isSafeInteger(n)?formatBDT(n):'পরিমাণ বেশি';
}
function PurchaseLineEditor({line,update,remove,products,disabled}:{line:PurchaseLine;update:(l:PurchaseLine)=>void;
  remove:()=>void;products:Product[];disabled:boolean}){
  const {t}=useLanguage();
  const product=products.find(p=>p.id===line.productId);
  let preview='';
  try{
    if(product){
      const r=convertPurchasePack({unitCode:product.unitCode??'PCS',
        contentQuantity:line.contentQuantity,packQuantity:line.packQuantity});
      preview=r.receivedSaleUnitQuantity+' '+UNIT_LABEL[product.unitCode??'PCS'];
    }
  }catch{preview=t('purchase.verifyQty');}
  return <div className="purchase-line">
    <label>{t('purchase.stockProduct')}
      <select aria-label={t('purchase.chooseProduct')} required disabled={disabled} value={line.productId} onChange={e=>update({...line,productId:e.target.value})}>
        <option value="">{t('purchase.chooseProduct')}</option>
        {products.filter(p=>p.active&&p.trackStock).map(p=><option key={p.id} value={p.id}>{p.name} · {p.sku||t('purchase.noSku')} · {UNIT_LABEL[p.unitCode??'PCS']}</option>)}
      </select>
    </label>
    <label>{t('purchase.packageName')}<input aria-label={t('purchase.packageName')} required maxLength={80} disabled={disabled}
      value={line.packageLabel} onChange={e=>update({...line,packageLabel:e.target.value})}/></label>
    <label>{t('purchase.packs')}<input aria-label={t('purchase.packs')} type="number" min=".001" step=".001" required disabled={disabled}
      value={line.packQuantity} onChange={e=>update({...line,packQuantity:e.target.value})}/></label>
    <label>{t('purchase.unitsPerPack')} ({UNIT_LABEL[product?.unitCode??'PCS']})
      <input aria-label="প্যাকেটের ভেতর পরিমাণ" type="number" min=".001" step=".001" required disabled={disabled}
        value={line.contentQuantity} onChange={e=>update({...line,contentQuantity:e.target.value})}/>
    </label>
    <label>{t('purchase.unitCost')}<input aria-label="প্রতি প্যাকেট ক্রয়মূল্য" type="number" min="0" step=".01" required disabled={disabled}
      inputMode="decimal" value={line.unitCostText} onChange={e=>update({...line,unitCostText:e.target.value})}/></label>
    <div className="purchase-line-bottom"><small>{preview?t('purchase.totalQty')+': '+preview:t('purchase.chooseProduct')}</small>
      <button type="button" className="secondary" disabled={disabled} onClick={remove}>{t('purchase.removeLine')}</button></div>
  </div>;
}
export default function SupplierPurchases({shopId,active,prefill}:{
  shopId:string;active:boolean;prefill?:ReorderPurchasePrefill
}){
  const {t,number,language}=useLanguage();
  const base='/shops/'+shopId;
  const [tab,setTab]=useState<'suppliers'|'purchases'>('purchases');
  const [suppliers,setSuppliers]=useState<Supplier[]>([]),[orders,setOrders]=useState<Order[]>([]);
  const [products,setProducts]=useState<Product[]>([]);
  const [supplierName,setSupplierName]=useState(''),[supplierPhone,setSupplierPhone]=useState('');
  const planning=prefill?.shopId===shopId&&prefill.source==='REORDER_ADVISORY'?prefill:null;
  const [search,setSearch]=useState(planning?.productName??'');
  const handoffApplied=useRef(false);
  const [productsLoaded,setProductsLoaded]=useState(false);
  const [supplierId,setSupplierId]=useState(''),[reference,setReference]=useState('');
  const [lines,setLines]=useState<PurchaseLine[]>([emptyLine()]);
  const [scanProducts,setScanProducts]=useState<Product[]>([]);
  const [scanCode,setScanCode]=useState('');
  const [scanMessage,setScanMessage]=useState('');
  const [unknownCode,setUnknownCode]=useState('');
  const [linkProductId,setLinkProductId]=useState('');
  const [confirmedBaseUnit,setConfirmedBaseUnit]=useState(false);
  const [linkUnits,setLinkUnits]=useState<SellingUnitView[]>([]);
  const [linkUnitId,setLinkUnitId]=useState('');
  const [linkUnitsLoading,setLinkUnitsLoading]=useState(false);
  const [linkUnitsError,setLinkUnitsError]=useState('');
  const scanInput=useRef<HTMLInputElement>(null);
  const currentShop=useRef(shopId);currentShop.current=shopId;
  const displayedProducts=[...products,...scanProducts.filter(p=>!products.some(x=>x.id===p.id))];
  const [details,setDetails]=useState<OrderDetails|null>(null);
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const inFlight=useRef(false); // same-tick duplicate financial submits must not start
  const retry=useRef<{key:string;body:PurchaseDraft}|null>(null);
  const receiptRetry=useRef<{key:string;body:ReceiptPayload;orderId:string}|null>(null);
  const [receivePacks,setReceivePacks]=useState<Record<string,string>>({});
  const [serialText,setSerialText]=useState<Record<string,string>>({});
  const [supplierReturnSerials,setSupplierReturnSerials]=useState<Record<string,string>>({});
  const [supplierReturnPacks,setSupplierReturnPacks]=useState<Record<string,string>>({});
  const [supplierDamageLocation,setSupplierDamageLocation]=useState<Record<string,string>>({}),[supplierDamageEvidence,setSupplierDamageEvidence]=useState<Record<string,string>>({});
  const [packDrafts,setPackDrafts]=useState<Record<string,SerialPackReceiptDraft>>({});
  const [destination,setDestination]=useState('');
  const [serialCapability,setSerialCapability]=useState(false);
  const [receiptReference,setReceiptReference]=useState('');
  const [pharmacyReceipt,setPharmacyReceipt]=useState<Record<string,PharmacyReceiptBatch>>({});
  const [payables,setPayables]=useState<Payable[]>([]);
  const [paymentAmounts,setPaymentAmounts]=useState<Record<string,string>>({});
  const [paymentMethod,setPaymentMethod]=useState<'CASH'|'MANUAL_MOBILE'|'MANUAL_BANK'>('CASH');
  const [paymentReference,setPaymentReference]=useState('');
  const [cashSettlementEnabled,setCashSettlementEnabled]=useState(false);
  const [cashShifts,setCashShifts]=useState<SupplierCashShift[]>([]);
  const [noncashBranchEnabled,setNoncashBranchEnabled]=useState(false);
  const [noncashBranches,setNoncashBranches]=useState<{id:string;name:string}[]>([]);
  const [paymentBranch,setPaymentBranch]=useState(''),[refundBranch,setRefundBranch]=useState('');
  const [paymentShift,setPaymentShift]=useState(''),[refundShift,setRefundShift]=useState('');
  const [historyTruncated,setHistoryTruncated]=useState(false);
  const paymentRetry=useRef<{key:string;payableId:string;body:SupplierPaymentPayload}|null>(null);
  const [returnQuantity,setReturnQuantity]=useState<Record<string,string>>({});
  const [returnReason,setReturnReason]=useState<Record<string,string>>({});
  const [returnReference,setReturnReference]=useState<Record<string,string>>({});
  const returnRetry=useRef<{key:string;payableId:string;body:SupplierReturnPayload}|null>(null);
  const [refundAmounts,setRefundAmounts]=useState<Record<string,string>>({});
  const [refundReferences,setRefundReferences]=useState<Record<string,string>>({});
  const [refundMethod,setRefundMethod]=useState<SupplierRefundReceiptPayload['method']>('CASH');
  const refundRetry=useRef<{key:string;receivableId:string;body:SupplierRefundReceiptPayload}|null>(null);
  const [noteReferences,setNoteReferences]=useState<Record<string,string>>({});
  const [noteStatuses,setNoteStatuses]=useState<Record<string,SupplierCreditNotePayload['status']>>({});
  const noteRetry=useRef<{key:string;returnId:string;body:SupplierCreditNotePayload}|null>(null);
  async function reload(){
    setLoading(true);
    try{
      const [s,p]=await Promise.all([
        request<{suppliers:Supplier[]}>(base+'/suppliers?includeInactive=true'),
        request<{orders:Order[]}>(base+'/purchases?limit=100')
      ]);
      setSuppliers(s.suppliers);setOrders(p.orders);
      setSupplierId(current=>current||(planning?'':s.suppliers.find(x=>x.active)?.id||''));
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  useEffect(()=>{
    let cancelled=false;setSerialCapability(false);setSerialText({});setPackDrafts({});setDestination('');
    setScanProducts([]);setScanCode('');setScanMessage('');setUnknownCode('');setLinkProductId('');setConfirmedBaseUnit(false);setLines([emptyLine()]);
    void request<{enabled:boolean}>(base+'/warranty/serial-capability')
      .then(r=>{if(!cancelled)setSerialCapability(r.enabled);}).catch(()=>undefined);
    setSuppliers([]);setOrders([]);setDetails(null);setCashSettlementEnabled(false);setCashShifts([]);setPaymentShift('');setRefundShift('');void reload();
    return()=>{cancelled=true;};
  },[shopId]);
  useEffect(()=>{
    let cancelled=false;
    setProductsLoaded(false);
    const timer=setTimeout(()=>{
      void request<{products:Product[]}>(base+'/products?status=active&limit=100&search='+encodeURIComponent(search))
        .then(r=>{if(!cancelled){setProducts(r.products.filter(x=>x.active&&x.trackStock));setProductsLoaded(true);}})
        .catch(e=>{if(!cancelled){setError((e as Error).message);setProductsLoaded(true);}});
    },search?250:0);
    return()=>{cancelled=true;clearTimeout(timer);};
  },[shopId,search]);
  useEffect(()=>{
    if(!planning||!productsLoaded||handoffApplied.current)return;
    const match=products.find(p=>p.id===planning.productId&&p.active&&p.trackStock&&
      p.unitCode===planning.unitCode);
    if(!match)return; // A missing/mismatched current product must not be silently substituted.
    handoffApplied.current=true;
    // Do not clear an explicit supplier choice while the catalog request resolves.
    setLines(existing=>existing.length===1&&existing[0].productId===''&&
      existing[0].unitCostText===''? [{...emptyLine(),productId:match.id,
        packageLabel:'',packQuantity:'',contentQuantity:'',unitCostText:''}]:existing);
  },[planning,products,productsLoaded]);
  useEffect(()=>{
    let cancelled=false;
    setLinkUnits([]);setLinkUnitId('');setConfirmedBaseUnit(false);setLinkUnitsError('');setLinkUnitsLoading(false);
    if(!unknownCode||!linkProductId)return;
    setLinkUnitsLoading(true);
    void request<{units:SellingUnitView[]}>(base+'/retail/products/'+encodeURIComponent(linkProductId)+'/selling-units')
      .then(r=>{if(!cancelled)setLinkUnits(r.units.filter(u=>u.active&&!u.isDefault&&!u.barcode&&u.productId===linkProductId));})
      .catch(e=>{if(!cancelled)setLinkUnitsError((e as Error).message);})
      .finally(()=>{if(!cancelled)setLinkUnitsLoading(false);});
    return()=>{cancelled=true;};
  },[shopId,unknownCode,linkProductId]);
  async function run(action:()=>Promise<void>,allowReceiptRetry=false,allowReturnRetry=false){
    if(inFlight.current)return;
    if(receiptRetry.current&&!allowReceiptRetry){setError(language==='bn'?'আগের Receipt একই অনুরোধে আগে সম্পন্ন করুন।':'Resolve the uncertain receipt using the same request first.');return;}
    if(returnRetry.current&&!allowReturnRetry){setError(language==='bn'?'আগের সাপ্লায়ার রিটার্ন একই অনুরোধে আগে সম্পন্ন করুন।':'Resolve the uncertain supplier return using the same request first.');return;}
    inFlight.current=true;
    setBusy(true);setError('');setNotice('');
    try{await action();}
    catch(e){setError((e as Error).message);}
    finally{inFlight.current=false;setBusy(false);}
  }
  const editingLocked=busy||!active||retry.current!==null||Boolean(receiptRetry.current)||Boolean(returnRetry.current);
  async function scanPurchase(){
    if(editingLocked||inFlight.current||!scanCode.trim())return;
    const targetShop=shopId;
    setScanMessage('');setUnknownCode('');setLinkProductId('');setConfirmedBaseUnit(false);
    await run(async()=>{
      const codes=purchaseScanCodes(scanCode);
      let match:PurchaseScanReply;
      try{
        match=await request<PurchaseScanReply>(base+'/selling-units/scan/'+encodeURIComponent(codes.unitCode));
      }catch(e){
        if((e as {status?:number}).status!==404)throw e;
        if(!codes.productCode)throw Error(language==='bn'?'এই বারকোডটি পরিচিত নয়। পণ্যের নাম দিয়ে খুঁজুন।':'Unknown barcode. Search by product name.');
        try{
          match=await request<PurchaseScanReply>(base+'/products/scan/'+encodeURIComponent(codes.productCode));
        }catch(error){
          if((error as {status?:number}).status!==404)throw error;
          if(currentShop.current===targetShop){
            const gtin=manufacturerBarcode(scanCode);
            if(gtin)setUnknownCode(gtin.code);
            setScanMessage(language==='bn'?'কোডটি নতুন। সঠিক পণ্য ও বিক্রয় ইউনিট নির্বাচন করে লিংক করুন।':'Unknown barcode. Select the correct product and selling unit to link it.');
          }
          return;
        }
      }
      if(currentShop.current!==targetShop)return;
      const line=purchaseScanLine(match);
      if(lines.length>=50&&!lines.some(x=>!x.productId&&!x.unitCostText))throw Error('PURCHASE_SCAN_LINE_LIMIT');
      const product=match.product!;
      setScanProducts(old=>[...old.filter(p=>p.id!==product.id),product]);
      setLines(old=>appendPurchaseScanLine(old,line));
      setScanCode('');
      setScanMessage(language==='bn'?product.name+' যোগ হয়েছে। প্যাক ও ক্রয়মূল্য যাচাই করুন।':product.name+' added. Verify package quantity and purchase cost.');
    });
    if(currentShop.current===targetShop)scanInput.current?.focus();
  }
  async function linkPurchaseBarcode(){
    if(editingLocked||inFlight.current||linkUnitsLoading||!unknownCode||!linkProductId||!linkUnitId||!confirmedBaseUnit)return;
    const targetShop=shopId;
    await run(async()=>{
      if(lines.length>=50&&!lines.some(x=>!x.productId&&!x.unitCostText))throw Error('PURCHASE_SCAN_LINE_LIMIT');
      let match:PurchaseScanReply;
      if(linkUnitId==='base'){
        match=await request<PurchaseScanReply>(base+'/purchases/barcode-link','POST',
          {productId:linkProductId,code:unknownCode,confirmedBaseUnit:true});
      }else{
        const unit=linkUnits.find(u=>u.id===linkUnitId&&u.productId===linkProductId);
        if(!unit)throw Error('PURCHASE_UNIT_LINK_UNAVAILABLE');
        await request(base+'/retail/products/'+encodeURIComponent(linkProductId)+'/selling-units/'+encodeURIComponent(unit.id),'PATCH',
          purchaseUnitBarcodeUpdate(unit,unknownCode));
        match=await request<PurchaseScanReply>(base+'/selling-units/scan/'+encodeURIComponent(unknownCode));
        if(match.product?.id!==linkProductId||match.sellingUnit?.sellingUnitCode!==unit.code)
          throw Error('PURCHASE_UNIT_LINK_READBACK_MISMATCH');
      }
      if(currentShop.current!==targetShop)return;
      const line=purchaseScanLine(match),product=match.product!;
      setScanProducts(old=>[...old.filter(p=>p.id!==product.id),product]);
      setLines(old=>appendPurchaseScanLine(old,line));
      setUnknownCode('');setLinkProductId('');setConfirmedBaseUnit(false);setScanCode('');
      setScanMessage(language==='bn'?product.name+'-এর বারকোড লিংক হয়েছে। প্যাক ও ক্রয়মূল্য পূরণ করুন।':product.name+' barcode linked. Enter package quantity and purchase cost.');
    });
    if(currentShop.current===targetShop)scanInput.current?.focus();
  }
  async function saveSupplier(event:React.FormEvent){
    event.preventDefault();
    await run(async()=>{
      await request(base+'/suppliers','POST',{name:supplierName.trim(),phone:supplierPhone.trim()||null,contact:null,address:null});
      setSupplierName('');setSupplierPhone('');setNotice('Supplier সংরক্ষিত হয়েছে।');
      await reload();
    });
  }
  async function changeSupplier(s:Supplier){
    await run(async()=>{
      await request(base+'/suppliers/'+s.id,'PATCH',{active:!s.active});
      await reload();setNotice('Supplier অবস্থা বদলেছে।');
    });
  }
  async function makeDraft(event:React.FormEvent){
    event.preventDefault();
    await run(async()=>{
      let pending=retry.current;
      if(!pending){
        if(!supplierId)throw Error('Supplier নির্বাচন করুন');
        if(lines.some(l=>!l.productId))throw Error('সব লাইনে পণ্য নির্বাচন করুন');
        pending={key:crypto.randomUUID(),body:{supplierId,reference:reference.trim()||null,note:null,
          lines:lines.map(({unitCostText,...x})=>({...x,unitCostMinor:takaToMinor(unitCostText)}))}};
        retry.current=pending;
      }
      try{
        const result=await request<{orderId:string;status:string}>(base+'/purchases','POST',pending.body,pending.key);
        retry.current=null;setReference('');setLines([emptyLine()]);setDetails(null);
        setNotice('ক্রয়ের ড্রাফট সেভ হয়েছে। স্টক বা Supplier Payable এখনো বাড়েনি।');
        await reload();
        await openOrder(result.orderId);
      }catch(e){
        const status=(e as {status?:number}).status;
        if(status&&status>=400&&status<500&&status!==408&&status!==429)retry.current=null;
        throw e;
      }
    });
  }
  async function openOrder(id:string){
    if(receiptRetry.current)throw Error(language==='bn'?'অনিশ্চিত Receipt একই অনুরোধে আগে সম্পন্ন করুন।':'Resolve the uncertain receipt using the same request first.');
    const [result,dues]=await Promise.all([
      request<{order:OrderDetails}>(base+'/purchases/'+id),
      request<{payables:Payable[];cashSettlementEnabled?:boolean;cashShifts?:SupplierCashShift[];settlementHistoryTruncated?:boolean;noncashBranchEnabled?:boolean;noncashBranches?:{id:string;name:string}[]}>(base+'/purchases/'+id+'/payables')
    ]);
    if(details?.id!==id&&!receiptRetry.current){
      setReceivePacks({});setReceiptReference('');setPharmacyReceipt({});setPackDrafts({});setSerialText({});setDestination('');
    }
    setDetails(result.order);setPayables(dues.payables);setCashSettlementEnabled(dues.cashSettlementEnabled===true);
    setCashShifts(dues.cashShifts??[]);setHistoryTruncated(dues.settlementHistoryTruncated===true);
    setPaymentShift('');setRefundShift('');setPaymentBranch('');setRefundBranch('');
    setNoncashBranchEnabled(dues.noncashBranchEnabled===true);setNoncashBranches(dues.noncashBranches??[]);
  }
  async function receiveOrder(event:React.FormEvent){
    event.preventDefault();
    const order=details;
    if(!order||!['ORDERED','PART_RECEIVED'].includes(order.status)||!active)return;
    await run(async()=>{
      let pending=receiptRetry.current;
      if(!pending){
        const body=buildPurchaseReceiptDraft({lines:order.lines,receiving:order.receiving,destination,
          reference:receiptReference,receivePacks,pharmacyReceipt,serialCapability,serialText,packDrafts});
        pending={key:crypto.randomUUID(),orderId:order.id,body};
        receiptRetry.current=pending;
      }
      if(pending.orderId!==order.id)throw Error('আগের Receipt request সম্পন্ন করে অন্য Order খুলুন');
      try{
        const result=await request<{status:string;receiptId:string;orderId:string;totalMinor:string;payableRecorded:boolean;payableId:string}>(
          base+'/purchases/'+order.id+'/receipts','POST',pending.body,pending.key);
        if(!result.receiptId||result.orderId!==pending.orderId||result.payableRecorded!==true||!result.payableId||!['PART_RECEIVED','RECEIVED'].includes(result.status)||typeof result.totalMinor!=='string'||!/^\d+$/.test(result.totalMinor))
          throw Error('Receipt outcome is not verified; retry the same request.');
        receiptRetry.current=null;
        setReceivePacks({});setSerialText({});setPackDrafts({});setReceiptReference('');setPharmacyReceipt({});
        await reload();await openOrder(order.id);
        setNotice('মাল গ্রহণ সংরক্ষিত হয়েছে ('+result.status+'); প্রাপ্ত পরিমাণ স্টকে যোগ হয়েছে এবং Supplier Payable তৈরি হয়েছে।');
      }catch(e){
        const status=(e as {status?:number}).status;
        if(status&&status>=400&&status<500&&status!==408&&status!==429)receiptRetry.current=null;
        throw e;
      }
    },true);
  }
  async function stateChange(id:string,action:'confirm'|'cancel'){
    await run(async()=>{
      await request(base+'/purchases/'+id+'/'+action,'POST',{});
      await reload();await openOrder(id);
      setNotice(action==='confirm'?'Purchase Order নিশ্চিত হয়েছে। এটি এখনো মাল গ্রহণ বা স্টক বৃদ্ধি নয়।':'Purchase Draft বাতিল হয়েছে।');
    });
  }
  async function recordSupplierPayment(event:React.FormEvent,payable:Payable){
    event.preventDefault();
    await run(async()=>{
      let pending=paymentRetry.current;
      if(!pending){
        const amountText=paymentAmounts[payable.payableId]?.trim();
        if(!amountText)throw Error('পরিশোধিত টাকার পরিমাণ লিখুন');
        const amountMinor=takaToMinor(amountText);
        if(amountMinor<=0||BigInt(amountMinor)>BigInt(payable.dueMinor))
          throw Error('পরিশোধের পরিমাণ বাকি পাওনার মধ্যে হতে হবে');
        pending={key:crypto.randomUUID(),payableId:payable.payableId,
          body:{amountMinor,method:paymentMethod,reference:paymentReference.trim()||null,
            ...(paymentMethod!=='CASH'&&noncashBranchEnabled&&paymentBranch?{settlementBranchId:paymentBranch}:{}),
            ...(paymentMethod==='CASH'&&paymentShift?{physicalCash:{shiftId:paymentShift,confirmed:true as const}}:{})}};
        paymentRetry.current=pending;
      }
      if(pending.payableId!==payable.payableId)throw Error('আগের payment request শেষ করে নতুনটি করুন');
      try{
        const raw=await request<unknown>(base+'/purchase-payables/'+payable.payableId+'/payments','POST',pending.body,pending.key);
        verifySupplierSettlementReply(raw,'PAYMENT',pending.payableId,pending.body);
        paymentRetry.current=null;
        setPaymentAmounts(prev=>({...prev,[payable.payableId]:''}));setPaymentReference('');
        if(details)await openOrder(details.id);
        setNotice(pending.body.physicalCash?(language==='bn'?'Supplier-এর নগদ প্রদান ও ড্রয়ার রসিদ সংরক্ষিত।':'Supplier cash payment and drawer evidence saved.'):(language==='bn'?'Supplier-এর পেমেন্ট রেকর্ড হয়েছে। Bank/Mobile পদ্ধতি শুধু ম্যানুয়াল হিসাব, যাচাইকৃত ব্যাংক ট্রান্সফার নয়।':'Supplier payment recorded only; no independently verified bank settlement.'));
      }catch(e){
        const status=(e as {status?:number}).status;
        if(status&&status>=400&&status<500&&status!==408&&status!==429)paymentRetry.current=null;
        throw e;
      }
    });
  }
  async function recordSupplierReturn(event:React.FormEvent,payable:Payable,line:PayableLine){
    event.preventDefault();
    await run(async()=>{
      let pending=returnRetry.current;
      if(!pending){
        const raw=returnQuantity[line.receiptLineId]?.trim();
        const reason=returnReason[line.receiptLineId]?.trim()||'';
        if(!raw)throw Error('ফেরত দেওয়া পণ্যের পরিমাণ লিখুন');
        if(reason.length<5)throw Error('সাপ্লায়ারকে ফেরত দেওয়ার কারণ লিখুন');
        const baseUnits=quantityToBaseUnits(raw,line.saleUnitCode);
        const left=BigInt(line.receivedBaseUnits)-BigInt(line.returnedBaseUnits);
        if(baseUnits<=0||BigInt(baseUnits)>left)throw Error('গ্রহণ করা পণ্যের বাকি পরিমাণের মধ্যে ফেরত দিন');
        const serials=line.serialTracked?(supplierReturnSerials[line.receiptLineId]??'').split(/[\r\n,]+/).map(x=>x.trim().toUpperCase()).filter(Boolean):[];
        const packs=line.serialTracked?(supplierReturnPacks[line.receiptLineId]??'').split(/[\r\n,]+/).map(x=>x.trim().toLowerCase()).filter(Boolean):[];
        if(packs.length&&(packs.length>500||new Set(packs).size!==packs.length||packs.some(x=>!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/).test(x))))throw Error('Invalid or duplicate physical pack ID');
        if(line.serialTracked&&((packs.length?serials.length>=baseUnits:serials.length!==baseUnits)||new Set(serials).size!==serials.length||serials.length>500))throw Error('প্রতিটি খোলা পণ্যের সঠিক সিরিয়াল / IMEI দিন');
        const damagedLocation=supplierDamageLocation[line.receiptLineId]??'',damageEvidence=supplierDamageEvidence[line.receiptLineId]?.trim()??'';
        if(damagedLocation&&(!line.damagedReturnLocations?.some(l=>l.id===damagedLocation)||damageEvidence.length<12))throw Error('Quarantine location and physical damage evidence required');
        pending={key:crypto.randomUUID(),payableId:payable.payableId,
          body:{purchaseReceiptLineId:line.receiptLineId,returnBaseUnits:String(baseUnits),
            reason,reference:returnReference[line.receiptLineId]?.trim()||null,...(line.serialTracked?{serialNumbers:serials}:{}),...(packs.length?{physicalPackIds:packs}:{}),...(damagedLocation?{damagedQuarantineLocationId:damagedLocation,damageInspectionEvidence:damageEvidence}:line.pharmacyReturnLocation?{pharmacySourceLocationId:line.pharmacyReturnLocation.id}:{})}};
        returnRetry.current=pending;
      }
      if(pending.payableId!==payable.payableId||pending.body.purchaseReceiptLineId!==line.receiptLineId)
        throw Error('আগের সাপ্লায়ার রিটার্ন সম্পন্ন করে নতুনটি করুন');
      try{
        const raw=await request<unknown>(
          base+'/purchase-payables/'+payable.payableId+'/returns','POST',pending.body,pending.key);
        const saved=verifySupplierReturnReply(pending.payableId,pending.body,raw);
        returnRetry.current=null;
        setReturnQuantity(previous=>({...previous,[line.receiptLineId]:''}));
        setSupplierReturnSerials(previous=>({...previous,[line.receiptLineId]:''}));
        setSupplierReturnPacks(previous=>({...previous,[line.receiptLineId]:''}));
        setSupplierDamageLocation(previous=>({...previous,[line.receiptLineId]:''}));setSupplierDamageEvidence(previous=>({...previous,[line.receiptLineId]:''}));
        setReturnReason(previous=>({...previous,[line.receiptLineId]:''}));
        setReturnReference(previous=>({...previous,[line.receiptLineId]:''}));
        if(details)await openOrder(details.id);
        setNotice('রিটার্ন সংরক্ষিত। পাওনা সমন্বয় '+amount(saved.apOffsetMinor)+
          '; সাপ্লায়ারের কাছে ফেরত পাওনা '+amount(saved.refundReceivableMinor)+
          '। ব্যাংক/ক্যাশ ড্রয়ারে কোনো টাকা যোগ হয়নি।');
      }catch(e){
        const status=(e as {status?:number}).status;
        if(status&&status>=400&&status<500&&status!==408&&status!==429)returnRetry.current=null;
        throw e;
      }
    },false,true);
  }
  async function recordSupplierRefund(event:React.FormEvent,item:SupplierReturnEvidence){
    event.preventDefault();
    const claimId=item.receivableId;
    if(!claimId)return;
    await run(async()=>{
      let pending=refundRetry.current;
      if(!pending){
        const entered=refundAmounts[claimId]?.trim()||'';
        const reference=refundReferences[claimId]?.trim()||'';
        if(!entered||!reference)throw Error('সাপ্লায়ারের ফেরত টাকার পরিমাণ ও প্রাপ্তির রেফারেন্স দিন');
        const minor=String(takaToMinor(entered));
        if(BigInt(minor)<=0n||BigInt(minor)>BigInt(item.refundDueMinor))
          throw Error('রেকর্ডের পরিমাণ অবশিষ্ট ফেরত পাওনার মধ্যে হতে হবে');
        pending={key:crypto.randomUUID(),receivableId:claimId,
          body:{amountMinor:minor,method:refundMethod,reference,receivedAt:new Date().toISOString(),
            ...(refundMethod!=='CASH'&&noncashBranchEnabled&&refundBranch?{settlementBranchId:refundBranch}:{}),
            ...(refundMethod==='CASH'&&refundShift?{physicalCash:{shiftId:refundShift,confirmed:true as const}}:{})}};
        refundRetry.current=pending;
      }
      if(pending.receivableId!==claimId)
        throw Error('আগের Supplier Refund request সম্পন্ন করে নতুনটি করুন');
      try{
        const raw=await request<unknown>(base+'/supplier-refund-receivables/'+claimId+'/receipts',
          'POST',pending.body,pending.key);
        verifySupplierSettlementReply(raw,'REFUND_RECEIPT',claimId,pending.body);
        refundRetry.current=null;
        setRefundAmounts(prev=>({...prev,[claimId]:''}));
        setRefundReferences(prev=>({...prev,[claimId]:''}));
        if(details)await openOrder(details.id);
        setNotice(pending.body.physicalCash?(language==='bn'?'Supplier-এর ফেরত নগদ ও ড্রয়ার রসিদ সংরক্ষিত।':'Supplier cash refund and drawer evidence saved.'):t('purchase.refundSaved'));
      }catch(e){
        const status=(e as {status?:number}).status;
        if(status&&status>=400&&status<500&&status!==408&&status!==429)refundRetry.current=null;
        throw e;
      }
    });
  }
  async function recordSupplierCreditNote(event:React.FormEvent,item:SupplierReturnEvidence){
    event.preventDefault();
    await run(async()=>{
      let pending=noteRetry.current;
      if(!pending){
        const supplierNoteReference=noteReferences[item.returnId]?.trim()||'';
        if(!supplierNoteReference)throw Error('Supplier Credit Note রেফারেন্স লিখুন');
        pending={key:crypto.randomUUID(),returnId:item.returnId,body:{
          supplierNoteReference,status:noteStatuses[item.returnId]??'ACKNOWLEDGED',
          issuedOn:null,detail:null
        }};
        noteRetry.current=pending;
      }
      if(pending.returnId!==item.returnId)
        throw Error('আগের Credit Note request সম্পন্ন করে নতুনটি করুন');
      try{
        await request(base+'/purchase-supplier-returns/'+item.returnId+'/credit-notes',
          'POST',pending.body,pending.key);
        noteRetry.current=null;
        setNoteReferences(prev=>({...prev,[item.returnId]:''}));
        if(details)await openOrder(details.id);
        setNotice(t('purchase.noteSaved'));
      }catch(e){
        const status=(e as {status?:number}).status;
        if(status&&status>=400&&status<500&&status!==408&&status!==429)noteRetry.current=null;
        throw e;
      }
    });
  }
  return <section className="supplier-purchases">
    <div className="heading">
      <div><div className="eyebrow">{t('purchase.eyebrow')}</div><h1>{t('purchase.title')}</h1>
        <p>{t('purchase.description')}</p></div>
      <button type="button" className="secondary" disabled={loading||busy} onClick={()=>void reload()}><RefreshCw size={16}/>{t('common.refresh')}</button>
    </div>
    <nav className="purchase-tabs" aria-label={t('purchase.tabs')}>
      <button type="button" aria-current={tab==='purchases'?'page':undefined} onClick={()=>setTab('purchases')}><PackageCheck size={18}/>{t('purchase.drafts')}</button>
      <button type="button" aria-current={tab==='suppliers'?'page':undefined} disabled={busy||!!receiptRetry.current} onClick={()=>setTab('suppliers')}><Truck size={18}/>{t('purchase.suppliers')}</button>
    </nav>
    {!active&&<p role="alert" className="alert error">{t('purchase.inactive')}</p>}
    {error&&<p role="alert" className="alert error">{error}</p>}
    {notice&&<p role="status" className="alert success"><CheckCircle2 size={16}/>{notice}</p>}
    {tab==='suppliers'&&<div className="purchase-columns">
      <form className="panel purchase-form" onSubmit={e=>void saveSupplier(e)}>
        <DocumentScanAssist shopId={shopId} disabled={busy||!active}
          fields={[{key:'supplierName',label:'সরবরাহকারীর নাম'},{key:'phone',label:'ফোন নম্বর'}]}
          onApply={draft=>{
            if(draft.supplierName)setSupplierName(draft.supplierName);
            if(draft.phone)setSupplierPhone(draft.phone);
          }}/>

        <h2>{t('purchase.newSupplier')}</h2>
        <label>{t('purchase.name')}<input aria-label={t('purchase.supplierName')} required minLength={2} maxLength={160}
          value={supplierName} onChange={e=>setSupplierName(e.target.value)}/></label>
        <label>{t('purchase.phone')}<input aria-label={t('purchase.phoneInput')} type="tel" maxLength={45}
          value={supplierPhone} onChange={e=>setSupplierPhone(e.target.value)}/></label>
        <button className="primary" disabled={busy||!active}><Save size={16}/>{t('purchase.saveSupplier')}</button>
      </form>
      <div className="panel purchase-list"><h2>{t('purchase.supplierList')} ({number(suppliers.length)})</h2>
        {suppliers.map(s=><div className="purchase-record" key={s.id}>
          <div><strong>{s.name}</strong><small>{s.phone||t('purchase.noPhone')} · {t(s.active?'purchase.active':'purchase.disabled')}</small></div>
          <button type="button" className="secondary" disabled={busy||!active}
            onClick={()=>void changeSupplier(s)}>{t(s.active?'purchase.disable':'purchase.enable')}</button>
        </div>)}
        {!suppliers.length&&<p>{t('purchase.noSuppliers')}</p>}
      </div>
    </div>}
    {tab==='purchases'&&<div className="purchase-columns">
      <form className="panel purchase-form" onSubmit={e=>void makeDraft(e)}>
        <DocumentScanAssist shopId={shopId} disabled={busy||!active||editingLocked}
          fields={[
            {key:'supplierName',label:'সরবরাহকারীর নাম'},
            {key:'reference',label:'ইনভয়েস / চালান রেফারেন্স'},
            {key:'productName',label:'পণ্যের নাম'},
            {key:'quantity',label:'প্যাকেটের সংখ্যা'},
            {key:'costPrice',label:'প্রতি প্যাকেটের ক্রয়মূল্য'}
          ]}
          onApply={draft=>{
            if(draft.reference)setReference(draft.reference);
            if(draft.supplierName){
              const matches=suppliers.filter(item=>item.active&&item.name.trim().toLocaleLowerCase()===draft.supplierName!.trim().toLocaleLowerCase());
              if(matches.length===1)setSupplierId(matches[0].id);
            }
            if(draft.productName||draft.quantity||draft.costPrice){
              setLines(previous=>{
                if(!previous.length)return previous;
                const item=previous[0];
                const matches=draft.productName?products.filter(p=>p.active&&p.trackStock&&p.name.trim().toLocaleLowerCase()===draft.productName!.trim().toLocaleLowerCase()):[];
                return [{...item,
                  ...(matches.length===1?{productId:matches[0].id}:{}),
                  ...(draft.quantity?{packQuantity:draft.quantity}:{}),
                  ...(draft.costPrice?{unitCostText:draft.costPrice}:{})},...previous.slice(1)];
              });
            }
          }}/>

        <h2>{t('purchase.newDraft')}</h2>
        {planning&&<div className="purchase-plan-handoff" role="status">
          <strong>{t('purchase.planHeading')}</strong>
          <p>{planning.productName} · {t('purchase.planSuggested')} <b>{planning.suggestedQuantity} {UNIT_LABEL[planning.unitCode]}</b></p>
          <p>{t('purchase.planVerify')}</p>
          {productsLoaded&&!handoffApplied.current&&
            <p role="alert">{t('purchase.planMismatch')}</p>}
        </div>}
        <p className="purchase-hint">{t('purchase.draftHelp')}</p>
        <label>{t('purchase.chooseSupplier')}
          <select aria-label="Purchase Supplier" required value={supplierId} disabled={editingLocked}
            onChange={e=>setSupplierId(e.target.value)}>
            <option value="">{t('purchase.chooseSupplier')}</option>
            {suppliers.filter(s=>s.active).map(s=><option value={s.id} key={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>{t('purchase.reference')}<input aria-label="Purchase Reference" maxLength={80} value={reference}
          disabled={editingLocked} onChange={e=>setReference(e.target.value)}/></label>
        <label>{t('purchase.productSearch')}<input aria-label="Purchase Product Search" maxLength={100}
          value={search} disabled={editingLocked} onChange={e=>{setSearch(e.target.value);setLinkProductId('');setConfirmedBaseUnit(false);}} placeholder={t('purchase.productPlaceholder')}/></label>
        <label>{language==='bn'?'বারকোড স্ক্যান / লিখুন':'Scan / enter barcode'}
          <input ref={scanInput} aria-label="Purchase barcode" value={scanCode} maxLength={128}
            disabled={editingLocked} onChange={e=>{setScanCode(e.target.value);setScanMessage('');setUnknownCode('');setLinkProductId('');setConfirmedBaseUnit(false);}}
            onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void scanPurchase();}}}/>
        </label>
        <button type="button" className="secondary" disabled={editingLocked||!scanCode.trim()} onClick={()=>void scanPurchase()}>{language==='bn'?'স্ক্যান করে যোগ করুন':'Add by barcode'}</button>
        {scanMessage&&<p role="status">{scanMessage}</p>}
        {unknownCode&&<div className="purchase-plan-handoff">
          <strong>{language==='bn'?'নতুন বারকোড':'New barcode'}: {unknownCode}</strong>
          <label>{language==='bn'?'পণ্যের নাম দিয়ে উপরে খুঁজুন এবং নির্বাচন করুন':'Search by product name above and select'}
            <select aria-label="Barcode link product" disabled={editingLocked} value={linkProductId} onChange={e=>{setLinkProductId(e.target.value);setConfirmedBaseUnit(false);}}>
              <option value="">{t('purchase.chooseProduct')}</option>
              {displayedProducts.filter(p=>p.active&&p.trackStock).map(p=><option key={p.id} value={p.id}>{p.name} · {p.sku} · {UNIT_LABEL[p.unitCode??'PCS']}</option>)}
            </select>
          </label>
          {linkUnitsLoading&&<p role="status">{language==='bn'?'ইউনিট খোঁজা হচ্ছে…':'Loading selling units…'}</p>}
          {linkUnitsError&&<p role="status">{linkUnitsError}</p>}
          <label>{language==='bn'?'এই কোড কোন প্যাকের?':'Which selling unit is this code for?'}
            <select aria-label="Barcode link unit" disabled={editingLocked||!linkProductId||linkUnitsLoading} value={linkUnitId} onChange={e=>{setLinkUnitId(e.target.value);setConfirmedBaseUnit(false);}}>
              <option value="">{language==='bn'?'ইউনিট নির্বাচন করুন':'Choose selling unit'}</option>
              <option value="base">{language==='bn'?'মূল বিক্রয় ইউনিট':'Base selling unit'}</option>
              {linkUnits.map(u=><option key={u.id} value={u.id}>{u.label} ({u.code}) · {u.baseUnitsPerUnit} base units</option>)}
            </select>
          </label>
          <small>{language==='bn'?'বক্স/পাতা তালিকায় না থাকলে আগে Catalog-এ ইউনিট সেট করুন। নতুন ওষুধ হলে Medicine Master দেখে Catalog-এ যোগ করুন।':'If the box/strip is not listed, configure its unit in Catalog first. For a new medicine, use Medicine Master and add it to Catalog.'}</small>
          <label><input type="checkbox" checked={confirmedBaseUnit} disabled={editingLocked||!linkProductId||!linkUnitId||linkUnitsLoading} onChange={e=>setConfirmedBaseUnit(e.target.checked)}/>{language==='bn'?'নিশ্চিত করছি: বারকোডটি নির্বাচিত পণ্য এবং এই নির্দিষ্ট ইউনিটের।':'I confirm the barcode belongs to this product and selected selling unit.'}</label>
          <button type="button" className="secondary" disabled={editingLocked||!linkProductId||!linkUnitId||!confirmedBaseUnit||linkUnitsLoading} onClick={()=>void linkPurchaseBarcode()}>{language==='bn'?'বারকোড লিংক ও যোগ করুন':'Link barcode and add'}</button>
        </div>}
        {lines.map((line,i)=><PurchaseLineEditor key={i} line={line} products={displayedProducts} disabled={editingLocked}
          update={next=>setLines(prev=>prev.map((x,j)=>j===i?next:x))}
          remove={()=>setLines(prev=>prev.filter((_,j)=>j!==i))}/>)}
        <div className="purchase-form-actions">
          <button type="button" className="secondary" disabled={editingLocked||lines.length>=50}
            onClick={()=>setLines(prev=>[...prev,emptyLine()])}><Plus size={16}/>{t('purchase.moreProduct')}</button>
          <button className="primary" disabled={busy||!active||lines.length===0}>
            <Save size={16}/>{t(retry.current?'purchase.retry':'purchase.saveDraft')}</button>
        </div>
      </form>
      <div className="panel purchase-list">
        <h2>{t('purchase.orders')} ({number(orders.length)})</h2>
        {orders.map(order=><button className="purchase-record purchase-record-button" type="button" key={order.id}
          disabled={busy||!!receiptRetry.current||!!returnRetry.current} onClick={()=>void run(async()=>openOrder(order.id))}>
          <span><strong>{order.supplierName}</strong><small>{order.reference||t('purchase.noReference')} · {order.status}</small></span>
          <span>{amount(order.totalMinor)}</span>
        </button>)}
        {!orders.length&&<p>{t('purchase.noDrafts')}</p>}
        {details&&<div className="purchase-details">
          <h3>{details.supplierName} — {details.status}</h3>
          <p>{t('purchase.orderTotal')}: <strong>{amount(details.totalMinor)}</strong></p>
          {details.lines.map(line=><p key={line.lineNo}>{line.lineNo}. {line.productName}: {line.packQuantity} × {line.packageLabel} ({line.orderedBaseUnits} {t('purchase.baseUnit')}; {t('purchase.received')} {line.receivedBaseUnits}; {t('purchase.due')} {(BigInt(line.orderedBaseUnits)-BigInt(line.receivedBaseUnits)).toString()}) — {amount(line.lineTotalMinor)}</p>)}
          {details.status==='DRAFT'&&<div className="purchase-form-actions">
            <button type="button" className="primary" disabled={busy||!active}
              onClick={()=>void stateChange(details.id,'confirm')}><CheckCircle2 size={16}/>{t('purchase.confirmOrder')}</button>
            <button type="button" className="secondary" disabled={busy||!active}
              onClick={()=>void stateChange(details.id,'cancel')}><XCircle size={16}/>{t('purchase.cancelDraft')}</button>
          </div>}
          {['ORDERED','PART_RECEIVED'].includes(details.status)&&<form className="purchase-form" onSubmit={e=>void receiveOrder(e)}>
            <h3>{t('purchase.goodsReceive')}</h3>
            <p className="purchase-hint">{t('purchase.goodsHelp')}</p>
            {details.lines.filter(line=>BigInt(line.receivedBaseUnits)<BigInt(line.orderedBaseUnits)).map(line=>
              <div key={line.purchaseOrderLineId} className="purchase-line">
                <label>{line.productName} · {line.packageLabel} ({t('purchase.due')} {(BigInt(line.orderedBaseUnits)-BigInt(line.receivedBaseUnits)).toString()} {t('purchase.baseUnit')})
                  <input type="number" aria-label={t('purchase.receivedPack')+' '+line.lineNo} min=".001" step=".001"
                    disabled={busy||!active||!!receiptRetry.current} placeholder={t('purchase.packPlaceholder')}
                    value={receivePacks[line.purchaseOrderLineId]||''}
                    onChange={e=>setReceivePacks(prev=>({...prev,[line.purchaseOrderLineId]:e.target.value}))}/>
                </label>
                {line.pharmacyBatchRequired===true&&!!receivePacks[line.purchaseOrderLineId]?.trim()&&<fieldset>
                  <legend>Pharmacy: Supplier GRN-এর মূল Batch পরিচয়</legend>
                  <p className="purchase-hint">মেয়াদোত্তীর্ণ বা Batch ছাড়া ওষুধের Stock Entry হবে না। এই তথ্য Original Lot হিসেবেই সংরক্ষিত হবে।</p>
                  {line.manufacturerRequired&&<label>{language==='bn'?'প্রস্তুতকারক (মূল প্যাকেট অনুযায়ী)':'Manufacturer (original package)'}
                    <input maxLength={160} minLength={2} required disabled={busy||!active||!!receiptRetry.current}
                      value={pharmacyReceipt[line.purchaseOrderLineId]?.manufacturer??''}
                      onChange={e=>setPharmacyReceipt(prev=>({...prev,[line.purchaseOrderLineId]:{
                           ...prev[line.purchaseOrderLineId],
                        batchNumber:prev[line.purchaseOrderLineId]?.batchNumber??'',
                        expiresOn:prev[line.purchaseOrderLineId]?.expiresOn??'',
                        sourceReference:prev[line.purchaseOrderLineId]?.sourceReference??'',
                        manufacturer:e.target.value
                      }}))}/>
                   </label>}
                  <label>Batch / Lot number
                    <input maxLength={80} required
                      disabled={busy||!active||!!receiptRetry.current}
                      value={pharmacyReceipt[line.purchaseOrderLineId]?.batchNumber??''}
                      onChange={e=>setPharmacyReceipt(prev=>({...prev,
                        [line.purchaseOrderLineId]:{
                           ...prev[line.purchaseOrderLineId],
                          manufacturer:prev[line.purchaseOrderLineId]?.manufacturer??'',
                          batchNumber:e.target.value,
                          expiresOn:prev[line.purchaseOrderLineId]?.expiresOn??'',
                          sourceReference:prev[line.purchaseOrderLineId]?.sourceReference??''
                        }}))}/>
                  </label>
                  <label>Expiry date
                    <input type="date" required
                      disabled={busy||!active||!!receiptRetry.current}
                      value={pharmacyReceipt[line.purchaseOrderLineId]?.expiresOn??''}
                      onChange={e=>setPharmacyReceipt(prev=>({...prev,
                        [line.purchaseOrderLineId]:{
                           ...prev[line.purchaseOrderLineId],
                          manufacturer:prev[line.purchaseOrderLineId]?.manufacturer??'',
                          batchNumber:prev[line.purchaseOrderLineId]?.batchNumber??'',
                          expiresOn:e.target.value,
                          sourceReference:prev[line.purchaseOrderLineId]?.sourceReference??''
                        }}))}/>
                  </label>
                  <label>Supplier Lot / Invoice Reference
                    <input maxLength={160} minLength={8} required
                      disabled={busy||!active||!!receiptRetry.current}
                      value={pharmacyReceipt[line.purchaseOrderLineId]?.sourceReference??''}
                      onChange={e=>setPharmacyReceipt(prev=>({...prev,
                        [line.purchaseOrderLineId]:{
                           ...prev[line.purchaseOrderLineId],
                          manufacturer:prev[line.purchaseOrderLineId]?.manufacturer??'',
                          batchNumber:prev[line.purchaseOrderLineId]?.batchNumber??'',
                          expiresOn:prev[line.purchaseOrderLineId]?.expiresOn??'',
                          sourceReference:e.target.value
                        }}))}/>
                  </label>
                </fieldset>}
                {line.serialPackRequired&&!!receivePacks[line.purchaseOrderLineId]?.trim()&&details.receiving?.packReady&&serialCapability&&<SerialPackReceiptEditor
                  value={packDrafts[line.purchaseOrderLineId]??emptySerialPackReceipt()}
                  update={v=>setPackDrafts(prev=>({...prev,[line.purchaseOrderLineId]:v}))}
                  disabled={busy||!active||!!receiptRetry.current} bn={language==='bn'}/>}
                {line.serialPackRequired&&(!details.receiving?.packReady||!serialCapability)&&<p role="alert">{language==='bn'?'সিরিয়াল প্যাক writer প্রস্তুত নয়।':'Serial pack writer unavailable.'}</p>}
                {serialCapability&&!line.serialPackRequired&&!!receivePacks[line.purchaseOrderLineId]?.trim()&&<label>{language==='bn'?'সিরিয়াল / IMEI (সিরিয়াল-ট্র্যাকড পণ্যে প্রতিটি ইউনিটের জন্য একটি)':'Serial / IMEI (one per tracked physical unit)'}
                  <textarea rows={3} maxLength={20000} aria-label={'GRN serials '+line.lineNo}
                    placeholder={language==='bn'?'প্রতি লাইনে একটি সিরিয়াল':'One serial per line'}
                    disabled={busy||!active||!!receiptRetry.current}
                    value={serialText[line.purchaseOrderLineId]||''}
                    onChange={e=>setSerialText(prev=>({...prev,[line.purchaseOrderLineId]:e.target.value}))}/>
                </label>}
              </div>)}
            {details.receiving&&<label>{language==='bn'?'প্রাপ্তির লোকেশন':'Receiving location'}
              <select aria-label="Receiving location" required disabled={busy||!active||!!receiptRetry.current} value={destination} onChange={e=>setDestination(e.target.value)}>
                <option value="">{language==='bn'?'লোকেশন বেছে নিন':'Select location'}</option>
                {details.receiving.locations.map(l=><option value={l.id} key={l.id}>{l.name} · {l.code}</option>)}
              </select></label>}
            <label>{t('purchase.receiptReference')}
              <input aria-label="Goods Receipt Reference" maxLength={100} disabled={busy||!active||!!receiptRetry.current}
                value={receiptReference} onChange={e=>setReceiptReference(e.target.value)}/>
            </label>
            <button type="submit" className="primary" disabled={busy||!active}>
              <PackageCheck size={16}/>{t(receiptRetry.current?'purchase.retry':'purchase.receiveStock')}
            </button>
            {receiptRetry.current&&<p role="status">{language==='bn'?'অনুরোধের ফল অনিশ্চিত। একই Receipt ও key দিয়ে আবার চেষ্টা করুন।':'Receipt outcome uncertain. Retry the same receipt and key.'}</p>}
            <p className="purchase-hint">{t('purchase.receiveHelp')}</p>
          </form>}
          {details.status==='RECEIVED'&&<p role="status" className="purchase-hint">{t('purchase.receivedAll')}</p>}
          {payables.length>0&&<section className="purchase-payment-list" aria-label="Supplier Payables">
            <h3>{t('purchase.payable')}</h3>
            <p className="purchase-hint">{t('purchase.payableHelp')}</p>
             {historyTruncated&&<p role="status">{language==='bn'?'সর্বশেষ ২০০০টি settlement record দেখানো হয়েছে।':'Showing the latest 2,000 settlement records.'}</p>}
            {payables.map(payable=><div className="purchase-payment-record" key={payable.payableId}>
              <p>{t('purchase.invoice')}: {amount(payable.originalMinor)} · {t('purchase.paid')}: {amount(payable.paidMinor)} ·
                {t('purchase.returnCredit')}: {amount(payable.creditedMinor)} ·
                <strong> {t('purchase.supplierDue')}: {amount(payable.dueMinor)}</strong></p>
              <p>{t('purchase.apOffset')}: <strong>{amount(payable.apOffsetMinor)}</strong> ·
                {t('purchase.refundDue')}: <strong>{amount(payable.refundDueMinor)}</strong> ·
                {t('purchase.refundReceived')}: {amount(payable.refundReceivedMinor)}</p>
              <p className="purchase-hint">{t('purchase.creditDisclaimer')}</p>
              {BigInt(payable.dueMinor)>0n&&<form onSubmit={e=>void recordSupplierPayment(e,payable)}>
                <label>{t('purchase.paidAmount')}
                  <input aria-label={'Supplier Payment Amount '+payable.payableId} type="number" min=".01" step=".01"
                    disabled={busy||!active||!!paymentRetry.current} required
                    value={paymentAmounts[payable.payableId]||''}
                    onChange={e=>setPaymentAmounts(prev=>({...prev,[payable.payableId]:e.target.value}))}/>
                </label>
                <label>{t('purchase.paymentMethod')}
                  <select aria-label="Supplier Payment Method" disabled={busy||!active||!!paymentRetry.current}
                    value={paymentMethod} onChange={e=>{setPaymentMethod(e.target.value as typeof paymentMethod);setPaymentShift('');}}>
                    <option value="CASH">{t('purchase.cash')}</option><option value="MANUAL_MOBILE">{t('purchase.manualMobile')}</option>
                    <option value="MANUAL_BANK">{t('purchase.manualBank')}</option>
                  </select>
                </label>
                {noncashBranchEnabled&&paymentMethod!=='CASH'&&<label>{language==='bn'?'পেমেন্ট রেকর্ডের শাখা':'Payment recording branch'}
                  <select aria-label="Supplier payment recording branch" required disabled={busy||!active||!!paymentRetry.current} value={paymentBranch} onChange={e=>setPaymentBranch(e.target.value)}>
                    <option value="">{language==='bn'?'শাখা নির্বাচন করুন':'Select branch'}</option>{noncashBranches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
                  </select></label>}
                {cashSettlementEnabled&&paymentMethod==='CASH'&&<label>{language==='bn'?'প্রকৃত নগদ প্রদান (ড্রয়ার)':'Actual cash payment (drawer)'}
                   <select aria-label="Supplier payment cash shift" disabled={busy||!active||!!paymentRetry.current} value={paymentShift} onChange={e=>setPaymentShift(e.target.value)}>
                     <option value="">{language==='bn'?'শুধু রেকর্ড — ড্রয়ার পরিবর্তন নয়':'Record only — no drawer change'}</option>
                     {cashShifts.map(s=><option key={s.id} value={s.id}>{s.branchName} · {s.cashierName}</option>)}
                   </select>
                   {paymentShift&&<small>{language==='bn'?'সংরক্ষণ করলে নির্বাচিত ড্রয়ার থেকে প্রকৃত টাকা প্রদানের নিশ্চয়তা দেওয়া হবে।':'Saving confirms physical cash paid from the selected drawer.'}</small>}
                 </label>}
                 <label>{t('purchase.referenceOptional')}
                  <input aria-label="Supplier Payment Reference" maxLength={120}
                    disabled={busy||!active||!!paymentRetry.current}
                    value={paymentReference} onChange={e=>setPaymentReference(e.target.value)}/>
                </label>
                <button type="submit" className="primary" disabled={busy||!active}>
                  {t(paymentRetry.current?'purchase.retry':'purchase.paymentButton')}
                </button>
              </form>}
              {BigInt(payable.dueMinor)===0n&&<p role="status">{t('purchase.settled')}</p>}
               {!!payable.settlementHistory?.length&&<details className="purchase-supplier-return">
                 <summary>{language==='bn'?'পেমেন্ট ও রিফান্ড রসিদ':'Payment and refund receipts'} ({payable.settlementHistory.length})</summary>
                 {payable.settlementHistory.map(e=><div key={e.sourceId} className="purchase-payment-record">
                   <p><strong>{e.kind==='PAYMENT'?(language==='bn'?'প্রদান':'Payment'):(language==='bn'?'ফেরত গ্রহণ':'Refund receipt')} · {amount(e.amountMinor)}</strong> · {e.method}</p>
                   <p className="purchase-hint">{new Date(e.eventAt).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})} · {e.reference??'—'} · {e.sourceId}</p>
                   {!e.drawerEventId&&e.branchId&&<p>{language==='bn'?'রেকর্ডের শাখা':'Recording branch'}: {noncashBranches.find(b=>b.id===e.branchId)?.name??e.branchId}</p>}
                    {e.drawerEventId?<p>{language==='bn'?'ড্রয়ার নিশ্চিত':'Drawer confirmed'} · {e.drawerEventId} · {language==='bn'?'শাখা':'Branch'} {e.branchId} · {language==='bn'?'ক্যাশিয়ার':'Cashier'} {e.cashierUserId} · {language==='bn'?'শিফট':'Shift'} {e.shiftId} · {language==='bn'?'নিশ্চিতকারী':'Confirmed by'} {e.actorUserId} · {e.settledAt&&new Date(e.settledAt).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</p>:<p className="purchase-hint">{language==='bn'?'শুধু রেকর্ড; ব্যাংক বা ড্রয়ার settlement যাচাই করা হয়নি।':'Recorded only; no verified bank or drawer settlement.'}</p>}
                 </div>)}
               </details>}
              {payable.lines.map(line=>{
                const left=BigInt(line.receivedBaseUnits)-BigInt(line.returnedBaseUnits);
                return <details className="purchase-supplier-return" key={line.receiptLineId}>
                  <summary>{t('purchase.returnTitle')}: {line.productName} ·
                    {t('purchase.received')} {baseUnitsToQuantity(Number(line.receivedBaseUnits),line.saleUnitCode)} {UNIT_LABEL[line.saleUnitCode]} ·
                    {t('purchase.returned')} {baseUnitsToQuantity(Number(line.returnedBaseUnits),line.saleUnitCode)} {UNIT_LABEL[line.saleUnitCode]}
                  </summary>
                  {left>0n?<form onSubmit={event=>void recordSupplierReturn(event,payable,line)}>
                    <p className="purchase-hint">{t('purchase.returnEligible')}: {baseUnitsToQuantity(Number(left),line.saleUnitCode)} {UNIT_LABEL[line.saleUnitCode]}. {t('purchase.returnPhysical')}</p>
                    {line.pharmacyReturnLocation&&<p className="purchase-hint">{language==='bn'?'বর্তমান যাচাইকৃত ব্যাচ লোকেশন':'Current verified batch location'}: {line.pharmacyReturnLocation.name} · {line.pharmacyReturnLocation.availableBaseUnits} base units</p>}
                     <label>{t('purchase.returnQty')} ({UNIT_LABEL[line.saleUnitCode]})
                      <input aria-label={'Supplier Return Quantity '+line.receiptLineId} type="number" step=".001" min=".001"
                        required disabled={busy||!active||!!returnRetry.current}
                        value={returnQuantity[line.receiptLineId]||''}
                        onChange={e=>setReturnQuantity(previous=>({...previous,[line.receiptLineId]:e.target.value}))}/>
                    </label>
                    {!!line.damagedReturnLocations?.length&&import.meta.env.VITE_G16_BRANCH_UI_ENABLED==='true'&&<>
                      <label>{language==='bn'?'ক্ষতিগ্রস্ত পণ্যের বর্তমান উৎস':'Damaged goods source'}<select aria-label={'Damaged supplier return location '+line.receiptLineId} disabled={busy||!active||!!returnRetry.current} value={supplierDamageLocation[line.receiptLineId]??''} onChange={e=>setSupplierDamageLocation(s=>({...s,[line.receiptLineId]:e.target.value}))}><option value="">{language==='bn'?'যাচাইকৃত স্বাভাবিক উৎস (সাধারণ রিটার্ন)':'Verified normal source (normal return)'}</option>{line.damagedReturnLocations.map(loc=><option key={loc.id} value={loc.id}>{loc.name}</option>)}</select></label>
                      {supplierDamageLocation[line.receiptLineId]&&<label>{language==='bn'?'ক্ষতি ও সাপ্লায়ারকে হস্তান্তরের প্রমাণ':'Physical damage and supplier handover evidence'}<textarea required minLength={12} maxLength={400} aria-label={'Damage inspection evidence '+line.receiptLineId} disabled={busy||!active||!!returnRetry.current} value={supplierDamageEvidence[line.receiptLineId]??''} onChange={e=>setSupplierDamageEvidence(s=>({...s,[line.receiptLineId]:e.target.value}))}/></label>}
                    </>}
                    {line.serialTracked&&import.meta.env.VITE_G16_BRANCH_UI_ENABLED==='true'&&<label>{supplierDamageLocation[line.receiptLineId]?(language==='bn'?'সম্পূর্ণ ক্ষতিগ্রস্ত সিল করা প্যাকের ID স্ক্যান করুন':'Scan complete damaged sealed pack IDs'):(language==='bn'?'অক্ষত Box / Carton-এর আসল ID স্ক্যান করুন (এক লাইনে একটি)':'Scan intact original Box / Carton IDs (one per line)')}<textarea aria-label={'Supplier return packs '+line.receiptLineId} disabled={busy||!active||!!returnRetry.current} value={supplierReturnPacks[line.receiptLineId]??''} onChange={e=>setSupplierReturnPacks(previous=>({...previous,[line.receiptLineId]:e.target.value}))}/></label>}
                    {line.serialTracked&&<label>Exact loose serial / IMEI (এক লাইনে একটি)<textarea aria-label={'Supplier return serials '+line.receiptLineId} required={!supplierReturnPacks[line.receiptLineId]?.trim()} disabled={busy||!active||!!returnRetry.current}
                      value={supplierReturnSerials[line.receiptLineId]??''} onChange={e=>setSupplierReturnSerials(previous=>({...previous,[line.receiptLineId]:e.target.value}))}/></label>}
                    <label>{t('purchase.returnReason')}
                      <input aria-label={'Supplier Return Reason '+line.receiptLineId} minLength={5} maxLength={300}
                        required disabled={busy||!active||!!returnRetry.current}
                        value={returnReason[line.receiptLineId]||''}
                        onChange={e=>setReturnReason(previous=>({...previous,[line.receiptLineId]:e.target.value}))}/>
                    </label>
                    <label>{t('purchase.returnReference')}
                      <input aria-label={'Supplier Return Reference '+line.receiptLineId} maxLength={120}
                        disabled={busy||!active||!!returnRetry.current}
                        value={returnReference[line.receiptLineId]||''}
                        onChange={e=>setReturnReference(previous=>({...previous,[line.receiptLineId]:e.target.value}))}/>
                    </label>
                    <button type="submit" className="secondary" disabled={busy||!active||Boolean(returnRetry.current&&(returnRetry.current.payableId!==payable.payableId||returnRetry.current.body.purchaseReceiptLineId!==line.receiptLineId))}>
                      {t(returnRetry.current?'purchase.retry':'purchase.returnRecord')}
                    </button>
                    {returnRetry.current?.payableId===payable.payableId&&returnRetry.current.body.purchaseReceiptLineId===line.receiptLineId&&<p role="status">{language==='bn'?'রিটার্নের ফল অনিশ্চিত। একই অনুরোধ ও key দিয়ে আবার চেষ্টা করুন।':'Return outcome uncertain. Retry the same request and key.'}</p>}
                    <p className="purchase-hint">{t('purchase.returnHelp')}</p>
                  </form>:<p>{t('purchase.returnAll')}</p>}
                </details>;
              })}
              {payable.returns?.map(item=><details className="purchase-supplier-return supplier-credit-evidence" key={item.returnId}>
                <summary>{t('purchase.return')} #{item.returnId.slice(0,8)} · {t('purchase.apOffset')} {amount(item.apOffsetMinor)} ·
                  {t('purchase.refundClaim')} {amount(item.refundReceivableMinor)}</summary>
                <p className="purchase-hint">{t('purchase.immutableId')}: {item.returnId} · {t('purchase.recorded')}: {new Date(item.returnedAt).toLocaleString(language==='bn'?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</p>
                <p>{t('purchase.creditNote')}: <strong>{t(item.creditNoteStatus==='AWAITING_NOTE'?'purchase.awaiting':item.creditNoteStatus==='ACKNOWLEDGED'?'purchase.ack':item.creditNoteStatus==='DISPUTED'?'purchase.disputed':'purchase.voided')}</strong>
                  {item.creditNoteReference?' · '+item.creditNoteReference:''}</p>
                <form onSubmit={e=>void recordSupplierCreditNote(e,item)}>
                  <label>{t('purchase.noteReference')}
                    <input aria-label={'Supplier Credit Note Reference '+item.returnId} required maxLength={120}
                      disabled={busy||!active||!!noteRetry.current} value={noteReferences[item.returnId]||''}
                      onChange={e=>setNoteReferences(prev=>({...prev,[item.returnId]:e.target.value}))}/>
                  </label>
                  <label>{t('purchase.noteStatus')}
                    <select aria-label={'Supplier Credit Note Status '+item.returnId}
                      disabled={busy||!active||!!noteRetry.current}
                      value={noteStatuses[item.returnId]??'ACKNOWLEDGED'}
                      onChange={e=>setNoteStatuses(prev=>({...prev,[item.returnId]:e.target.value as SupplierCreditNotePayload['status']}))}>
                      <option value="ACKNOWLEDGED">{t('purchase.noteAck')}</option>
                      <option value="DISPUTED">{t('purchase.noteDisputed')}</option>
                      <option value="VOIDED">{t('purchase.noteVoid')}</option>
                    </select>
                  </label>
                  <button className="secondary" disabled={busy||!active}>
                    {t(noteRetry.current?'purchase.retry':'purchase.noteRecord')}
                  </button>
                </form>
                {item.receivableId&&<div>
                  <p>{t('purchase.refundDue')}: {amount(item.refundReceivableMinor)} ·
                    {t('purchase.refundReceived')}: {amount(item.refundReceivedMinor)} ·
                    <strong>{t('purchase.refundStillDue')}: {amount(item.refundDueMinor)}</strong></p>
                  {BigInt(item.refundDueMinor)>0n&&<form onSubmit={e=>void recordSupplierRefund(e,item)}>
                    <label>{t('purchase.refundAmount')}
                      <input aria-label={'Supplier Refund Amount '+item.receivableId} type="number" min=".01" step=".01"
                        required disabled={busy||!active||!!refundRetry.current}
                        value={refundAmounts[item.receivableId]||''}
                        onChange={e=>setRefundAmounts(prev=>({...prev,[item.receivableId!]:e.target.value}))}/>
                    </label>
                    <label>{t('purchase.refundMethod')}
                      <select aria-label={'Supplier Refund Method '+item.receivableId}
                        value={refundMethod} disabled={busy||!active||!!refundRetry.current}
                        onChange={e=>{setRefundMethod(e.target.value as SupplierRefundReceiptPayload['method']);setRefundShift('');}}>
                        <option value="CASH">{t('purchase.manualCash')}</option>
                        <option value="MANUAL_BANK">{t('purchase.manualBank')}</option>
                        <option value="MANUAL_MOBILE">{t('purchase.manualMobile')}</option>
                      </select>
                    </label>
                    {noncashBranchEnabled&&refundMethod!=='CASH'&&<label>{language==='bn'?'ফেরত রেকর্ডের শাখা':'Refund recording branch'}
                      <select aria-label="Supplier refund recording branch" required disabled={busy||!active||!!refundRetry.current} value={refundBranch} onChange={e=>setRefundBranch(e.target.value)}>
                        <option value="">{language==='bn'?'শাখা নির্বাচন করুন':'Select branch'}</option>{noncashBranches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
                      </select></label>}
                    {cashSettlementEnabled&&refundMethod==='CASH'&&<label>{language==='bn'?'প্রকৃত নগদ ফেরত গ্রহণ (ড্রয়ার)':'Actual cash refund received (drawer)'}
                       <select aria-label="Supplier refund cash shift" disabled={busy||!active||!!refundRetry.current} value={refundShift} onChange={e=>setRefundShift(e.target.value)}>
                         <option value="">{language==='bn'?'শুধু রেকর্ড — ড্রয়ার পরিবর্তন নয়':'Record only — no drawer change'}</option>
                         {cashShifts.map(s=><option key={s.id} value={s.id}>{s.branchName} · {s.cashierName}</option>)}
                       </select>
                       {refundShift&&<small>{language==='bn'?'সংরক্ষণ করলে নির্বাচিত ড্রয়ারে প্রকৃত টাকা গ্রহণের নিশ্চয়তা দেওয়া হবে।':'Saving confirms physical cash received into the selected drawer.'}</small>}
                     </label>}
                     <label>{t('purchase.refundReference')}
                      <input aria-label={'Supplier Refund Reference '+item.receivableId} required maxLength={120}
                        disabled={busy||!active||!!refundRetry.current}
                        value={refundReferences[item.receivableId]||''}
                        onChange={e=>setRefundReferences(prev=>({...prev,[item.receivableId!]:e.target.value}))}/>
                    </label>
                    <button className="secondary" disabled={busy||!active}>
                      {t(refundRetry.current?'purchase.retry':'purchase.refundRecord')}
                    </button>
                    {!refundShift&&<p className="purchase-hint">{t('purchase.refundManualHelp')}</p>}
                  </form>}
                </div>}
              </details>)}
            </div>)}
          </section>}
        </div>}
      </div>
    </div>}
  </section>;
}
