import type {
  CreateTrackedOrderInput, TrackedOrderDetailResponse, TrackedOrderListResponse,
  TrackedOrderFinancialSummary, TrackedOrderHandoverInput, OrderPaymentMethod,
  OrderHandoverMethod
} from '../shared/order-delivery-contract.js';
import type {PrintPaper} from '../shared/print-profile-contract.js';

export type {TrackedOrderDetailResponse, TrackedOrderListResponse, TrackedOrderFinancialSummary};
export const dhakaDate=()=>new Date(Date.now()+6*60*60*1000).toISOString().slice(0,10);
export const newOrderKey=()=>crypto.randomUUID();
export async function getSavedOrderPaper(shopId:string):Promise<PrintPaper>{
  const result=await orderApi<{defaultPaper?:PrintPaper}>(shopId,'/receipt-settings');
  const choice=result.defaultPaper;
  return choice&&(['POS58','POS80','A4','A5','LETTER'] as string[]).includes(choice)?choice:'POS80';
}
export class OrderRequestError extends Error{
  constructor(message:string,readonly status:number){super(message);this.name='OrderRequestError';}
}

export async function orderApi<T>(shopId:string,path:string,options:{method?:'GET'|'POST';body?:unknown;key?:string}={}):Promise<T>{
  const response=await fetch('/api/shops/'+encodeURIComponent(shopId)+path,{
    method:options.method??'GET',credentials:'same-origin',
    headers:{'content-type':'application/json','x-ozzyl-client':'1',...(options.key?{'idempotency-key':options.key}:{})},
    ...(options.body===undefined?{}:{body:JSON.stringify(options.body)})
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok){
    const info=result as {message?:string;code?:string};
    throw new OrderRequestError(info.message||('অনুরোধ ব্যর্থ হয়েছে ('+(info.code||response.status)+')'),response.status);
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
