import React,{useEffect,useRef,useState} from 'react';
import {CheckCircle2,ChevronDown,Printer,X} from 'lucide-react';
import {formatBDT,takaToMinor} from '../src/money.js';
import type {CreateTrackedOrderInput,OrderHandoverMethod,OrderPaymentMethod} from '../shared/order-delivery-contract.js';
import {buildTrackedDraft,createTrackedOrder,dhakaDate,newOrderKey,getSavedOrderPaper,OrderRequestError,type CreateOrderReply} from './order-delivery-api.js';
import {TrackedOrderPrint} from './TrackedOrderPrint.js';
import {SerialSelection} from './SerialSelection.js';
import {selectedSellingUnit,type SellingUnitProduct} from './commerce/selling-unit-presentation.js';
import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
const serialUiEnabled=commerceDeploymentEnabled('SERIAL_TRACKING','web',import.meta.env);

import type {PrintPaper} from '../shared/print-profile-contract.js';
import './tracked-orders.css';
import {CustomerPicker} from './CustomerPicker.js';
import type {CustomerDraft} from './customer-api.js';
import {useLanguage} from './i18n.js';
import {ShowroomEmiSetup,ShowroomEmiTermsFields} from './ShowroomEmiSetup.js';
import {validateEmiTerms,type EmiTerms} from './showroom-emi-api.js';

export type TrackedCheckoutRow={id:string;description:string;quantity:string;price:string;productId?:string;sellingUnitId?:string;priceTier?:'RETAIL'|'WHOLESALE';sellingUnitQuoteVerified?:boolean;bundleRecipeId?:string;bundleRecipeVersion?:string;bundleQuantity?:string;bundleQuoteVerified?:boolean;scaleBarcode?:string;scaleQuoteVerified?:boolean;serialNumbers?:string[];physicalPackIds?:string[]};
function serialFactorForRow(row:TrackedCheckoutRow,products:SellingUnitProduct[]):string{
  if(!row.sellingUnitId)return '1';
  const product=products.find(p=>p.id===row.productId);
  return product?(selectedSellingUnit(product,row.sellingUnitId)?.baseUnitsPerUnit??'0'):'0';
}
export function TrackedCheckout({shopId,shopName,rows,products,totalMinor,discount,method,onClose,onSaved,onViewOrders,owner,initialCustomer,emiEnabled=false,g16Source}:{
  shopId:string;shopName:string;rows:TrackedCheckoutRow[];products:SellingUnitProduct[];totalMinor:number;discount?:CreateTrackedOrderInput['discount'];
  method:OrderPaymentMethod;owner:boolean;initialCustomer:CustomerDraft;emiEnabled?:boolean;
  g16Source?:{sourceLocationId:string;branchId:string;shift?:{id:string;branchId:string}|null;locations?:{id:string;name:string;branchId?:string;branchName?:string}[];crossBranchOrderReady?:boolean;splitOrderReady?:boolean;allRemoteIssueReady?:boolean;reservationExpiryReady?:boolean;reservationAutoExpiryReady?:boolean};
  onClose:()=>void;onSaved:()=>void;onViewOrders:()=>void
}){
  const {t,language}=useLanguage();
  const [customer,setCustomer]=useState<CustomerDraft>(initialCustomer);
  const [payment,setPayment]=useState<'FULL'|'DUE'|'EMI'>('FULL');
  const [partial,setPartial]=useState('');
  const [emiTerms,setEmiTerms]=useState<EmiTerms>({frequency:'MONTHLY',installmentCount:6,firstDueOn:''});
  const [delivery,setDelivery]=useState<OrderHandoverMethod>('TAKE_NOW');
  const [expectedDate,setExpectedDate]=useState('');
  const [reservationExpiresOn,setReservationExpiresOn]=useState('');
  const [autoReleaseReservation,setAutoReleaseReservation]=useState(false);
  const [paymentDueDate,setPaymentDueDate]=useState('');
  const [deliveryNote,setDeliveryNote]=useState('');
  const [serviceIds,setServiceIds]=useState<Set<string>>(()=>new Set());
  const [serialByRow,setSerialByRow]=useState<Record<string,string[]>>(()=>Object.fromEntries(rows.map(row=>[row.id,row.serialNumbers??[]])));
  const [packByRow,setPackByRow]=useState<Record<string,string[]>>(()=>Object.fromEntries(rows.map(row=>[row.id,row.physicalPackIds??[]])));
  const packUnit=(row:TrackedCheckoutRow)=>{
    const product=products.find(p=>p.id===row.productId);
    const unit=product&&row.sellingUnitId?selectedSellingUnit(product,row.sellingUnitId):undefined;
    return g16Source&&unit&&['BOX','CARTON'].includes(unit.code)?unit.id:undefined;
  };
  const [lineLocations,setLineLocations]=useState<Record<string,string>>({});
  const [splits,setSplits]=useState<Record<string,{sourceLocationId:string;quantity:string}[]>>({});
  const splitActive=Object.keys(splits).length>0;
  const splitEligible=Boolean(g16Source?.splitOrderReady&&owner&&delivery!=='TAKE_NOW'&&
    rows.every(r=>r.productId&&!r.sellingUnitId&&!r.bundleRecipeId&&!r.scaleBarcode&&!r.serialNumbers?.length&&!r.physicalPackIds?.length&&/^[1-9][0-9]*$/.test(r.quantity)));
  function changeSplit(rowId:string,index:number,patch:Partial<{sourceLocationId:string;quantity:string}>){
    setSplits(old=>({...old,[rowId]:old[rowId].map((a,i)=>i===index?{...a,...patch}:a)}));
  }
  function toggleSplit(row:TrackedCheckoutRow){
    setSplits(old=>{
      const next={...old};
      if(next[row.id])delete next[row.id];
      else{
        const first=lineLocations[row.id]??g16Source!.sourceLocationId;
        const second=allowedLocations.find(l=>l.id!==first)?.id??'';
        next[row.id]=[{sourceLocationId:first,quantity:String(Number(row.quantity)-1)},{sourceLocationId:second,quantity:'1'}];
      }
      return next;
    });
  }
  const allowedLocations=(g16Source?.locations??[]).filter(l=>!l.branchId||l.branchId===g16Source?.branchId||
    owner&&g16Source?.crossBranchOrderReady&&delivery!=='TAKE_NOW');
  const hasRemoteLocation=rows.some(row=>g16Source?.locations?.some(l=>l.id===lineLocations[row.id]&&l.branchId&&l.branchId!==g16Source.branchId));
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [created,setCreated]=useState<CreateOrderReply|null>(null);
  const [paper,setPaper]=useState<PrintPaper>('POS80');
  useEffect(()=>{let active=true;
    void getSavedOrderPaper(shopId).then(value=>{if(active)setPaper(value);}).catch(()=>{});
    return ()=>{active=false;};
  },[shopId]);
  const attempt=useRef<{key:string;body:CreateTrackedOrderInput}|null>(null);
  const locked=busy||!!attempt.current;
  const today=dhakaDate();
  const paidPreview=payment==='FULL'?totalMinor:(()=>{try{return partial.trim()?takaToMinor(partial):0;}catch{return 0;}})();
  const paymentNames={FULL:t('checkout.full'),DUE:language==='bn'?'বাকি বিক্রি':'Due sale',
    EMI:language==='bn'?'কিস্তিতে বিক্রি':'Installment sale'};
  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(busy||created)return;
    setBusy(true);setError('');
    try{
      if(!attempt.current){
        if(splitActive&&(!splitEligible||rows.some(r=>splits[r.id]?.some(a=>!allowedLocations.some(l=>l.id===a.sourceLocationId)||!/^[1-9][0-9]*$/.test(a.quantity))||
          (splits[r.id]&&(new Set(splits[r.id].map(a=>a.sourceLocationId)).size!==splits[r.id].length||splits[r.id].reduce((n,a)=>n+Number(a.quantity),0)!==Number(r.quantity))))))
          throw Error(language==='bn'?'লোকেশনভিত্তিক পরিমাণের যোগফল ও অনন্য লোকেশন যাচাই করুন।':'Verify exact total quantity and distinct locations for each split.');
        if(g16Source&&rows.some(row=>!splits[row.id]&&lineLocations[row.id]&&lineLocations[row.id]!==g16Source.sourceLocationId&&!allowedLocations.some(l=>l.id===lineLocations[row.id])))
          throw Error(language==='bn'?'নির্বাচিত লোকেশন এই ডেলিভারি পদ্ধতিতে অনুমোদিত নয়।':'Selected source is not allowed for this delivery method.');
        if(!g16Source?.allRemoteIssueReady&&(hasRemoteLocation||splitActive)&&!rows.some(row=>splits[row.id]?
          splits[row.id].some(a=>g16Source?.locations?.some(l=>l.id===a.sourceLocationId&&l.branchId===g16Source.branchId)):
          !lineLocations[row.id]||g16Source?.locations?.some(l=>l.id===lineLocations[row.id]&&l.branchId===g16Source.branchId)))
          throw Error(language==='bn'?'বিলের মূল শাখা থেকে অন্তত একটি লাইন রাখতে হবে।':'At least one line must use the issuing branch.');
        if(rows.some(row=>row.sellingUnitId&&row.sellingUnitQuoteVerified!==true)||
           rows.some(row=>row.bundleRecipeId&&row.bundleQuoteVerified!==true)||
           rows.some(row=>row.scaleBarcode&&row.scaleQuoteVerified!==true))
          throw Error('নির্বাচিত ইউনিট বা Bundle-এর দাম সার্ভারে পুনরায় যাচাই করুন।');
        if(payment==='EMI'&&(!owner||!emiEnabled))
          throw Error('Installment setup is not enabled for this shop.');
        if(payment==='EMI'&&validateEmiTerms(emiTerms))
          throw Error(language==='bn'?'কিস্তির সংখ্যা ও প্রথম তারিখ ঠিক করুন।':'Enter a valid count and first due date.');
        const downMinor=payment==='FULL'?0:(partial.trim()?takaToMinor(partial):0);
        if(!Number.isSafeInteger(downMinor)||downMinor<0)
          throw Error(language==='bn'?'অগ্রিমের পরিমাণ সঠিক নয়।':'Invalid down payment.');
        if(payment!=='FULL'&&downMinor>=totalMinor)
          throw Error(language==='bn'?'অগ্রিম অবশ্যই মোট বিলের চেয়ে কম হবে।':'Down payment must be less than the invoice total.');
        const lines=rows.map(row=>({
          description:row.description.trim(),quantity:row.quantity,unitPriceMinor:takaToMinor(row.price),
          ...(row.productId?{productId:row.productId,...(packUnit(row)?(packByRow[row.id]?.length?{physicalPackIds:packByRow[row.id]}:{}):(serialByRow[row.id]?.length?{serialNumbers:serialByRow[row.id]}:{}))}:{}),
          ...(row.sellingUnitId?{sellingUnitId:row.sellingUnitId,sellingPriceMode:row.priceTier??'RETAIL'}:{}),
          ...(row.bundleRecipeId?{bundleRecipeId:row.bundleRecipeId,
            bundleRecipeVersion:row.bundleRecipeVersion,bundleQuantity:row.bundleQuantity}:{}),
          ...(row.scaleBarcode?{scaleBarcode:row.scaleBarcode}:{}),
          requiresDelivery:row.bundleRecipeId?true:!serviceIds.has(row.id)
        }));
        const body=buildTrackedDraft({
          customerName:customer.name,customerPhone:customer.phone,customerAddress:customer.address,customerId:customer.id,lines,
          payment:payment==='FULL'?'FULL':downMinor>0?'PARTIAL':'NONE',partialMinor:downMinor,
          method,delivery,expectedDate,paymentDueDate,deliveryNote,totalMinor,discount,g16Source,
          reservationExpiresOn:owner&&g16Source?.reservationExpiryReady&&payment==='DUE'&&downMinor===0&&delivery!=='TAKE_NOW'?reservationExpiresOn||undefined:undefined,
          autoReleaseReservation:owner&&g16Source?.reservationAutoExpiryReady&&payment==='DUE'&&downMinor===0&&delivery!=='TAKE_NOW'&&reservationExpiresOn&&autoReleaseReservation?true:undefined,
          lineSources:g16Source?rows.flatMap((row,i)=>!splits[row.id]&&lineLocations[row.id]&&lineLocations[row.id]!==g16Source.sourceLocationId?
            [{lineNo:i+1,sourceLocationId:lineLocations[row.id]}]:[]):undefined,
          lineAllocations:g16Source?rows.flatMap((row,i)=>splits[row.id]?[{lineNo:i+1,allocations:splits[row.id]}]:[]):undefined
        },today);
        attempt.current={key:newOrderKey(),body};
      }
      const result=await createTrackedOrder(shopId,attempt.current.body,attempt.current.key);
      setCreated(result);
      onSaved();
    }catch(e){
      if(e instanceof OrderRequestError&&e.status>=400&&e.status<500)attempt.current=null;
      setError((e as Error).message+(attempt.current?t('checkout.retryMessage'):''));
    }finally{setBusy(false);}
  }
  return <>
    <div className="modal-wrap tracked-modal-wrap" role="dialog" aria-modal="true" aria-label={t('checkout.title')}>
      <section className="modal tracked-checkout-modal">
        <header className="tracked-header">
          <div><small>{t('checkout.eyebrow')}</small><h2>{t(created?'checkout.success':'checkout.title')}</h2><p>{t('checkout.description')}</p></div>
          <button type="button" className="icon-btn" disabled={busy||Boolean(attempt.current&&!created)} aria-label={t('common.close')} onClick={onClose}><X size={20}/></button>
        </header>
        {created?<div className="tracked-complete">
          <CheckCircle2 size={44} color="#15803d"/>
          <h3>{t('checkout.memoNo')} {created.order.invoiceNumber}</h3>
          <div className="tracked-summary-grid">
            <span>{t('orders.total')}: <b>{formatBDT(created.order.totalMinor)}</b></span>
            <span>{t('checkout.received')}: <b>{formatBDT(created.order.receivedMinor)}</b></span>
            <span>{t('orders.due')}: <b>{formatBDT(created.order.dueMinor)}</b></span>
            <span>{t('orders.delivery')}: <b>{t(created.order.deliveryStatus==='DELIVERED'?'checkout.delivered':created.order.deliveryStatus==='NOT_REQUIRED'?'checkout.notRequired':'checkout.pending')}</b></span>
          </div>
          {payment==='EMI'&&owner&&created.order.dueMinor>0&&
            <ShowroomEmiSetup shopId={shopId} invoiceId={created.order.invoiceId} initialTerms={emiTerms}/>}
          <div className="tracked-actions">
            <span className="tracked-saved-print-profile">{t('orders.paper')}: {paper}</span>
            <button type="button" className="primary" onClick={()=>window.print()}><Printer size={16}/>{t('checkout.print')}</button>
            {owner&&<button type="button" className="secondary" onClick={()=>{onClose();onViewOrders();}}>{t('checkout.viewOrders')}</button>}
            <button type="button" className="secondary" onClick={onClose}>{t('common.next')}</button>
          </div>
        </div>:<form className="tracked-checkout-form" onSubmit={submit}>
          <div className="tracked-order-mini"><span>{t('checkout.productCount')} {rows.length}</span><strong>{t('orders.total')} {formatBDT(totalMinor)}</strong></div>
          <CustomerPicker shopId={shopId} value={customer} onChange={setCustomer} disabled={locked}/>
          {g16Source&&allowedLocations.length>1&&
            !rows.some(row=>!row.productId||row.bundleRecipeId||row.scaleBarcode||row.serialNumbers?.length)&&
            <details className="tracked-optional"><summary>{language==='bn'?'লাইনভিত্তিক স্টক লোকেশন (সাধারণ PCS)':'Per-line stock shelf (ordinary PCS)'}</summary>
              {g16Source.allRemoteIssueReady&&<p className="tracked-field-note">{language==='bn'?'বিলের মূল শাখা অপরিবর্তিত থাকবে। সব পণ্য অন্য অনুমোদিত শাখা থেকেও সরবরাহ করা যাবে।':'The issuing branch remains unchanged. All items may be supplied from other authorized branches.'}</p>}
              {g16Source.crossBranchOrderReady&&<p className="tracked-field-note">{language==='bn'?'পরবর্তী পিকআপ বা ডেলিভারিতে ভিন্ন শাখার লোকেশন নির্বাচন করুন। প্রতিটি শাখা আলাদাভাবে হস্তান্তর করতে হবে।':'Select another branch for later pickup or delivery. Handover is recorded separately at each branch.'}</p>}
              {rows.map(row=><div key={row.id}><label>{row.description}<select disabled={locked||!!splits[row.id]}
                value={lineLocations[row.id]??g16Source.sourceLocationId} onChange={e=>{
                  setLineLocations(old=>({...old,[row.id]:e.target.value}));
                  setSerialByRow(old=>({...old,[row.id]:[]}));
                }}>{allowedLocations.map(l=><option key={l.id} value={l.id}>{l.branchName?l.branchName+' — ':''}{l.name}</option>)}</select></label>
                {(splits[row.id]||splitEligible&&Number(row.quantity)>1)&&<label><input type="checkbox" disabled={locked} checked={!!splits[row.id]} onChange={()=>toggleSplit(row)}/>{language==='bn'?'একাধিক লোকেশনে পরিমাণ ভাগ করুন':'Split quantity across locations'}</label>}
                {splits[row.id]?.map((a,i)=><div key={i} className="tracked-fields two">
                  <label>{language==='bn'?'লোকেশন':'Location'}<select disabled={locked} value={a.sourceLocationId} onChange={e=>changeSplit(row.id,i,{sourceLocationId:e.target.value})}>
                    <option value="">{language==='bn'?'নির্বাচন করুন':'Select location'}</option>{allowedLocations.map(l=><option key={l.id} value={l.id}>{l.branchName?l.branchName+' — ':''}{l.name}</option>)}</select></label>
                  <label>{language==='bn'?'পরিমাণ':'Quantity'}<input type="number" min="1" step="1" disabled={locked} value={a.quantity} onChange={e=>changeSplit(row.id,i,{quantity:e.target.value})}/></label>
                  {splits[row.id].length>2&&<button type="button" disabled={locked} onClick={()=>setSplits(v=>({...v,[row.id]:v[row.id].filter((_,j)=>j!==i)}))}>{language==='bn'?'বাদ দিন':'Remove'}</button>}
                </div>)}
                {splits[row.id]&&splits[row.id].length<Math.min(allowedLocations.length,Number(row.quantity))&&<button type="button" disabled={locked} onClick={()=>setSplits(v=>({...v,[row.id]:[...v[row.id],{sourceLocationId:'',quantity:'1'}]}))}>{language==='bn'?'আরেকটি লোকেশন':'Add location'}</button>}
              </div>)}
            </details>}
          {serialUiEnabled&&rows.filter(row=>row.productId).map(row=><SerialSelection key={row.id}
            shopId={shopId} productId={row.productId!} sourceLocationId={lineLocations[row.id]??g16Source?.sourceLocationId} quantity={row.quantity} sellingFactor={serialFactorForRow(row,products)}
            packSellingUnitId={packUnit(row)} value={packUnit(row)?packByRow[row.id]??[]:serialByRow[row.id]??[]} disabled={locked}
            label={row.description+(packUnit(row)?' · Sealed pack':' · Serial / IMEI')}
            onChange={serials=>packUnit(row)?setPackByRow(prev=>({...prev,[row.id]:serials})):setSerialByRow(prev=>({...prev,[row.id]:serials}))}/>)}
          <div className="tracked-fields two">
            <fieldset>
              <legend>{t('checkout.paymentQuestion')}</legend>
              <div className="tracked-choice-row">{(['FULL','DUE',...(owner&&emiEnabled?['EMI'] as const:[])] as const).map(choice=>
                <label key={choice} className={payment===choice?'chosen':''}><input type="radio" name="tracked-payment" disabled={locked} checked={payment===choice} onChange={()=>setPayment(choice)}/>{paymentNames[choice]}</label>)}</div>
              {payment!=='FULL'&&<label className="tracked-extra-label">{language==='bn'?(payment==='EMI'?'অগ্রিম':'অগ্রিম (ঐচ্ছিক)'):(payment==='EMI'?'Down payment':'Advance (optional)')}<input type="number" inputMode="decimal" min="0" step=".01" disabled={locked} placeholder="0.00" value={partial} onChange={e=>setPartial(e.target.value)}/></label>}
              {payment==='EMI'&&owner&&<>
                <ShowroomEmiTermsFields value={emiTerms} onChange={setEmiTerms} disabled={locked}/>
                <p className="tracked-field-note">{language==='bn'
                  ?'বিল সেভ হলে সার্ভার থেকে শিডিউল প্রিভিউ করে EMI নিশ্চিত করুন। EMI নিশ্চিত না হলেও বিল ও বকেয়া সংরক্ষিত থাকবে।'
                  :'After the invoice is saved, preview and confirm EMI from the server. If not confirmed, the invoice remains a due sale.'}</p>
              </>}
              <div className="tracked-inline-total">{t('checkout.receiving')} <b>{formatBDT(paidPreview)}</b> · {t('checkout.remaining')} <b>{formatBDT(Math.max(0,totalMinor-paidPreview))}</b></div>
            </fieldset>
            <fieldset>
              <legend>{t('checkout.deliveryQuestion')}</legend>
              <div className="tracked-choice-row">{[
                {id:'TAKE_NOW',name:t('checkout.now')},
                {id:'PICKUP_LATER',name:t('checkout.pickupLater')},
                {id:'SHIP_LATER',name:t('checkout.shipLater')}
              ].map(choice=><label key={choice.id} className={delivery===choice.id?'chosen':''}><input type="radio" name="tracked-delivery" disabled={locked||choice.id==='TAKE_NOW'&&(hasRemoteLocation||splitActive)} checked={delivery===choice.id} onChange={()=>setDelivery(choice.id as OrderHandoverMethod)}/>{choice.name}</label>)}</div>
              {delivery!=='TAKE_NOW'&&<label className="tracked-extra-label" >{t('checkout.deliveryDate')} <b>*</b><input type="date" required min={today} disabled={locked} value={expectedDate} onChange={e=>setExpectedDate(e.target.value)}/></label>}
              {owner&&g16Source?.reservationExpiryReady&&payment==='DUE'&&paidPreview===0&&delivery!=='TAKE_NOW'&&
                <label className="tracked-extra-label">{language==='bn'?'রিজার্ভের শেষ দিন (ঐচ্ছিক)':'Reservation valid through (optional)'}
                  <input type="date" min={today} value={reservationExpiresOn} disabled={locked} onChange={e=>{setReservationExpiresOn(e.target.value);setAutoReleaseReservation(false);}}/>
                  <small>{language==='bn'?'এই দিন শেষে পরিশোধ বা হস্তান্তর না হলে মালিক রিজার্ভ মুক্ত করতে পারবেন।':'After this day the owner may release an unpaid, unhanded reservation.'}</small>
                </label>}
              {owner&&g16Source?.reservationAutoExpiryReady&&reservationExpiresOn&&payment==='DUE'&&paidPreview===0&&delivery!=='TAKE_NOW'&&<label className="tracked-extra-label"><span><input type="checkbox" checked={autoReleaseReservation} disabled={locked} onChange={e=>setAutoReleaseReservation(e.target.checked)}/>{language==='bn'?'মেয়াদ শেষে স্বয়ংক্রিয়ভাবে রিজার্ভ মুক্ত করার অনুমতি':'Authorize automatic reservation release after deadline'}</span><small>{language==='bn'?'শুধু সাধারণ অপরিশোধিত ও হস্তান্তর না করা PCS পণ্য। সিরিয়াল, প্যাক বা ফার্মেসি পণ্যে প্রযোজ্য নয়।':'Only ordinary unpaid and undelivered PCS products, not serial, pack or pharmacy stock.'}</small></label>}
              <p className="tracked-field-note">{t(delivery==='TAKE_NOW'?'checkout.stockNow':'checkout.stockLater')}</p>
            </fieldset>
          </div>
          <details className="tracked-optional">
            <summary>{t('checkout.optional')} <ChevronDown size={14}/></summary>
            <div className="tracked-fields two">
              <label>{t('checkout.paymentDue')}<input disabled={locked} type="date" value={paymentDueDate} onChange={e=>setPaymentDueDate(e.target.value)}/></label>
              <label>{t('checkout.deliveryNote')}<input disabled={locked} maxLength={500} value={deliveryNote} onChange={e=>setDeliveryNote(e.target.value)}/></label>
            </div>
            <div className="tracked-service-choice"><small>{t('checkout.serviceNote')}</small>
              {rows.filter(r=>!r.productId).map(r=><label key={r.id}><input type="checkbox" disabled={locked} checked={serviceIds.has(r.id)} onChange={e=>setServiceIds(prev=>{const next=new Set(prev);if(e.target.checked)next.add(r.id);else next.delete(r.id);return next;})}/>{r.description} — {t('checkout.service')}</label>)}
            </div>
          </details>
          {error&&<div role="alert" className="alert error">{error}</div>}
          <div className="tracked-form-footer">
            <button type="button" className="secondary" disabled={locked} onClick={onClose}>{t('checkout.back')}</button>
            <button type="submit" className="primary" disabled={busy||totalMinor<=0}>{t(busy?'checkout.saving':attempt.current?'checkout.retry':'checkout.create')}</button>
          </div>
          <p className="tracked-footnote">{t('checkout.footnote')}</p>
        </form>}
      </section>
    </div>
    {created&&<TrackedOrderPrint detail={created} shopName={shopName} paper={paper}/>}
  </>;
}
