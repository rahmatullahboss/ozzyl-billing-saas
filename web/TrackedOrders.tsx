import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft,Check,ClipboardList,Download,PackageCheck,Printer,RefreshCw,Search,Wallet} from 'lucide-react';
import {formatBDT,takaToMinor} from '../src/money.js';
import type {OrderPaymentMethod,TrackedOrderDto,TrackedOrderHandoverInput} from '../shared/order-delivery-contract.js';
import {
  cancelTrackedOrder,collectTrackedPayment,dhakaDate,getOrderSummary,getTrackedOrder,
  handoverTrackedOrder,listTrackedOrders,newOrderKey,getSavedOrderPaper,OrderRequestError,readyTrackedOrder,
  trackedReturnAvailability,trackedPartialAvailability,trackedQuantityMilli,quantityFromMilli,type TrackedReturnRecord,type CreateOrderReply,type TrackedOrderDetailResponse,type TrackedOrderFinancialSummary,type TrackedOrderListResponse,type OrderAttentionFilter
} from './order-delivery-api.js';
import {TrackedOrderPrint,type TrackedPrintMode} from './TrackedOrderPrint.js';

import type {PrintPaper} from '../shared/print-profile-contract.js';
import {TrackedReturnDialog} from './retail/RefundDialog.js';
const PartialReturnDialog=React.lazy(()=>import('./retail/PartialReturnDialog.js').then(m=>({default:m.PartialReturnDialog})));
import './tracked-orders.css';

type Operation={kind:'payment'|'handover'|'ready'|'cancel';key:string;body:unknown;orderId:string};
type PrintTarget={mode:TrackedPrintMode;eventId?:string;detail:TrackedOrderDetailResponse};
const deliveryLabel=(status:TrackedOrderDto['deliveryStatus'])=>
  status==='DELIVERED'?'সম্পূর্ণ দেওয়া':status==='PARTIAL'?'আংশিক দেওয়া':status==='NOT_REQUIRED'?'ডেলিভারি নেই':'ডেলিভারি বাকি';
const payLabel=(status:TrackedOrderDto['paymentStatus'])=>
  status==='PAID'?'পরিশোধিত':status==='PARTIAL'?'কিছু টাকা বাকি':'টাকা বাকি';
const remaining=(l:TrackedOrderDto['lineItems'][number])=>{
  const original=trackedQuantityMilli(l.quantity)??0n;
  const delivered=trackedQuantityMilli(l.deliveredQuantity)??0n;
  const returned=trackedQuantityMilli((l as typeof l&{returnedUnhandedQuantity?:string}).returnedUnhandedQuantity??'0')??0n;
  return Number(original>delivered+returned?original-delivered-returned:0n)/1000;
};
const numberText=(v:number)=>v.toFixed(3).replace(/\.?0+$/,'')||'0';

export function TrackedOrders({shopId,shopName,active,role='OWNER'}:{
  shopId:string;shopName:string;active:boolean;role?:'OWNER'|'CASHIER'
}){
  const [list,setList]=useState<TrackedOrderListResponse|null>(null);
  const [summary,setSummary]=useState<TrackedOrderFinancialSummary|null>(null);
  const [query,setQuery]=useState(''),[searched,setSearched]=useState('');
  const [page,setPage]=useState(1);
  const [attention,setAttention]=useState<OrderAttentionFilter>('ALL');
  const [selected,setSelected]=useState<TrackedOrderDetailResponse|null>(null);
  const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [paymentAmount,setPaymentAmount]=useState(''),[paymentMethod,setPaymentMethod]=useState<OrderPaymentMethod>('CASH');
  const [reference,setReference]=useState('');
  const [recipient,setRecipient]=useState('');
  const [quantities,setQuantities]=useState<Record<string,string>>({});
  const [printTarget,setPrintTarget]=useState<PrintTarget|null>(null);
  const [paper,setPaper]=useState<PrintPaper>('POS80');
  const [returnOpen,setReturnOpen]=useState(false),[partialOpen,setPartialOpen]=useState(false),[returnedId,setReturnedId]=useState<string|null>(null);
  const [returnBlockedId,setReturnBlockedId]=useState<string|null>(null);
  useEffect(()=>{let active=true;
    if(role!=='OWNER')return;
    void getSavedOrderPaper(shopId).then(value=>{if(active)setPaper(value);}).catch(()=>{});
    return ()=>{active=false;};
  },[shopId,role]);
  const partialEntryRef=useRef<HTMLButtonElement|null>(null);
  const attempt=useRef<Operation|null>(null);
  const frozen=busy||Boolean(attempt.current)||returnOpen||partialOpen;
  async function refresh(p=page,q=searched,f=attention){
    if(role!=='OWNER')return;
    setLoading(true);
    try{
      const [all,totals]=await Promise.all([listTrackedOrders(shopId,q,p,f),getOrderSummary(shopId)]);
      setList(all);setSummary(totals);setError('');
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  useEffect(()=>{setSelected(null);setList(null);setSummary(null);setReturnOpen(false);setPartialOpen(false);setReturnedId(null);void refresh(1,'');},[shopId,role]);
  async function selectOrder(id:string){
    if(frozen||role!=='OWNER')return;
    setLoading(true);setError('');setNotice('');
    try{
      const detail=await getTrackedOrder(shopId,id);
      setReturnBlockedId(null);setSelected(detail);setPaymentAmount('');setReference('');setRecipient(detail.order.customerName);
      setQuantities(Object.fromEntries(detail.order.lineItems.filter(l=>l.requiresDelivery).map(l=>[l.id,numberText(remaining(l))])));
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  async function execute(kind:Operation['kind'],body:unknown){
    if(!selected||busy)return;
    if(attempt.current&&attempt.current.kind!==kind){setError('আগের অনুরোধটি আগে একই কী দিয়ে রিট্রাই করুন।');return;}
    if(!attempt.current)attempt.current={kind,body,key:newOrderKey(),orderId:selected.order.invoiceId};
    const pending=attempt.current;
    setBusy(true);setError('');setNotice('');
    try{
      let detail:CreateOrderReply;
      if(pending.kind==='payment'){
        const b=pending.body as {amountMinor:number;method:OrderPaymentMethod;reference:string};
        detail=await collectTrackedPayment(shopId,pending.orderId,b.amountMinor,b.method,b.reference,pending.key);
      }else if(pending.kind==='handover'){
        detail=await handoverTrackedOrder(shopId,pending.orderId,pending.body as TrackedOrderHandoverInput,pending.key);
      }else if(pending.kind==='ready'){
        detail=await readyTrackedOrder(shopId,pending.orderId,pending.key);
      }else{
        detail=await cancelTrackedOrder(shopId,pending.orderId,(pending.body as {reason:string}).reason,pending.key);
      }
      setSelected(detail);
      setPaymentAmount('');setReference('');
      setQuantities(Object.fromEntries(detail.order.lineItems.filter(l=>l.requiresDelivery).map(l=>[l.id,numberText(remaining(l))])));
      const mode=pending.kind==='payment'?'payment':pending.kind==='handover'?'handover':null;
      // Use the actual committed event ID, never assume the last ordered row
      // belongs to this request when another installment arrives concurrently.
      const eventId=mode==='payment'?detail.newPaymentId:mode==='handover'?detail.newHandoverId:undefined;
      if(mode&&eventId)setPrintTarget({mode,eventId,detail});
      attempt.current=null;
      setNotice(pending.kind==='payment'?'টাকা গ্রহণ করা হয়েছে। রসিদ প্রিন্ট করতে পারবেন।':pending.kind==='handover'?'পণ্য হস্তান্তর হয়েছে, স্টক সমন্বয় হয়েছে।':pending.kind==='ready'?'পণ্য প্রস্তুত হিসেবে চিহ্নিত।':'অর্ডার বাতিল, রিজার্ভ মুক্ত হয়েছে।');
      void refresh(page,searched);
    }catch(e){
      if(e instanceof OrderRequestError&&e.status>=400&&e.status<500)attempt.current=null;
      setError((e as Error).message+(attempt.current?' — একই অনুরোধ রিট্রাই করুন; নতুন আরেকটি রেকর্ড তৈরি করবেন না।':''));
    }finally{setBusy(false);}
  }
  function paymentSubmit(e:React.FormEvent){
    e.preventDefault();if(!selected)return;
    try{
      const amountMinor=takaToMinor(paymentAmount);
      if(amountMinor<=0||amountMinor>selected.order.dueMinor)throw Error('শূন্যের বেশি এবং বর্তমান বকেয়ার মধ্যে টাকা দিন।');
      void execute('payment',{amountMinor,method:paymentMethod,reference});
    }catch(e){setError((e as Error).message);}
  }
  function handoverSubmit(e:React.FormEvent){
    e.preventDefault();if(!selected)return;
    const lines=selected.order.lineItems.filter(l=>l.requiresDelivery&&remaining(l)>0);
    const items:TrackedOrderHandoverInput['items']=[];
    for(const line of lines){
      const value=quantities[line.id]??'0';
      const quantity=Number(value);
      if(!Number.isFinite(quantity)||quantity<0||quantity>remaining(line)||Math.round(quantity*1000)!==quantity*1000){
        setError('প্রতিটি পণ্যের ডেলিভারি সংখ্যা ০ থেকে অবশিষ্ট পরিমাণের মধ্যে দিন।');return;
      }
      if(quantity>0)items.push({invoiceLineId:line.id,quantity:value});
    }
    if(!items.length){setError('ডেলিভারি দেওয়ার জন্য অন্তত একটি পণ্যের পরিমাণ লিখুন।');return;}
    void execute('handover',{items,handedOverOn:dhakaDate(),recipientName:recipient.trim()||selected.order.customerName});
  }
  function cancel(){
    if(!selected)return;
    const reason=attempt.current?.kind==='cancel'?(attempt.current.body as {reason:string}).reason:window.prompt('অর্ডার বাতিলের কারণ (কমপক্ষে ৮ অক্ষর) লিখুন:');
    if(!reason)return;
    if(reason.trim().length<8){setError('বাতিলের কারণ কমপক্ষে ৮ অক্ষর হতে হবে।');return;}
    void execute('cancel',{reason:reason.trim()});
  }
  function print(mode:TrackedPrintMode,eventId?:string){
    if(!selected)return;
    if((mode==='payment'&&!selected.payments.some(p=>p.id===eventId))||
       (mode==='handover'&&!selected.handovers.some(h=>h.id===eventId))){
      setError('নির্বাচিত রসিদ বা চালানের তথ্য পাওয়া যায়নি। অর্ডারটি রিফ্রেশ করুন।');
      return;
    }
    setPrintTarget({mode,eventId,detail:selected});
    window.requestAnimationFrame(()=>window.print());
  }
  function onReturnRecorded(record:TrackedReturnRecord){
    // A successful partial event keeps the rest of the order active. Freeze further
    // writes until fresh authoritative detail is retrieved (or operator reopens).
    setReturnedId(record.invoiceId);
    setNotice((record.scope==='PARTIAL_ITEMS'?'পণ্যভিত্তিক রিটার্ন':'পূর্ণ রিটার্ন')+
      ' রেকর্ড হয়েছে · '+record.returnId+' · '+record.recordedAt+
      '। প্রদানকারীর স্বয়ংক্রিয় টাকা ফেরত নয়।');
    void getTrackedOrder(shopId,record.invoiceId).then(detail=>{
      const fresh=record.scope==='PARTIAL_ITEMS'
        ?detail.order.creditAdjustmentMinor===record.cumulativeCreditMinor&&
          detail.order.refundedMinor===record.cumulativeRefundMinor&&
          detail.order.dueMinor===record.dueMinor&&detail.order.status===record.status
        :detail.order.status==='REFUNDED';
      if(!fresh){
        setReturnBlockedId(record.invoiceId);
        setError('রিটার্ন রেকর্ড হয়েছে; সার্ভারের নতুন হিসাব এখনো মেলেনি। মেমোটি আবার খুলুন; নতুন রিটার্ন করবেন না।');
        return;
      }
      setSelected(current=>current?.order.invoiceId===record.invoiceId?detail:current);
      setReturnedId(detail.order.status==='POSTED'?null:record.invoiceId);
      setReturnBlockedId(null);
    }).catch(()=>{setReturnBlockedId(record.invoiceId);
      setError('রিটার্ন রেকর্ড হয়েছে; হালনাগাদ মেমো আনা যায়নি। মেমোটি আবার খুলুন; নতুন রিটার্ন করবেন না।');});
    void refresh();
  }
  const order=selected?.order;
  const editable=active&&order?.status==='POSTED'&&order.invoiceId!==returnedId;
  const returned=String(order?.status)==='REFUNDED'||order?.invoiceId===returnedId;
  const returnAvailability=selected?trackedReturnAvailability(selected,role,active):{enabled:false,reason:''};
  const partialAvailability=selected?trackedPartialAvailability(selected,role,active):{enabled:false,reason:''};
  const returnedMoney=(value:number|undefined)=>value!==undefined&&Number.isSafeInteger(value)&&value>=0?formatBDT(value):'যাচাই হয়নি';
  const paymentPercent=order&&(order.adjustedTotalMinor??order.totalMinor)>0?
    Math.max(0,Math.min(100,Math.round((order.netReceivedMinor??order.receivedMinor)/(order.adjustedTotalMinor??order.totalMinor)*100))):0;
  const deliverable=order?.lineItems.filter(l=>l.requiresDelivery)??[];
  const totalQty=deliverable.reduce((sum,l)=>sum+Number(l.quantity)-Number((l as typeof l&{returnedQuantity?:string}).returnedQuantity??'0'),0);
  const deliveredQty=deliverable.reduce((sum,l)=>sum+Number((l as typeof l&{netDeliveredQuantity?:string}).netDeliveredQuantity??l.deliveredQuantity),0);
  const deliveryPercent=totalQty>0?Math.max(0,Math.min(100,Math.round(deliveredQty/totalQty*100))):100;
  if(role!=='OWNER')return null;
  return <>
    <section className="tracked-page">
      <div className="tracked-page-heading"><div><small>OWNER · ORDER TRACKING</small><h1>বাকি টাকা ও ডেলিভারি</h1><p>স্বাভাবিক বিল আগের মতোই। শুধু বাকি বা পরে দেওয়ার মেমো এখানে আসবে।</p></div>
        <button className="secondary" type="button" disabled={loading} onClick={()=>void refresh()}><RefreshCw size={16}/>রিফ্রেশ</button>
      </div>

      <div className="tracked-kpis" aria-label="বকেয়া ও ডেলিভারির গুরুত্বপূর্ণ সূচক">
        <div className="tracked-kpi"><small>মোট বাকি টাকা</small><strong>{summary?formatBDT(summary.outstandingMinor):'—'}</strong><span>এখনো আদায় হয়নি</span></div>
        <div className="tracked-kpi"><small>মেয়াদ পেরানো বকেয়া</small><strong>{summary?formatBDT(summary.overdueOutstandingMinor):'—'}</strong><span>টাকা দেওয়ার তারিখ পেরিয়েছে</span></div>
        <div className="tracked-kpi"><small>ডেলিভারি বাকি</small><strong>{summary?.awaitingDeliveryCount??'—'}</strong><span>পণ্য দেওয়ার কাজ বাকি</span></div>
        <div className="tracked-kpi"><small>বিলম্বিত ডেলিভারি</small><strong>{summary?.overdueDeliveryCount??'—'}</strong><span>নির্ধারিত দিন পেরিয়েছে</span></div>
      </div>
      <details className="tracked-extra-kpis">
        <summary>এই মাসের অতিরিক্ত হিসাব দেখুন</summary>
        <div><span>এই মাসে বিল ইস্যু <b>{summary?formatBDT(summary.invoicedMinor):'—'}</b></span>
          <span>এই মাসে টাকা আদায় <b>{summary?formatBDT(summary.receivedMinor):'—'}</b></span>
          <span>পণ্য দেওয়া, টাকা বাকি <b>{summary?.deliveredWithDueCount??'—'}</b></span></div>
        <small>ইস্যু ও আদায়ের সময়সীমা মাসভিত্তিক; মোট বকেয়া বর্তমান অবস্থা।</small>
      </details>
      <div className="tracked-quick-filters" role="group" aria-label="কাজ অনুযায়ী অর্ডার দেখুন">
        {([
          ['ALL','সব অর্ডার'],
          ['DUE','টাকা বাকি'],
          ['DELIVERY','ডেলিভারি বাকি'],
          ['OVERDUE','বিলম্বিত ডেলিভারি'],
          ['COMPLETED','সম্পূর্ণ']
        ] as const).map(([filter,label])=><button type="button" key={filter} aria-pressed={attention===filter}
          className={attention===filter?'active':''} disabled={loading}
          onClick={()=>{setAttention(filter);setPage(1);setSelected(null);void refresh(1,searched,filter);}}>{label}</button>)}
      </div>
      <div className="tracked-toolbar">
        <form onSubmit={e=>{e.preventDefault();setPage(1);setSearched(query);void refresh(1,query);}}>
          <label><Search size={17}/><input aria-label="অর্ডার খুঁজুন" value={query} onChange={e=>setQuery(e.target.value)} placeholder="গ্রাহক, ফোন, মেমো বা পণ্য খুঁজুন"/></label>
          <button className="primary" type="submit" disabled={loading}>খুঁজুন</button>
        </form>
        <a className="secondary tracked-download" href={'/api/shops/'+encodeURIComponent(shopId)+'/order-tracking/export.csv'}><Download size={16}/>CSV</a>
      </div>
      {error&&<div className="alert error" role="alert">{error}
        {attempt.current&&<button type="button" disabled={busy} onClick={()=>void execute(attempt.current!.kind,attempt.current!.body)}>একই অনুরোধ রিট্রাই করুন</button>}
      </div>}
      {notice&&<div className="alert success" role="status">{notice}</div>}
      <div className="tracked-layout">
        <section className="tracked-order-list" aria-label="অর্ডারের তালিকা">
          {loading&&!list&&<p>লোড হচ্ছে…</p>}
          {list?.items.length===0&&<p className="tracked-empty">এখন কোনো অর্ডার পাওয়া যায়নি।</p>}
          {list?.items.map(item=><button key={item.invoiceId} type="button" className={'tracked-list-item'+(order?.invoiceId===item.invoiceId?' selected':'')} onClick={()=>void selectOrder(item.invoiceId)} disabled={frozen}>
            <span className="tracked-list-heading"><b>#{item.invoiceNumber}</b><small>{item.createdAt.slice(0,10)}</small></span>
            <strong>{item.customerName}</strong><small>{item.customerPhone}</small>
            <span className="tracked-list-bottom"><span className={item.status==='POSTED'&&item.dueMinor>0?'tracked-due':''}>{String(item.status)==='REFUNDED'?'ফেরত — বকেয়া নেই':item.status==='VOIDED'?'বাতিল — বকেয়া নেই':'বাকি '+formatBDT(item.dueMinor)}</span><span>{item.status!=='POSTED'?'ডেলিভারি বন্ধ':deliveryLabel(item.deliveryStatus)}</span></span>
          </button>)}
          {list&&<div className="tracked-pagination"><small>{list.total}টি অর্ডার</small>
            <button type="button" disabled={loading||page<=1} onClick={()=>{setPage(page-1);void refresh(page-1,searched,attention);}}>আগে</button>
            <span>{page}</span><button type="button" disabled={loading||!list.hasNext} onClick={()=>{setPage(page+1);void refresh(page+1,searched,attention);}}>পরে</button>
          </div>}
        </section>
        <section className="tracked-order-detail" aria-label="নির্বাচিত অর্ডার">
          {!selected?<div className="tracked-empty"><ClipboardList size={28}/><p>মেমো নির্বাচন করলে টাকা আদায় ও পণ্য ডেলিভারির অপশন দেখবেন।</p></div>:<>
            <div className="tracked-detail-heading"><div><small>মেমো #{order!.invoiceNumber}</small><h2>{order!.customerName}</h2><p>{order!.customerPhone}</p></div>
              <div className="tracked-print-settings"><small>সেটিংসের কাগজ: {paper}</small>
              <button type="button" className="secondary" onClick={()=>print('invoice')}><Printer size={15}/>{returned?'মূল মেমো':'মেমো'}</button></div></div>
            <div className="tracked-summary-grid">
              <span>{returned?'মূল বিল:':'মোট:'} <b>{formatBDT(order!.totalMinor)}</b></span><span>{returned?'মূল জমা:':'জমা:'} <b>{formatBDT(order!.receivedMinor)}</b></span>
              <span>বাকি: <b>{formatBDT(order!.dueMinor)}</b></span><span>ডেলিভারি: <b>{returned?'ফেরত':order!.status==='VOIDED'?'বাতিল':deliveryLabel(order!.deliveryStatus)}</b></span>
            </div>
            {(returned||(order!.creditAdjustmentMinor??0)>0)&&<div className="tracked-summary-grid" aria-label="রিটার্নের রেকর্ড">
              <span>Credit সমন্বয়: <b>{returnedMoney(order!.creditAdjustmentMinor)}</b></span>
              <span>ম্যানুয়াল ফেরতের রেকর্ড: <b>{returnedMoney(order!.refundedMinor)}</b></span>
              <span>সমন্বিত বিল: <b>{returnedMoney(order!.adjustedTotalMinor)}</b></span>
              <span>ফেরতের পর জমা: <b>{returnedMoney(order!.netReceivedMinor)}</b></span>
            </div>}
            <div className="tracked-return-entry">
              <div className="tracked-return-choices">
                <button type="button" className="secondary" aria-describedby="tracked-return-guidance"
                  disabled={frozen||returned||returnBlockedId===order!.invoiceId||!returnAvailability.enabled}
                  onClick={()=>setReturnOpen(true)}>পুরো মেমো রিটার্ন</button>
                <button type="button" ref={partialEntryRef} className="secondary" aria-describedby="tracked-partial-guidance"
                  disabled={frozen||returned||returnBlockedId===order!.invoiceId||!partialAvailability.enabled}
                  onClick={()=>setPartialOpen(true)}>পণ্যভিত্তিক আংশিক রিটার্ন</button>
              </div>
              <p id="tracked-return-guidance">{returned?'রিটার্ন সম্পন্ন; মূল বিল ও পেমেন্ট ইতিহাস অপরিবর্তিত।':
                returnAvailability.enabled?'পুরো মেমো বন্ধ করতে চাইলে full return ব্যবহার করুন।':returnAvailability.reason}</p>
              <p id="tracked-partial-guidance">{partialAvailability.enabled?
                'নির্বাচিত পরিমাণ credit ও stock adjustment হবে; অবশিষ্ট মেমো চালু থাকবে। Verified server quote ছাড়া submit হবে না।':
                partialAvailability.reason}</p>
            </div>
            {!returned&&<div className="tracked-progress-grid" aria-label="অর্ডারের অগ্রগতি">
              <div className="tracked-progress-card">
                <div><span>টাকা আদায়ের অগ্রগতি</span><b>{paymentPercent}%</b></div>
                <progress aria-label="টাকা আদায়ের অগ্রগতি" value={paymentPercent} max={100}/>
                <small>{formatBDT(order!.receivedMinor)} আদায় · {formatBDT(order!.dueMinor)} বাকি</small>
              </div>
              {deliverable.length>0&&<div className="tracked-progress-card">
                <div><span>পণ্য ডেলিভারি</span><b>{deliveryPercent}%</b></div>
                <progress aria-label="পণ্য ডেলিভারির অগ্রগতি" value={deliveryPercent} max={100}/>
                <small>{numberText(deliveredQty)} / {numberText(totalQty)} পিস বা ইউনিট দেওয়া</small>
              </div>}
            </div>}
            <p className="tracked-dates">{order!.paymentDueOn?'টাকা দেওয়ার দিন: '+order!.paymentDueOn+' · ':''}{order!.expectedDeliveryOn?'পণ্য দেওয়ার দিন: '+order!.expectedDeliveryOn:''}</p>
            {order!.status==='VOIDED'&&<p className="tracked-cancelled">এই অর্ডার বাতিল।</p>}
            <div className="tracked-fields two tracked-action-panels">
              {order!.dueMinor>0&&editable&&<form className="tracked-action-panel" onSubmit={paymentSubmit}>
                <h3><Wallet size={16}/>বাকি টাকা আদায়</h3>
                <label>এখন কত টাকা পেলেন (৳)?<input type="number" min=".01" step=".01" required disabled={frozen} value={paymentAmount} placeholder={(order!.dueMinor/100).toFixed(2)} onChange={e=>setPaymentAmount(e.target.value)}/></label>
                <label>পেমেন্ট পদ্ধতি<select disabled={frozen} value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value as OrderPaymentMethod)}>
                  <option value="CASH">নগদ</option><option value="MANUAL_MOBILE">মোবাইল ব্যাংকিং</option><option value="MANUAL_BANK">ব্যাংক</option></select></label>
                <label>লেনদেন রেফারেন্স (ঐচ্ছিক)<input disabled={frozen} value={reference} onChange={e=>setReference(e.target.value)} maxLength={160}/></label>
                <button className="primary" type="submit" disabled={busy}>{attempt.current?.kind==='payment'?'একই আদায় রিট্রাই':'টাকা জমা দিন'}</button>
              </form>}
              {order!.lineItems.some(l=>l.requiresDelivery&&remaining(l)>0)&&editable&&<form className="tracked-action-panel" onSubmit={handoverSubmit}>
                <h3><PackageCheck size={16}/>পণ্য ডেলিভারি</h3>
                <p className="tracked-field-note">প্রতিটি পণ্যের এখন দেওয়া পরিমাণ লিখুন। স্টক হস্তান্তরের সময় কমবে।</p>
                {order!.lineItems.filter(l=>l.requiresDelivery&&remaining(l)>0).map(l=><label key={l.id}>{l.description} (বাকি {numberText(remaining(l))})
                  <input type="number" min="0" max={remaining(l)} step={l.reservedPieces>0?'1':'0.001'} disabled={frozen} value={quantities[l.id]??numberText(remaining(l))} onChange={e=>setQuantities(v=>({...v,[l.id]:e.target.value}))}/></label>)}
                <label>গ্রহণকারীর নাম<input disabled={frozen} value={recipient} onChange={e=>setRecipient(e.target.value)} maxLength={120}/></label>
                <button className="primary" type="submit" disabled={busy}>{attempt.current?.kind==='handover'?'একই ডেলিভারি রিট্রাই':'পণ্য হস্তান্তর করুন'}</button>
                {order!.deliveryStage==='PENDING'&&<button className="secondary" type="button" disabled={frozen} onClick={()=>void execute('ready',{})}><Check size={14}/>পণ্য প্রস্তুত</button>}
              </form>}
            </div>
            {editable&&order!.receivedMinor===0&&order!.lineItems.every(l=>Number(l.deliveredQuantity)===0)&&
              <button type="button" className="tracked-cancel-btn" disabled={frozen&&attempt.current?.kind!=='cancel'} onClick={cancel}>টাকা ও পণ্য দেওয়া হয়নি — অর্ডার বাতিল</button>}
            <div className="tracked-history">
              <h3>টাকা জমার ইতিহাস</h3>
              {selected.payments.length===0&&<p>এখনও টাকা জমা হয়নি।</p>}
              {selected.payments.map(p=><div className="tracked-history-row" key={p.id}>
                <span>{p.receivedOn} · {p.method} <b>{formatBDT(p.amountMinor)}</b></span><button type="button" className="secondary" onClick={()=>print('payment',p.id)}><Printer size={14}/>রসিদ</button>
              </div>)}
              <h3>ডেলিভারি ইতিহাস</h3>
              {selected.handovers.length===0&&<p>এখনও পণ্য দেওয়া হয়নি।</p>}
              {selected.handovers.map(h=><div className="tracked-history-row" key={h.id}>
                <span>{h.handedOverOn} · {h.items.length}টি লাইন</span><button type="button" className="secondary" onClick={()=>print('handover',h.id)}><Printer size={14}/>চালান</button>
              </div>)}
            </div>
          </>}
        </section>
      </div>
    </section>
    {selected&&returnOpen&&createPortal(<TrackedReturnDialog open={returnOpen} shopId={shopId} detail={selected} active={active} role={role}
      onClose={()=>setReturnOpen(false)} onRecorded={onReturnRecorded} onUnavailable={()=>setReturnBlockedId(selected.order.invoiceId)}/>,document.body)}
    {selected&&partialOpen&&createPortal(<React.Suspense fallback={<div role="status">রিটার্ন ফর্ম লোড হচ্ছে…</div>}>
      <PartialReturnDialog open={partialOpen} shopId={shopId} detail={selected} active={active} role={role}
        onClose={()=>{setPartialOpen(false);window.requestAnimationFrame(()=>partialEntryRef.current?.focus());}} onRecorded={onReturnRecorded}
        onUnavailable={()=>setReturnBlockedId(selected.order.invoiceId)}/>
      </React.Suspense>,document.body)}
    {printTarget&&createPortal(<TrackedOrderPrint shopName={shopName} detail={printTarget.detail} mode={printTarget.mode} eventId={printTarget.eventId} paper={paper}/>,document.body)}
  </>;
}
