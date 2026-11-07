import type {
  CreateTrackedOrderInput, TrackedOrderDetailResponse as BaseOrderDetailResponse, TrackedOrderListResponse,
  TrackedOrderFinancialSummary, TrackedOrderHandoverInput, OrderPaymentMethod,
  OrderHandoverMethod
} from '../shared/order-delivery-contract.js';
import type {PrintPaper} from '../shared/print-profile-contract.js';

// A01's additive detail fields. Older servers omit them and remain fail-closed.
// Shared DTO/status integration remains owned by A00.
export type TrackedOrderDetailResponse=BaseOrderDetailResponse&{
  order:{creditAdjustmentMinor?:number;refundedMinor?:number;netReceivedMinor?:number;adjustedTotalMinor?:number};
};
export type {TrackedOrderListResponse, TrackedOrderFinancialSummary};
export type TrackedReturnInput={
  confirmed:true;scope:'FULL_UNDELIVERED';reason:string;
  expectedCreditMinor:number;refundAmountMinor:number;method:OrderPaymentMethod;reference?:string;
};
export type TrackedReturnRecord={
  returnId:string;invoiceId:string;status:'REFUNDED';scope:'FULL_UNDELIVERED';
  creditMinor:number;refundAmountMinor:number;dueMinor:0;refundId:string;
  method:OrderPaymentMethod;reference:string|null;recordedAt:string;
  recordedOnly:true;externalReversalExecuted:false;physicalRestockedPieces:0;
  releasedByProduct:Array<{productId:string;pieces:number}>;replayed:boolean;
};
export function trackedReturnAvailability(detail:TrackedOrderDetailResponse,role:'OWNER'|'CASHIER',active:boolean){
  if(role!=='OWNER')return {enabled:false,reason:'ট্র্যাক করা মেমোর রিটার্ন কেবল মালিক করতে পারবেন।'};
  if(!active)return {enabled:false,reason:'সাবস্ক্রিপশন সক্রিয় করে মেমোটি আবার খুলুন।'};
  const order=detail.order;
  if(order.status!=='POSTED')return {enabled:false,reason:'এই মেমো বন্ধ বা ফেরত হয়েছে। ইতিহাস যাচাই করুন; নতুন রিটার্ন করবেন না।'};
  if(order.creditAdjustmentMinor===undefined||order.refundedMinor===undefined||
    order.netReceivedMinor===undefined||order.adjustedTotalMinor===undefined)
    return {enabled:false,reason:'সার্ভারে নিরাপদ রিটার্ন সুবিধা চালু নেই বা যাচাই হয়নি। রিফান্ড সর্বোচ্চ / credit সমন্বয় যাচাই হয়নি। মেমো নম্বর দিয়ে মালিক/সহায়তায় যোগাযোগ করুন; সুবিধা চালু হলে মেমোটি আবার খুলুন।'};
  if(!Number.isSafeInteger(order.totalMinor)||order.totalMinor<=0||order.totalMinor>1_000_000_000_000||
    order.receivedMinor!==order.totalMinor||order.dueMinor!==0||
    !['PENDING','READY'].includes(order.deliveryStage)||order.deliveryStatus!=='NOT_DELIVERED'||order.paymentStatus!=='PAID'||
    !order.lineItems.length||detail.handovers.length>0||
    order.lineItems.some(l=>!l.requiresDelivery||!/^0(?:\.0{1,3})?$/.test(l.deliveredQuantity)||!Number.isSafeInteger(l.reservedPieces)||l.reservedPieces<0))
    return {enabled:false,reason:'শুধু পুরো টাকা পাওয়া, একটিও পণ্য না দেওয়া মেমোর পূর্ণ রিটার্ন সমর্থিত। আংশিক টাকা, হস্তান্তরিত পণ্য বা সেবার জন্য সহায়তায় যোগাযোগ করুন; সাধারণ বিলের রিফান্ড দিয়ে এটি করবেন না।'};
  if(order.creditAdjustmentMinor!==0||order.refundedMinor!==0||order.netReceivedMinor!==order.receivedMinor||order.adjustedTotalMinor!==order.totalMinor||
    !Number.isSafeInteger(order.discountMinor)||order.discountMinor<0||
    order.lineItems.some(l=>!Number.isSafeInteger(l.lineTotalMinor)||l.lineTotalMinor<0)||
    order.lineItems.reduce((sum,l)=>sum+BigInt(l.lineTotalMinor),0n)-BigInt(order.discountMinor)!==BigInt(order.totalMinor)||
    detail.payments.some(p=>!Number.isSafeInteger(p.amountMinor)||p.amountMinor<=0)||
    detail.payments.reduce((sum,p)=>sum+BigInt(p.amountMinor),0n)!==BigInt(order.receivedMinor)||
    order.lineItems.reduce((sum,l)=>sum+BigInt(l.reservedPieces),0n)>BigInt(Number.MAX_SAFE_INTEGER))
    return {enabled:false,reason:'টাকা বা রিজার্ভের হিসাব মিলছে না। মেমোটি আবার খুলুন; অমিল থাকলে সহায়তায় যোগাযোগ করুন।'};
  return {enabled:true,reason:''};
}
export const dhakaDate=()=>new Date(Date.now()+6*60*60*1000).toISOString().slice(0,10);
export const newOrderKey=()=>crypto.randomUUID();
export async function getSavedOrderPaper(shopId:string):Promise<PrintPaper>{
  const result=await orderApi<{defaultPaper?:PrintPaper}>(shopId,'/receipt-settings');
  const choice=result.defaultPaper;
  return choice&&(['POS58','POS80','A4','A5','LETTER'] as string[]).includes(choice)?choice:'POS80';
}
export class OrderRequestError extends Error{
  constructor(message:string,readonly status:number,readonly code?:string){super(message);this.name='OrderRequestError';}
}

export async function orderApi<T>(shopId:string,path:string,options:{method?:'GET'|'POST';body?:unknown;key?:string}={}):Promise<T>{
  const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+path,{
    method:options.method??'GET',credentials:'same-origin',cache:'no-store',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',...(options.key?{'idempotency-key':options.key}:{})},
    ...(options.body===undefined?{}:{body:JSON.stringify(options.body)})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok){
    const info=result as {message?:string;code?:string};
    throw new OrderRequestError((info.message||'অনুরোধ ব্যর্থ হয়েছে')+(info.code?' ('+info.code+')':''),response.status,info.code);
  }
  return result as T;
}
export type CreateOrderReply=TrackedOrderDetailResponse&{replayed?:boolean;newPaymentId?:string;newHandoverId?:string};
export function createTrackedOrder(shopId:string,body:CreateTrackedOrderInput,key:string){
  return orderApi<CreateOrderReply>(shopId,'/orders',{method:'POST',body,key});
}
export type OrderAttentionFilter='ALL'|'DUE'|'DELIVERY'|'OVERDUE'|'COMPLETED';
export function listTrackedOrders(shopId:string,query:string,page=1,attention:OrderAttentionFilter='ALL'){
  return orderApi<TrackedOrderListResponse>(shopId,'/orders?q='+encodeURIComponent(query)+'&page='+page+'&limit=25'+(attention==='ALL'?'':'&attention='+attention));
}
export function getTrackedOrder(shopId:string,id:string){
  return orderApi<TrackedOrderDetailResponse>(shopId,'/orders/'+encodeURIComponent(id));
}
export function getOrderSummary(shopId:string){
  return orderApi<TrackedOrderFinancialSummary>(shopId,'/order-tracking/summary');
}
export function collectTrackedPayment(shopId:string,id:string,amountMinor:number,method:OrderPaymentMethod,reference:string,key:string){
  return orderApi<CreateOrderReply>(shopId,'/orders/'+encodeURIComponent(id)+'/payments',{
    method:'POST',key,body:{amountMinor,method,receivedOn:dhakaDate(),...(reference.trim()?{reference:reference.trim()}:{})}
  });
}
export function handoverTrackedOrder(shopId:string,id:string,body:TrackedOrderHandoverInput,key:string){
  return orderApi<CreateOrderReply>(shopId,'/orders/'+encodeURIComponent(id)+'/handovers',{method:'POST',body,key});
}
export function readyTrackedOrder(shopId:string,id:string,key:string){
  return orderApi<CreateOrderReply>(shopId,'/orders/'+encodeURIComponent(id)+'/ready',{method:'POST',body:{},key});
}
export function cancelTrackedOrder(shopId:string,id:string,reason:string,key:string){
  return orderApi<CreateOrderReply>(shopId,'/orders/'+encodeURIComponent(id)+'/cancel',{method:'POST',body:{reason},key});
}
export type DraftChoice={
  lines:Array<{description:string;quantity:string;unitPriceMinor:number;productId?:string;requiresDelivery:boolean}>;
  customerName:string;customerPhone:string;customerAddress?:string;customerId?:string;
  payment:'FULL'|'PARTIAL'|'NONE';partialMinor:number;method:OrderPaymentMethod;
  delivery:OrderHandoverMethod;expectedDate:string;paymentDueDate:string;deliveryNote:string;totalMinor:number;
  discount?:CreateTrackedOrderInput['discount'];
};
export function buildTrackedDraft(draft:DraftChoice,today:string):CreateTrackedOrderInput{
  if(!draft.customerName.trim()||!draft.customerPhone.trim())throw Error('বাকি বা পরে ডেলিভারির জন্য গ্রাহকের নাম ও মোবাইল নম্বর দিন।');
  if(draft.lines.length===0||draft.totalMinor<=0)throw Error('আগে অন্তত একটি বৈধ পণ্য বা সেবা যোগ করুন।');
  if(draft.lines.some(line=>line.productId&&!line.requiresDelivery))
    throw Error('সেভ করা পণ্যকে সেবা চিহ্নিত করে স্টক/ডেলিভারি এড়ানো যাবে না।');
  if(draft.delivery!=='TAKE_NOW'&&!draft.expectedDate)throw Error('পণ্য দেওয়ার তারিখ নির্বাচন করুন।');
  if(draft.payment==='PARTIAL'&&(draft.partialMinor<=0||draft.partialMinor>=draft.totalMinor))
    throw Error('আংশিক পেমেন্ট শূন্যের বেশি এবং মোট বিলের কম হতে হবে।');
  const paid=draft.payment==='FULL'?draft.totalMinor:draft.payment==='NONE'?0:draft.partialMinor;
  return {
    customer:{...(draft.customerId?{id:draft.customerId}:{}),name:draft.customerName.trim(),phone:draft.customerPhone.trim(),address:draft.customerAddress?.trim()||null},
    lines:draft.lines,
    ...(draft.discount?{discount:draft.discount}:{}),
    handoverMethod:draft.delivery,
    ...(draft.delivery==='TAKE_NOW'?{}:{expectedDeliveryOn:draft.expectedDate}),
    ...(draft.paymentDueDate?{paymentDueOn:draft.paymentDueDate}:{}),
    ...(draft.deliveryNote.trim()?{deliveryNote:draft.deliveryNote.trim()}:{}),
    initialPayments:paid>0?[{amountMinor:paid,method:draft.method,receivedOn:today}]:[]
  };
}

export async function returnTrackedOrder(shopId:string,id:string,body:TrackedReturnInput,key:string){
  const result=await orderApi<TrackedReturnRecord>(shopId,'/orders/'+encodeURIComponent(id)+'/returns',{method:'POST',body,key});
  // A malformed success is an unknown outcome. Keep the original attempt for replay.
  if(result.invoiceId!==id||result.status!=='REFUNDED'||result.scope!=='FULL_UNDELIVERED'||typeof result.replayed!=='boolean'||
    result.method!==body.method||result.reference!==(body.reference??null)||
    result.creditMinor!==body.expectedCreditMinor||result.refundAmountMinor!==body.refundAmountMinor||result.dueMinor!==0||
    result.recordedOnly!==true||result.externalReversalExecuted!==false||result.physicalRestockedPieces!==0||
    typeof result.returnId!=='string'||!result.returnId||typeof result.refundId!=='string'||!result.refundId||
    !Number.isFinite(Date.parse(result.recordedAt))||!Array.isArray(result.releasedByProduct)||
    result.releasedByProduct.some(p=>typeof p.productId!=='string'||!Number.isSafeInteger(p.pieces)||p.pieces<0)||
    result.releasedByProduct.reduce((sum,p)=>sum+BigInt(p.pieces),0n)>BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error('রিটার্নের নিশ্চিত ফল পাওয়া যায়নি');
  return result;
}
