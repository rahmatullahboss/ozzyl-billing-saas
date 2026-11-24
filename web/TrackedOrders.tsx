import {commerceDeploymentEnabled} from '../shared/commerce-capability-policy.js';
import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft,Check,ClipboardList,Download,PackageCheck,Printer,RefreshCw,Search,Wallet} from 'lucide-react';
import {formatBDT,takaToMinor} from '../src/money.js';
import type {OrderPaymentMethod,OrderPaymentInput,TrackedOrderDto,TrackedOrderHandoverInput} from '../shared/order-delivery-contract.js';
import {
  cancelTrackedOrder,collectTrackedPayment,dhakaDate,getOrderSummary,getTrackedOrder,
  buildCollectionPayment,getCollectionContext,type CollectionContext,buildOrderCancelDraft,type OrderCancelDraft,
  handoverTrackedOrder,listTrackedOrders,newOrderKey,getSavedOrderPaper,OrderRequestError,readyTrackedOrder,expireTrackedReservations,type ReservationExpiryBatch,
  trackedReturnAvailability,trackedPartialAvailability,trackedQuantityMilli,quantityFromMilli,type TrackedReturnRecord,type CreateOrderReply,type TrackedOrderDetailResponse,type TrackedOrderFinancialSummary,type TrackedOrderListResponse,type OrderAttentionFilter
} from './order-delivery-api.js';
import {TrackedOrderPrint,type TrackedPrintMode} from './TrackedOrderPrint.js';
import {SerialSelection} from './SerialSelection.js';
import {CustomerInvoiceLinkControls} from './CustomerInvoiceLinkControls.js';
const INVOICE_LINK_UI_ENABLED=commerceDeploymentEnabled('DIGITAL_INVOICE','web',import.meta.env);

import type {PrintPaper} from '../shared/print-profile-contract.js';
import {PaymentCorrectionReview} from './retail/PaymentCorrectionReview.js';
import {TrackedReturnDialog} from './retail/RefundDialog.js';
import {PharmacyInvoiceHistory} from './retail/PharmacyInvoiceHistory.js';
const PartialReturnDialog=React.lazy(()=>import('./retail/PartialReturnDialog.js').then(m=>({default:m.PartialReturnDialog})));
import './tracked-orders.css';
import {useLanguage,type AppLanguage} from './i18n.js';

import {verifyOrderMutationReply,type OrderMutation as Operation} from './tracked-order-mutation-evidence.js';
type PrintTarget={mode:TrackedPrintMode;eventId?:string;detail:TrackedOrderDetailResponse};
const deliveryLabel=(status:TrackedOrderDto['deliveryStatus'],language:AppLanguage)=>
  language==='en'
    ?status==='DELIVERED'?'Delivered':status==='PARTIAL'?'Partially delivered':status==='NOT_REQUIRED'?'No delivery required':'Awaiting delivery'
    :status==='DELIVERED'?'সম্পূর্ণ দেওয়া':status==='PARTIAL'?'আংশিক দেওয়া':status==='NOT_REQUIRED'?'ডেলিভারি নেই':'ডেলিভারি বাকি';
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
  const {t,language,number}=useLanguage();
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
  const [handoverPayment,setHandoverPayment]=useState('');
  const [collection,setCollection]=useState<CollectionContext|null>(null);
  const [collectionBranch,setCollectionBranch]=useState('');
  const [cancelBranch,setCancelBranch]=useState('');
  const [collectionError,setCollectionError]=useState(''),[collectionRefresh,setCollectionRefresh]=useState(0);
  const g16Ui=import.meta.env.VITE_G16_BRANCH_UI_ENABLED==='true';
  useEffect(()=>{
    setCollection(null);setCollectionBranch('');setCancelBranch('');setCollectionError('');
    if(!g16Ui||role!=='OWNER')return;
    let cancelled=false;
    void getCollectionContext(shopId).then(value=>{if(!cancelled)setCollection(value);})
      .catch(e=>{if(!cancelled)setCollectionError((e as Error).message);});
    return()=>{cancelled=true;};
  },[shopId,role,g16Ui,collectionRefresh]);
  const [recipient,setRecipient]=useState('');
  const [handoverBranch,setHandoverBranch]=useState('');
  const crossSources=selected?.g16HandoverLineSources??[];
  const handoverBranches=[...new Map(crossSources.filter(s=>selected?.order.lineItems.some(l=>l.id===s.invoiceLineId&&remaining(l)>0))
    .map(s=>[s.branchId,s.branchName])).entries()];
  const handoverLineAllowed=(id:string)=>!crossSources.length||crossSources.some(s=>s.invoiceLineId===id&&s.branchId===handoverBranch);
  function chooseHandoverBranch(branch:string){
    setHandoverBranch(branch);setSerialByLine({});
    setQuantities(Object.fromEntries((selected?.order.lineItems??[]).filter(l=>l.requiresDelivery).map(l=>[l.id,
      crossSources.some(s=>s.invoiceLineId===l.id&&s.branchId===branch)?numberText(remaining(l)):'0'])));
  }
  const [quantities,setQuantities]=useState<Record<string,string>>({});
  const [serialByLine,setSerialByLine]=useState<Record<string,string[]>>({});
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
  const posting=useRef(false);
  const [expirySelected,setExpirySelected]=useState<Record<string,string>>({});
  const [expiryReason,setExpiryReason]=useState('');
  const [expiryAttempt,setExpiryAttempt]=useState<{shopId:string;body:ReservationExpiryBatch;key:string}|null>(null);
  const expiryPending=expiryAttempt?.shopId===shopId;
  const frozen=busy||Boolean(attempt.current)||expiryPending||returnOpen||partialOpen;
  useEffect(()=>{setExpirySelected({});setExpiryReason('');setExpiryAttempt(null);},[shopId]);
  async function refresh(p=page,q=searched,f=attention){
    if(role!=='OWNER')return;
    setLoading(true);
    try{
      const [all,totals]=await Promise.all([listTrackedOrders(shopId,q,p,f),getOrderSummary(shopId)]);
      setList(all);setSummary(totals);setError('');setExpirySelected({});
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  useEffect(()=>{setSelected(null);setList(null);setSummary(null);setReturnOpen(false);setPartialOpen(false);setReturnedId(null);void refresh(1,'');},[shopId,role]);
  async function selectOrder(id:string){
    if(frozen||role!=='OWNER')return;
    setLoading(true);setError('');setNotice('');
    try{
      const detail=await getTrackedOrder(shopId,id);
      setReturnBlockedId(null);setSelected(detail);setPaymentAmount('');setReference('');setHandoverPayment('');setRecipient(detail.order.customerName);
      setSerialByLine({});
      setHandoverBranch('');setQuantities(Object.fromEntries(detail.order.lineItems.filter(l=>l.requiresDelivery).map(l=>[l.id,detail.g16HandoverLineSources?.length?'0':numberText(remaining(l))])));
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  async function execute(kind:Operation['kind'],body:unknown){
    if(!selected||busy||posting.current)return;
    if(attempt.current&&attempt.current.kind!==kind){setError('আগের অনুরোধটি আগে একই কী দিয়ে রিট্রাই করুন।');return;}
    if(!attempt.current)attempt.current={kind,body,key:newOrderKey(),orderId:selected.order.invoiceId};
    const pending=attempt.current;
    posting.current=true;
    setBusy(true);setError('');setNotice('');
    try{
      let detail:CreateOrderReply;
      if(pending.kind==='payment'){
        detail=await collectTrackedPayment(shopId,pending.orderId,pending.body as OrderPaymentInput,pending.key);
      }else if(pending.kind==='handover'){
        detail=await handoverTrackedOrder(shopId,pending.orderId,pending.body as TrackedOrderHandoverInput,pending.key);
      }else if(pending.kind==='ready'){
        detail=await readyTrackedOrder(shopId,pending.orderId,pending.key);
      }else{
        detail=await cancelTrackedOrder(shopId,pending.orderId,pending.body as OrderCancelDraft,pending.key);
      }
      verifyOrderMutationReply(shopId,selected,pending,detail);
      setSelected(detail);
      // Mutation receipts certify the committed event but do not carry all
      // owner-only G16/Pharmacy return-location capabilities. Re-read the
      // original authenticated detail before enabling any subsequent return.
      // A failed read must NOT report the already committed mutation as failed
      // or generate a second payment/stock event.
      void getTrackedOrder(shopId,pending.orderId).then(fresh=>{
        if(fresh.order.invoiceId!==pending.orderId)return;
        setSelected(current=>current?.order.invoiceId===pending.orderId&&
          Date.parse(fresh.order.updatedAt)>=Date.parse(current.order.updatedAt)?fresh:current);
      }).catch(()=>{});
      setPaymentAmount('');setReference('');setHandoverPayment('');setSerialByLine({});
      setHandoverBranch('');setQuantities(Object.fromEntries(detail.order.lineItems.filter(l=>l.requiresDelivery).map(l=>[l.id,detail.g16HandoverLineSources?.length?'0':numberText(remaining(l))])));
      const mode=pending.kind==='payment'?'payment':pending.kind==='handover'?'handover':null;
      // Use the actual committed event ID, never assume the last ordered row
      // belongs to this request when another installment arrives concurrently.
      const eventId=mode==='payment'?detail.newPaymentId:mode==='handover'?detail.newHandoverId:undefined;
      if(mode&&eventId)setPrintTarget({mode,eventId,detail});
      attempt.current=null;
      setNotice(pending.kind==='payment'?'টাকা গ্রহণ করা হয়েছে। রসিদ প্রিন্ট করতে পারবেন।':pending.kind==='handover'?'পণ্য হস্তান্তর হয়েছে, স্টক সমন্বয় হয়েছে।':pending.kind==='ready'?'পণ্য প্রস্তুত হিসেবে চিহ্নিত।':'অর্ডার বাতিল, রিজার্ভ মুক্ত হয়েছে।');
      void refresh(page,searched);
    }catch(e){
      if(e instanceof OrderRequestError&&e.status>=400&&e.status<500&&e.status!==408&&e.status!==429)attempt.current=null;
      setError((e as Error).message+(attempt.current?' — একই অনুরোধ রিট্রাই করুন; নতুন আরেকটি রেকর্ড তৈরি করবেন না।':''));
    }finally{posting.current=false;setBusy(false);}
  }
  async function releaseExpiredBatch(){
    if(busy||posting.current||attempt.current||returnOpen||partialOpen||!active||role!=='OWNER'||!collection?.active)return;
    let pending=expiryPending?expiryAttempt:null;
    if(!pending){
      const orders=Object.entries(expirySelected).map(([invoiceId,expiresOn])=>({invoiceId,expiresOn}));
      const reason=expiryReason.trim();
      if(!orders.length||orders.length>10||reason.length<8||reason.length>300)return;
      if(!window.confirm(language==='bn'?`${number(orders.length)}টি নির্বাচিত অর্ডারের রিজার্ভ বাতিল করবেন? কোনো একটি অযোগ্য হলে সব বাতিলের কাজ রোলব্যাক হবে।`:`Release ${orders.length} selected expired reservations? If any is ineligible, the entire batch will roll back.`))return;
      pending={shopId,body:{confirmed:true,reason,orders},key:newOrderKey()};
    }
    setExpiryAttempt(pending);posting.current=true;setBusy(true);setError('');setNotice('');
    try{
      const result=await expireTrackedReservations(pending.shopId,pending.body,pending.key);
      setExpiryAttempt(null);setExpirySelected({});setExpiryReason('');setSelected(null);
      await refresh(1,searched,'RESERVATION_EXPIRED');setPage(1);
      setNotice(language==='bn'?`${number(result.released.length)}টি রিজার্ভ মুক্ত হয়েছে। কোনো টাকা বা পণ্যের মোট স্টক পরিবর্তন হয়নি।`:`${result.released.length} reservations released. No money or physical stock quantity changed.`);
    }catch(e){
      const rejected=e instanceof OrderRequestError&&e.status>=400&&e.status<500&&e.status!==408&&e.status!==429;
      if(rejected){setExpiryAttempt(null);await refresh(page,searched,'RESERVATION_EXPIRED');}
      setError((e as Error).message+(rejected?'':language==='bn'?' — একই ব্যাচ আবার রিট্রাই করুন।':' — Retry the same batch.'));
    }finally{posting.current=false;setBusy(false);}
  }
  function paymentBody(raw:string):OrderPaymentInput{
    if(!selected)throw Error('Select an order.');
    if(g16Ui&&!collection)throw Error(language==='bn'?'আদায়ের শাখা ও শিফট যাচাই করুন।':'Verify collection branch and shift.');
    const amountMinor=takaToMinor(raw);
    if(amountMinor<=0||amountMinor>selected.order.dueMinor)throw Error('শূন্যের বেশি এবং বর্তমান বকেয়ার মধ্যে টাকা দিন।');
    return buildCollectionPayment(amountMinor,paymentMethod,reference,dhakaDate(),g16Ui?collection:null,collectionBranch);
  }
  function paymentSubmit(e:React.FormEvent){
    e.preventDefault();if(!selected)return;
    try{
      if(attempt.current?.kind==='payment'){void execute('payment',attempt.current.body);return;}
      void execute('payment',paymentBody(paymentAmount));
    }catch(e){setError((e as Error).message);}
  }
  function handoverSubmit(e:React.FormEvent){
    e.preventDefault();if(!selected)return;
    if(attempt.current?.kind==='handover'){void execute('handover',attempt.current.body);return;}
    if(crossSources.length&&!handoverBranch){setError(language==='bn'?'হস্তান্তরের শাখা নির্বাচন করুন।':'Select the physical handover branch.');return;}
    const lines=selected.order.lineItems.filter(l=>l.requiresDelivery&&remaining(l)>0&&handoverLineAllowed(l.id));
    const items:TrackedOrderHandoverInput['items']=[];
    for(const line of lines){
      const value=quantities[line.id]??'0';
      const quantity=Number(value);
      if(!Number.isFinite(quantity)||quantity<0||quantity>remaining(line)||Math.round(quantity*1000)!==quantity*1000){
        setError('প্রতিটি পণ্যের ডেলিভারি সংখ্যা ০ থেকে অবশিষ্ট পরিমাণের মধ্যে দিন।');return;
      }
      if(quantity>0)items.push({invoiceLineId:line.id,quantity:value,
        ...(serialByLine[line.id]?.length?(line.sealedPackGroups?.length?{physicalPackIds:serialByLine[line.id]}:{serialNumbers:serialByLine[line.id]}):{})});
    }
    if(!items.length){setError('ডেলিভারি দেওয়ার জন্য অন্তত একটি পণ্যের পরিমাণ লিখুন।');return;}
    try{
      const payment=g16Ui&&handoverPayment.trim()?paymentBody(handoverPayment):undefined;
      void execute('handover',{items,handedOverOn:dhakaDate(),recipientName:recipient.trim()||selected.order.customerName,...(payment?{payment}:{})});
    }catch(e){setError((e as Error).message);}
  }
  function cancel(expire=false){
    if(!selected)return;
    if(attempt.current?.kind==='cancel'){void execute('cancel',attempt.current.body);return;}
    const reason=window.prompt('অর্ডার বাতিলের কারণ (কমপক্ষে ৮ অক্ষর) লিখুন:');
    if(!reason)return;
    try{
      if(g16Ui&&!collection)throw Error(language==='bn'?'বাতিলের শাখা যাচাই করুন।':'Verify cancellation branch.');
      const physical=selected.order.lineItems.some(l=>!!l.productId||l.requiresDelivery);
      const body=buildOrderCancelDraft(reason,physical,g16Ui?collection:null,cancelBranch);
      void execute('cancel',expire?{...body,expireReservation:true}:body);
    }catch(e){setError((e as Error).message);}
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
      <div className="tracked-page-heading"><div><small>{t('orders.eyebrow')}</small><h1>{t('orders.title')}</h1><p>{t('orders.description')}</p></div>
        <button className="secondary" type="button" disabled={loading||expiryPending} onClick={()=>void refresh()}><RefreshCw size={16}/>{t('common.refresh')}</button>
      </div>

      <div className="tracked-kpis" aria-label={t('orders.kpiLabel')}>
        <div className="tracked-kpi"><small>{t('orders.totalDue')}</small><strong>{summary?formatBDT(summary.outstandingMinor):'—'}</strong><span>{t('orders.uncollected')}</span></div>
        <div className="tracked-kpi"><small>{t('orders.overdueDue')}</small><strong>{summary?formatBDT(summary.overdueOutstandingMinor):'—'}</strong><span>{t('orders.overduePaymentDetail')}</span></div>
        <div className="tracked-kpi"><small>{t('orders.awaitingDelivery')}</small><strong>{summary?.awaitingDeliveryCount??'—'}</strong><span>{t('orders.awaitingDeliveryDetail')}</span></div>
        <div className="tracked-kpi"><small>{t('orders.overdueDelivery')}</small><strong>{summary?.overdueDeliveryCount??'—'}</strong><span>{t('orders.overdueDeliveryDetail')}</span></div>
      </div>
      <details className="tracked-extra-kpis">
        <summary>{t('orders.extraMonth')}</summary>
        <div><span>{t('orders.monthIssued')} <b>{summary?formatBDT(summary.invoicedMinor):'—'}</b></span>
          <span>{t('orders.monthCollected')} <b>{summary?formatBDT(summary.receivedMinor):'—'}</b></span>
          <span>{t('orders.deliveredWithDue')} <b>{summary?.deliveredWithDueCount??'—'}</b></span></div>
        <small>{t('orders.monthNote')}</small>
      </details>
      <div className="tracked-quick-filters" role="group" aria-label={t('orders.filters')}>
        {([
          ['ALL','orders.filterAll'],
          ['DUE','orders.filterDue'],
          ['DELIVERY','orders.filterDelivery'],
          ['OVERDUE','orders.filterOverdue'],
          ['COMPLETED','orders.filterCompleted']
        ] as const).map(([filter,label])=><button type="button" key={filter} aria-pressed={attention===filter}
          className={attention===filter?'active':''} disabled={loading||expiryPending}
          onClick={()=>{setAttention(filter);setPage(1);setSelected(null);void refresh(1,searched,filter);}}>{t(label)}</button>)}
        {g16Ui&&collection?.active&&<button type="button" aria-pressed={attention==='RESERVATION_EXPIRED'}
          className={attention==='RESERVATION_EXPIRED'?'active':''} disabled={loading||expiryPending}
          onClick={()=>{setAttention('RESERVATION_EXPIRED');setPage(1);setSelected(null);void refresh(1,searched,'RESERVATION_EXPIRED');}}>
          {language==='bn'?'মেয়াদোত্তীর্ণ রিজার্ভ':'Expired reservations'}
        </button>}
      </div>
      <div className="tracked-toolbar">
        <form onSubmit={e=>{e.preventDefault();if(expiryPending)return;setPage(1);setSearched(query);void refresh(1,query);}}>
          <label><Search size={17}/><input aria-label={t('orders.search')} value={query} onChange={e=>setQuery(e.target.value)} placeholder={t('orders.searchPlaceholder')}/></label>
          <button className="primary" type="submit" disabled={loading||expiryPending}>{t('orders.searchAction')}</button>
        </form>
        <a className="secondary tracked-download" href={'/api/shops/'+encodeURIComponent(shopId)+'/order-tracking/export.csv'}><Download size={16}/>CSV</a>
      </div>
      {error&&<div className="alert error" role="alert">{error}
        {attempt.current&&<button type="button" disabled={busy} onClick={()=>void execute(attempt.current!.kind,attempt.current!.body)}>{t('orders.retry')}</button>}
      </div>}
      {notice&&<div className="alert success" role="status">{notice}</div>}
      <div className="tracked-layout">
        <section className="tracked-order-list" aria-label={t('orders.listLabel')}>
          {loading&&!list&&<p>{t('common.loading')}</p>}
          {list?.items.length===0&&<p className="tracked-empty">{t('orders.none')}</p>}
          {attention==='RESERVATION_EXPIRED'&&collection?.active&&active&&<div className="tracked-expiry-batch">
            <strong>{language==='bn'?'একসাথে রিজার্ভ মুক্ত করুন':'Batch release expired reservations'}</strong>
            <small>{language==='bn'?'সর্বোচ্চ ১০টি অর্ডার নির্বাচন করুন। শুধু নির্বাচিত অর্ডার বাতিল হবে; টাকা বা মোট স্টক পরিবর্তন হবে না।':'Select up to 10 orders. Only selected orders will be cancelled; no money or total stock quantity changes.'}</small>
            <label>{language==='bn'?'বাতিলের কারণ':'Cancellation reason'}<input value={expiryReason} maxLength={300} disabled={expiryPending||busy} onChange={e=>setExpiryReason(e.target.value)}/></label>
            <button type="button" className="primary" disabled={loading||busy||Boolean(attempt.current)||returnOpen||partialOpen||(!expiryPending&&(Object.keys(expirySelected).length===0||expiryReason.trim().length<8))} onClick={()=>void releaseExpiredBatch()}>{expiryPending?(language==='bn'?'একই ব্যাচ রিট্রাই করুন':'Retry same batch'):(language==='bn'?`${number(Object.keys(expirySelected).length)}টি নির্বাচিত রিজার্ভ মুক্ত করুন`:`Release ${Object.keys(expirySelected).length} selected`)}</button>
          </div>}
          {list?.items.map(item=><div key={item.invoiceId} className={attention==='RESERVATION_EXPIRED'?'tracked-expiry-row':undefined}>
            {attention==='RESERVATION_EXPIRED'&&collection?.active&&active&&item.reservationExpiryEligible&&item.reservationExpiresOn&&<label className="tracked-expiry-select"><input type="checkbox" aria-label={(language==='bn'?'নির্বাচন করুন #':'Select #')+item.invoiceNumber} checked={Boolean(expirySelected[item.invoiceId])} disabled={frozen||loading||(!expirySelected[item.invoiceId]&&Object.keys(expirySelected).length>=10)} onChange={e=>setExpirySelected(old=>{const next={...old};if(e.target.checked){if(Object.keys(next).length<10)next[item.invoiceId]=item.reservationExpiresOn!;}else delete next[item.invoiceId];return next;})}/></label>}
            <button type="button" className={'tracked-list-item'+(order?.invoiceId===item.invoiceId?' selected':'')} onClick={()=>void selectOrder(item.invoiceId)} disabled={frozen}>
            <span className="tracked-list-heading"><b>#{item.invoiceNumber}</b><small>{item.createdAt.slice(0,10)}</small></span>
            <strong>{item.customerName}</strong><small>{item.customerPhone}</small>
            <span className="tracked-list-bottom"><span className={item.status==='POSTED'&&item.dueMinor>0?'tracked-due':''}>{String(item.status)==='REFUNDED'?t('orders.refundedNoDue'):item.status==='VOIDED'?t('orders.voidedNoDue'):t('orders.due')+' '+formatBDT(item.dueMinor)}</span><span>{item.status!=='POSTED'?t('orders.deliveryStopped'):deliveryLabel(item.deliveryStatus,language)}</span></span>
          </button></div>)}
          {list&&<div className="tracked-pagination"><small>{number(list.total)} {t('orders.count')}</small>
            <button type="button" disabled={loading||expiryPending||page<=1} onClick={()=>{setPage(page-1);void refresh(page-1,searched,attention);}}>{t('common.previous')}</button>
            <span>{page}</span><button type="button" disabled={loading||expiryPending||!list.hasNext} onClick={()=>{setPage(page+1);void refresh(page+1,searched,attention);}}>{t('common.next')}</button>
          </div>}
        </section>
        <section className="tracked-order-detail" aria-label={t('orders.select')}>
          {!selected?<div className="tracked-empty"><ClipboardList size={28}/><p>{t('orders.selectInstruction')}</p></div>:<>
            <div className="tracked-detail-heading"><div><small>{t('orders.memo')} #{order!.invoiceNumber}</small><h2>{order!.customerName}</h2><p>{order!.customerPhone}</p></div>
              <div className="tracked-print-settings"><small>{t('orders.paper')}: {paper}</small>
              <button type="button" className="secondary" onClick={()=>print('invoice')}><Printer size={15}/>{t(returned?'orders.originalMemo':'orders.memo')}</button></div></div>
            <div className="tracked-summary-grid">
              <span>{t(returned?'orders.originalBill':'orders.total')}: <b>{formatBDT(order!.totalMinor)}</b></span><span>{t(returned?'orders.originalReceived':'orders.received')}: <b>{formatBDT(order!.receivedMinor)}</b></span>
              <span>{t('orders.due')}: <b>{formatBDT(order!.dueMinor)}</b></span><span>{t('orders.delivery')}: <b>{returned?'ফেরত':order!.status==='VOIDED'?'বাতিল':deliveryLabel(order!.deliveryStatus,language)}</b></span>
            </div>
            {INVOICE_LINK_UI_ENABLED&&<CustomerInvoiceLinkControls key={shopId+'-'+order!.invoiceId}
              shopId={shopId} invoiceId={order!.invoiceId} invoiceStatus={order!.status}
              active={active}/>}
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
                <div><span>{t('orders.collectedProgress')}</span><b>{paymentPercent}%</b></div>
                <progress aria-label={t('orders.collectedProgress')} value={paymentPercent} max={100}/>
                <small>{formatBDT(order!.receivedMinor)} আদায় · {formatBDT(order!.dueMinor)} বাকি</small>
              </div>
              {deliverable.length>0&&<div className="tracked-progress-card">
                <div><span>{t('orders.handoverTitle')}</span><b>{deliveryPercent}%</b></div>
                <progress aria-label={t('orders.deliveredProgress')} value={deliveryPercent} max={100}/>
                <small>{numberText(deliveredQty)} / {numberText(totalQty)} পিস বা ইউনিট দেওয়া</small>
              </div>}
            </div>}
            <p className="tracked-dates">{order!.paymentDueOn?'টাকা দেওয়ার দিন: '+order!.paymentDueOn+' · ':''}{order!.expectedDeliveryOn?'পণ্য দেওয়ার দিন: '+order!.expectedDeliveryOn:''}</p>
            {order!.reservationExpiresOn&&<p className="tracked-dates">{language==='bn'?'রিজার্ভের শেষ দিন: ':'Reservation valid through: '}{order!.reservationExpiresOn}{order!.autoReleaseReservation&&<small> · {language==='bn'?'স্বয়ংক্রিয় মুক্তির অনুমতি আছে':'Automatic release authorized'}</small>}
              {order!.reservationExpiryDue?' · '+(language==='bn'?'মেয়াদ পার হয়েছে':'Expired'):''}</p>}
            {editable&&order!.reservationExpiryEligible===true&&order!.receivedMinor===0&&deliverable.every(l=>(trackedQuantityMilli(l.deliveredQuantity)??0n)===0n)&&
              <button type="button" className="secondary" disabled={busy||(frozen&&attempt.current?.kind!=='cancel')} onClick={()=>cancel(true)}>
                {language==='bn'?'মেয়াদোত্তীর্ণ রিজার্ভ মুক্ত করুন':'Release expired reservation'}
              </button>}
            {order!.status==='VOIDED'&&<p className="tracked-cancelled">{t('orders.cancelled')}</p>}
            {g16Ui&&editable&&order!.dueMinor>0&&<section className="tracked-action-panel" aria-label="Collection source">
              <h3>{language==='bn'?'টাকা আদায়ের তথ্য':'Collection details'}</h3>
              <button type="button" className="secondary" disabled={frozen} onClick={()=>setCollectionRefresh(v=>v+1)}>{language==='bn'?'শাখা ও শিফট রিফ্রেশ':'Refresh branch and shift'}</button>
              {!collection&&<p role={collectionError?'alert':'status'}>{collectionError||(language==='bn'?'শিফট যাচাই হচ্ছে…':'Verifying shift…')}</p>}
              {collection?.active&&<>
                {paymentMethod==='CASH'?<p role="status">{language==='bn'?'খোলা ক্যাশ শিফট: ':'Open cash shift: '}{collection.shift?(collection.branches.find(b=>b.id===collection.shift?.branchId)?.name??'—')+' · '+collection.shift.id.slice(0,8):(language==='bn'?'নেই':'None')}</p>:
                  <label>{language==='bn'?'আদায়ের শাখা':'Collection branch'}<select aria-label="Collection branch" disabled={frozen} value={collectionBranch} onChange={e=>setCollectionBranch(e.target.value)}><option value="">{language==='bn'?'নির্বাচন করুন':'Select branch'}</option>{collection.branches.map(b=><option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>}
              </>}
            </section>}
            <div className="tracked-fields two tracked-action-panels">
              {order!.dueMinor>0&&editable&&<form className="tracked-action-panel" onSubmit={paymentSubmit}>
                <h3><Wallet size={16}/>{t('orders.collectTitle')}</h3>
                <label>{t('orders.collectAmount')}<input type="number" min=".01" step=".01" required disabled={frozen} value={paymentAmount} placeholder={(order!.dueMinor/100).toFixed(2)} onChange={e=>setPaymentAmount(e.target.value)}/></label>
                <label>{t('orders.paymentMethod')}<select disabled={frozen} value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value as OrderPaymentMethod)}>
                  <option value="CASH">{t('orders.cash')}</option><option value="MANUAL_MOBILE">{t('orders.mobileBank')}</option><option value="MANUAL_BANK">{t('orders.bank')}</option></select></label>
                <label>{t('orders.reference')}<input disabled={frozen} value={reference} onChange={e=>setReference(e.target.value)} maxLength={160}/></label>
                <button className="primary" type="submit" disabled={busy}>{t(attempt.current?.kind==='payment'?'orders.collectRetry':'orders.collect')}</button>
              </form>}
              {order!.lineItems.some(l=>l.requiresDelivery&&remaining(l)>0)&&editable&&<form className="tracked-action-panel" onSubmit={handoverSubmit}>
                <h3><PackageCheck size={16}/>{t('orders.handoverTitle')}</h3>
                <p className="tracked-field-note">{t('orders.handoverNote')}</p>
                {!!crossSources.length&&<label>{language==='bn'?'প্রকৃত হস্তান্তরের শাখা':'Physical handover branch'}
                  <select required disabled={frozen} value={handoverBranch} onChange={e=>chooseHandoverBranch(e.target.value)}>
                    <option value="">{language==='bn'?'শাখা নির্বাচন করুন':'Select branch'}</option>
                    {handoverBranches.map(([id,name])=><option key={id} value={id}>{name}</option>)}
                  </select>
                </label>}
                {order!.lineItems.filter(l=>l.requiresDelivery&&remaining(l)>0&&handoverLineAllowed(l.id)).map(l=><div key={l.id}>
                  <label>{l.description} {crossSources.find(s=>s.invoiceLineId===l.id)?.locationName&&' · '+crossSources.find(s=>s.invoiceLineId===l.id)?.locationName} (বাকি {numberText(remaining(l))})
                    <input type="number" min="0" max={remaining(l)} step={l.reservedPieces>0?'1':'0.001'}
                      disabled={frozen} value={quantities[l.id]??numberText(remaining(l))}
                      onChange={e=>setQuantities(v=>({...v,[l.id]:e.target.value,}))}/>
                  </label>
                  {l.productId&&<SerialSelection shopId={shopId} productId={l.productId}
                    invoiceLineId={l.id} packInvoice={Boolean(l.sealedPackGroups?.length)} state="ALLOCATED" quantity={quantities[l.id]??numberText(remaining(l))}
                    sellingFactor={l.sellingUnitId?(l.sellingFactor??'0'):'1'}
                    value={serialByLine[l.id]??[]} disabled={frozen} label={l.description+' · Handover serials'}
                    onChange={serials=>setSerialByLine(v=>({...v,[l.id]:serials}))}/>}
                </div>)}
                <label>{t('orders.recipient')}<input disabled={frozen} value={recipient} onChange={e=>setRecipient(e.target.value)} maxLength={120}/></label>
                {g16Ui&&collection?.active&&order!.dueMinor>0&&<label>{language==='bn'?'ডেলিভারির সঙ্গে আদায় (ঐচ্ছিক)':'Collect with handover (optional)'}<input aria-label="Handover payment" type="number" min="0.01" step="0.01" max={(order!.dueMinor/100).toFixed(2)} disabled={frozen} value={handoverPayment} onChange={e=>setHandoverPayment(e.target.value)}/><small>{language==='bn'?'উপরের আদায় পদ্ধতি ও শাখা ব্যবহার হবে।':'Uses the collection method and source above.'}</small></label>}
                <button className="primary" type="submit" disabled={busy||!!crossSources.length&&!handoverBranch&&!attempt.current}>{t(attempt.current?.kind==='handover'?'orders.handoverRetry':'orders.handover')}</button>
                {order!.deliveryStage==='PENDING'&&<button className="secondary" type="button" disabled={frozen} onClick={()=>void execute('ready',{})}><Check size={14}/>{t('orders.ready')}</button>}
              </form>}
            </div>
            {editable&&order!.receivedMinor===0&&order!.lineItems.every(l=>Number(l.deliveredQuantity)===0)&&
              <div>
                {g16Ui&&collection?.active&&!order!.lineItems.some(l=>!!l.productId||l.requiresDelivery)&&<label>{language==='bn'?'বাতিলের শাখা':'Cancellation branch'}<select aria-label="Cancellation branch" disabled={frozen} value={cancelBranch} onChange={e=>setCancelBranch(e.target.value)}><option value="">{language==='bn'?'নির্বাচন করুন':'Select branch'}</option>{collection.branches.map(b=><option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}</select></label>}
                <button type="button" className="tracked-cancel-btn" disabled={busy||(frozen&&attempt.current?.kind!=='cancel')} onClick={()=>cancel()}>{t('orders.cancelOrder')}</button>
              </div>}
            {role==='OWNER'&&<PharmacyInvoiceHistory key={order!.invoiceId} shopId={shopId} invoiceId={order!.invoiceId} revision={order!.updatedAt}/>}
            <div className="tracked-history">
              <h3>{t('orders.paymentHistory')}</h3>
              {selected.payments.length===0&&<p>{t('orders.noPayments')}</p>}
              {selected.payments.map(p=><div className="tracked-history-row" key={p.id}>
                <span>{p.receivedOn} · {p.method} <b>{formatBDT(p.amountMinor)}</b></span><button type="button" className="secondary" onClick={()=>print('payment',p.id)}><Printer size={14}/>{t('orders.receipt')}</button>
              </div>)}
              {selected.g16RefundAllocation&&<section aria-label={language==='bn'?'মূল payment refund history':'Original payment refund history'}>
                <h3>{language==='bn'?'মূল আদায়ের বিপরীতে রিফান্ড ইতিহাস':'Original payment refund history'}</h3>
                {selected.g16RefundAllocation.history.map(x=><div className="tracked-history-row" key={x.refundId+':'+x.paymentId}>
                  <span>{x.recordedAt.slice(0,10)} · {language==='bn'?'আদায়':'Payment'} {x.paymentId.slice(0,8)} · {language==='bn'?'রিফান্ড':'Refund'} {x.refundId.slice(0,8)} · <b>{formatBDT(x.amountMinor)}</b></span>
                </div>)}
                {!selected.g16RefundAllocation.historyComplete&&<p role="status">{language==='bn'?'পুরোনো উৎস অসম্পূর্ণ; পূর্ণ payment attribution অনির্ধারিত।':'Incomplete original source history; complete payment attribution is unknown.'}</p>}
              </section>}
              {role==='OWNER'&&active&&selected.g16RefundAllocation&&<PaymentCorrectionReview key={shopId+':'+selected.order.invoiceId} shopId={shopId} invoiceId={selected.order.invoiceId} evidence={selected.g16RefundAllocation} language={language}/>}
              <h3>{t('orders.deliveryHistory')}</h3>
              {selected.handovers.length===0&&<p>{t('orders.noHandovers')}</p>}
              {selected.handovers.map(h=><div className="tracked-history-row" key={h.id}>
                <span>{h.handedOverOn} · {h.items.length}টি লাইন</span><button type="button" className="secondary" onClick={()=>print('handover',h.id)}><Printer size={14}/>{t('orders.challan')}</button>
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
