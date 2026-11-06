import React,{useEffect,useRef,useState} from 'react';
import {CheckCircle2,ChevronDown,Printer,X} from 'lucide-react';
import {formatBDT,takaToMinor} from '../src/money.js';
import type {CreateTrackedOrderInput,OrderHandoverMethod,OrderPaymentMethod} from '../shared/order-delivery-contract.js';
import {buildTrackedDraft,createTrackedOrder,dhakaDate,newOrderKey,getSavedOrderPaper,OrderRequestError,type CreateOrderReply} from './order-delivery-api.js';
import {TrackedOrderPrint} from './TrackedOrderPrint.js';
import {paperOptions} from './StoreTools.js';
import type {PrintPaper} from '../shared/print-profile-contract.js';
import './tracked-orders.css';

export type TrackedCheckoutRow={id:string;description:string;quantity:string;price:string;productId?:string};
export function TrackedCheckout({shopId,shopName,rows,totalMinor,method,onClose,onSaved,onViewOrders,owner}:{
  shopId:string;shopName:string;rows:TrackedCheckoutRow[];totalMinor:number;
  method:OrderPaymentMethod;owner:boolean;
  onClose:()=>void;onSaved:()=>void;onViewOrders:()=>void
}){
  const [customerName,setCustomerName]=useState('');
  const [customerPhone,setCustomerPhone]=useState('');
  const [payment,setPayment]=useState<'FULL'|'PARTIAL'|'NONE'>('FULL');
  const [partial,setPartial]=useState('');
  const [delivery,setDelivery]=useState<OrderHandoverMethod>('TAKE_NOW');
  const [expectedDate,setExpectedDate]=useState('');
  const [paymentDueDate,setPaymentDueDate]=useState('');
  const [deliveryNote,setDeliveryNote]=useState('');
  const [serviceIds,setServiceIds]=useState<Set<string>>(()=>new Set());
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [created,setCreated]=useState<CreateOrderReply|null>(null);
  const [paper,setPaper]=useState<PrintPaper>('POS80');
  const paperChosen=useRef(false);
  useEffect(()=>{let active=true;
    void getSavedOrderPaper(shopId).then(value=>{if(active&&!paperChosen.current)setPaper(value);}).catch(()=>{});
    return ()=>{active=false;};
  },[shopId]);
  const attempt=useRef<{key:string;body:CreateTrackedOrderInput}|null>(null);
  const locked=busy||!!attempt.current;
  const today=dhakaDate();
  const paidPreview=payment==='FULL'?totalMinor:payment==='NONE'?0:(()=>{try{return takaToMinor(partial)}catch{return 0}})();
  const paymentNames={FULL:'পুরো টাকা',PARTIAL:'কিছু টাকা',NONE:'এখন টাকা নয়'};
  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(busy||created)return;
    setBusy(true);setError('');
    try{
      if(!attempt.current){
        const lines=rows.map(row=>({
          description:row.description.trim(),quantity:row.quantity,unitPriceMinor:takaToMinor(row.price),
          ...(row.productId?{productId:row.productId}:{}),
          requiresDelivery:!serviceIds.has(row.id)
        }));
        const body=buildTrackedDraft({
          customerName,customerPhone,lines,payment,partialMinor:payment==='PARTIAL'?takaToMinor(partial):0,
          method,delivery,expectedDate,paymentDueDate,deliveryNote,totalMinor
        },today);
        attempt.current={key:newOrderKey(),body};
      }
      const result=await createTrackedOrder(shopId,attempt.current.body,attempt.current.key);
      setCreated(result);
      onSaved();
    }catch(e){
      if(e instanceof OrderRequestError&&e.status>=400&&e.status<500)attempt.current=null;
      setError((e as Error).message+(attempt.current?' একই বিল আবার পোস্ট না করে নিচের একই অনুরোধ রিট্রাই করুন।':''));
    }finally{setBusy(false);}
  }
  return <>
    <div className="modal-wrap tracked-modal-wrap" role="dialog" aria-modal="true" aria-label="বাকি বা পরবর্তী ডেলিভারির বিল">
      <section className="modal tracked-checkout-modal">
        <header className="tracked-header">
          <div><small>OPTIONAL CHECKOUT</small><h2>{created?'বিল সফলভাবে তৈরি হয়েছে':'বাকি / পরে ডেলিভারির বিল'}</h2><p>সাধারণ বিক্রয়ের জন্য আগের দ্রুত বিলই ব্যবহার করুন।</p></div>
          <button type="button" className="icon-btn" disabled={busy||Boolean(attempt.current&&!created)} aria-label="বন্ধ করুন" onClick={onClose}><X size={20}/></button>
        </header>
        {created?<div className="tracked-complete">
          <CheckCircle2 size={44} color="#15803d"/>
          <h3>মেমো নং {created.order.invoiceNumber}</h3>
          <div className="tracked-summary-grid">
            <span>মোট: <b>{formatBDT(created.order.totalMinor)}</b></span>
            <span>পেয়েছেন: <b>{formatBDT(created.order.receivedMinor)}</b></span>
            <span>বাকি: <b>{formatBDT(created.order.dueMinor)}</b></span>
            <span>ডেলিভারি: <b>{created.order.deliveryStatus==='DELIVERED'?'দেওয়া হয়েছে':created.order.deliveryStatus==='NOT_REQUIRED'?'প্রয়োজন নেই':'বাকি'}</b></span>
          </div>
          <div className="tracked-actions">
            <label className="tracked-paper-choice">প্রিন্ট সাইজ <select aria-label="বিশেষ মেমোর কাগজ" value={paper} onChange={e=>{paperChosen.current=true;setPaper(e.target.value as PrintPaper);}}>{paperOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <button type="button" className="primary" onClick={()=>window.print()}><Printer size={16}/>মেমো প্রিন্ট</button>
            {owner&&<button type="button" className="secondary" onClick={()=>{onClose();onViewOrders();}}>বাকি / ডেলিভারি দেখুন</button>}
            <button type="button" className="secondary" onClick={onClose}>পরের বিল</button>
          </div>
        </div>:<form className="tracked-checkout-form" onSubmit={submit}>
          <div className="tracked-order-mini"><span>পণ্য {rows.length}টি</span><strong>মোট {formatBDT(totalMinor)}</strong></div>
          <div className="tracked-fields two">
            <label>গ্রাহকের নাম <b>*</b><input required autoFocus disabled={locked} value={customerName} maxLength={120} placeholder="গ্রাহকের নাম" onChange={e=>setCustomerName(e.target.value)}/></label>
            <label>মোবাইল নম্বর <b>*</b><input required disabled={locked} value={customerPhone} inputMode="tel" placeholder="01XXXXXXXXX" pattern="(?:01[3-9][0-9]{8}|\+8801[3-9][0-9]{8})" onChange={e=>setCustomerPhone(e.target.value)}/></label>
          </div>
          <div className="tracked-fields two">
            <fieldset>
              <legend>কত টাকা পেলেন?</legend>
              <div className="tracked-choice-row">{(['FULL','PARTIAL','NONE'] as const).map(choice=>
                <label key={choice} className={payment===choice?'chosen':''}><input type="radio" name="tracked-payment" disabled={locked} checked={payment===choice} onChange={()=>setPayment(choice)}/>{paymentNames[choice]}</label>)}</div>
              {payment==='PARTIAL'&&<label className="tracked-extra-label">এখন গ্রহণ করা টাকা (৳)<input type="number" inputMode="decimal" min=".01" step=".01" required disabled={locked} placeholder="যেমন 3000" value={partial} onChange={e=>setPartial(e.target.value)}/></label>}
              <div className="tracked-inline-total">এখন পাবেন <b>{formatBDT(paidPreview)}</b> · বাকি থাকবে <b>{formatBDT(Math.max(0,totalMinor-paidPreview))}</b></div>
            </fieldset>
            <fieldset>
              <legend>পণ্য কখন দেবেন?</legend>
              <div className="tracked-choice-row">{[
                {id:'TAKE_NOW',name:'এখনই'},
                {id:'PICKUP_LATER',name:'পরে নেবে'},
                {id:'SHIP_LATER',name:'পরে পাঠাব'}
              ].map(choice=><label key={choice.id} className={delivery===choice.id?'chosen':''}><input type="radio" name="tracked-delivery" disabled={locked} checked={delivery===choice.id} onChange={()=>setDelivery(choice.id as OrderHandoverMethod)}/>{choice.name}</label>)}</div>
              {delivery!=='TAKE_NOW'&&<label className="tracked-extra-label">পণ্য দেওয়ার তারিখ <b>*</b><input type="date" required min={today} disabled={locked} value={expectedDate} onChange={e=>setExpectedDate(e.target.value)}/></label>}
              <p className="tracked-field-note">{delivery==='TAKE_NOW'?'পণ্য দেওয়ার সময় স্টক কমবে।':'পণ্য রিজার্ভ থাকবে; হস্তান্তরের সময় স্টক কমবে।'}</p>
            </fieldset>
          </div>
          <details className="tracked-optional">
            <summary>আরও তথ্য (ঐচ্ছিক) <ChevronDown size={14}/></summary>
            <div className="tracked-fields two">
              <label>বাকি টাকা দেওয়ার নির্ধারিত তারিখ<input disabled={locked} type="date" value={paymentDueDate} onChange={e=>setPaymentDueDate(e.target.value)}/></label>
              <label>পণ্য ডেলিভারির নোট<input disabled={locked} maxLength={500} value={deliveryNote} onChange={e=>setDeliveryNote(e.target.value)}/></label>
            </div>
            <div className="tracked-service-choice"><small>যদি কোনো লাইন শুধু সেবা হয়, ডেলিভারি লাগে না চিহ্নিত করুন:</small>
              {rows.filter(r=>!r.productId).map(r=><label key={r.id}><input type="checkbox" disabled={locked} checked={serviceIds.has(r.id)} onChange={e=>setServiceIds(prev=>{const next=new Set(prev);if(e.target.checked)next.add(r.id);else next.delete(r.id);return next;})}/>{r.description} — সেবা (পণ্য নয়)</label>)}
            </div>
          </details>
          {error&&<div role="alert" className="alert error">{error}</div>}
          <div className="tracked-form-footer">
            <button type="button" className="secondary" disabled={locked} onClick={onClose}>ফিরে যান</button>
            <button type="submit" className="primary" disabled={busy||totalMinor<=0}>{busy?'সেভ হচ্ছে…':attempt.current?'একই অনুরোধ রিট্রাই':'মেমো তৈরি করুন'}</button>
          </div>
          <p className="tracked-footnote">টাকা পরিশোধ ও পণ্য ডেলিভারি আলাদা হিসাব। অতিরিক্ত টাকা বা স্টকের বাইরে পণ্য দেওয়া যাবে না।</p>
        </form>}
      </section>
    </div>
    {created&&<TrackedOrderPrint detail={created} shopName={shopName} paper={paper}/>}
  </>;
}
