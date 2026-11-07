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
}|{
  confirmed:true;scope:'FULL_RETURN';reason:string;
  expectedCreditMinor:number;refundAmountMinor:number;method?:OrderPaymentMethod;reference?:string;
  receivedItems:Array<{invoiceLineId:string;quantity:string;inspected:true}>;
};
type ReturnResultBase={
  returnId:string;invoiceId:string;status:'REFUNDED';
  creditMinor:number;refundAmountMinor:number;dueMinor:0;
  reference:string|null;recordedAt:string;externalReversalExecuted:false;
  releasedByProduct:Array<{productId:string;pieces:number}>;replayed:boolean;
};
export type TrackedReturnRecord=ReturnResultBase&(
  {scope:'FULL_UNDELIVERED';refundId:string;method:OrderPaymentMethod;
   recordedOnly:true;physicalRestockedPieces:0}
  |{scope:'FULL_RETURN';refundId:string|null;method:OrderPaymentMethod|null;
   recordedOnly:boolean;physicalRestockedPieces:number;
   restockedByProduct:Array<{productId:string;pieces:number}>}
);
export type TrackedReturnMode=TrackedReturnInput['scope'];
/** Exact thousandths, never use floating point for return/stock eligibility. */
export function trackedQuantityMilli(value:string):bigint|null{
  if(typeof value!=='string'||!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(value))return null;
  const [whole,decimal='']=value.split('.');
  return BigInt(whole)*1000n+BigInt(decimal.padEnd(3,'0'));
}
/** Fail-closed client preflight. Backend revalidates everything in scoped PG transaction. */
export function trackedReturnAvailability(detail:TrackedOrderDetailResponse,role:'OWNER'|'CASHIER',active:boolean):
  {enabled:boolean;reason:string;mode:TrackedReturnMode|null}{
  const deny=(reason:string)=>({enabled:false,reason,mode:null});
  if(role!=='OWNER')return deny('ট্র্যাক করা মেমোর রিটার্ন কেবল মালিক করতে পারবেন।');
  if(!active)return deny('সাবস্ক্রিপশন সক্রিয় করে মেমোটি আবার খুলুন।');
  const order=detail.order;
  if(order.status!=='POSTED')return deny('এই মেমো বন্ধ বা ফেরত হয়েছে। ইতিহাস যাচাই করুন; নতুন রিটার্ন করবেন না।');
  if(order.creditAdjustmentMinor===undefined||order.refundedMinor===undefined||
    order.netReceivedMinor===undefined||order.adjustedTotalMinor===undefined)
    return deny('সার্ভারে নিরাপদ রিটার্ন সুবিধা চালু নেই বা যাচাই হয়নি। মেমো নম্বর দিয়ে সহায়তায় যোগাযোগ করুন।');
  const total=order.totalMinor,paid=order.receivedMinor,due=order.dueMinor;
  if(!Number.isSafeInteger(total)||total<=0||!Number.isSafeInteger(paid)||paid<0||paid>total||
    !Number.isSafeInteger(due)||due!==total-paid||
    !Number.isSafeInteger(order.discountMinor)||order.discountMinor<0||
    order.creditAdjustmentMinor!==0||order.refundedMinor!==0||
    order.netReceivedMinor!==paid||order.adjustedTotalMinor!==total||
    !['PENDING','READY','PARTIAL','FULFILLED'].includes(order.deliveryStage)||
    order.paymentStatus!==(paid===0?'UNPAID':paid===total?'PAID':'PARTIAL'))
    return deny('টাকা বা অর্ডারের হিসাব মিলছে না। মেমোটি আবার খুলুন; অমিল থাকলে সহায়তায় যোগাযোগ করুন।');
  const lines=order.lineItems;
  if(!Array.isArray(lines)||lines.length<1||lines.length>50||
    lines.some(l=>!l.requiresDelivery||!Number.isSafeInteger(l.lineTotalMinor)||l.lineTotalMinor<0)||
    new Set(lines.map(l=>l.id)).size!==lines.length||
    lines.reduce((sum,l)=>sum+BigInt(l.lineTotalMinor),0n)-BigInt(order.discountMinor)!==BigInt(total)||
    !Array.isArray(detail.payments)||detail.payments.some(p=>!Number.isSafeInteger(p.amountMinor)||p.amountMinor<=0)||
    detail.payments.reduce((sum,p)=>sum+BigInt(p.amountMinor),0n)!==BigInt(paid))
    return deny('মূল বিল, কিস্তি বা পণ্যের হিসাব মিলছে না। মেমোটি আবার খুলুন; সহায়তায় যোগাযোগ করুন।');
  const delivered=new Map<string,bigint>(),totalQuantities=new Map<string,bigint>();
  let allDelivered=true,hasDelivered=false,reserved=0n;
  for(const line of lines){
    const original=trackedQuantityMilli(line.quantity),handed=trackedQuantityMilli(line.deliveredQuantity);
    if(original===null||handed===null||original<=0n||handed>original||
      !Number.isSafeInteger(line.reservedPieces)||line.reservedPieces<0)
      return deny('ডেলিভারি বা রিজার্ভের পরিমাণ যাচাই করা যায়নি। সহায়তায় যোগাযোগ করুন।');
    delivered.set(line.id,handed);totalQuantities.set(line.id,original);
    hasDelivered ||= handed>0n;
    allDelivered &&= handed===original;
    reserved+=BigInt(line.reservedPieces);
  }
  if(reserved>BigInt(Number.MAX_SAFE_INTEGER))
    return deny('রিজার্ভের পরিমাণ নিরাপদ সীমার বাইরে।');
  if(!Array.isArray(detail.handovers))return deny('ডেলিভারি ইতিহাস যাচাই করা যায়নি।');
  const ledger=new Map<string,bigint>();
  for(const handover of detail.handovers){
    if(!Array.isArray(handover.items)||!handover.items.length)
      return deny('ডেলিভারি ইতিহাস অসম্পূর্ণ। মেমোটি আবার খুলুন।');
    for(const item of handover.items){
      if(!delivered.has(item.invoiceLineId))return deny('ডেলিভারি ইতিহাসে অচেনা পণ্য পাওয়া গেছে।');
      const amount=trackedQuantityMilli(item.quantity);
      if(amount===null||amount<=0n)return deny('ডেলিভারি ইতিহাসের পরিমাণ অবৈধ।');
      ledger.set(item.invoiceLineId,(ledger.get(item.invoiceLineId)??0n)+amount);
    }
  }
  if(lines.some(l=>(ledger.get(l.id)??0n)!==delivered.get(l.id)))
    return deny('ডেলিভারি হিসাব মূল হস্তান্তর রেকর্ডের সঙ্গে মিলছে না। মেমোটি আবার খুলুন।');
  if(order.deliveryStatus!==(allDelivered?'DELIVERED':hasDelivered?'PARTIAL':'NOT_DELIVERED')||
    (!hasDelivered&&!['PENDING','READY'].includes(order.deliveryStage))||
    (hasDelivered&&!allDelivered&&order.deliveryStage!=='PARTIAL')||
    (allDelivered&&order.deliveryStage!=='FULFILLED'))
    return deny('অর্ডারের ডেলিভারি অবস্থা যাচাই করা যায়নি।');
  if(paid===0&&!hasDelivered)
    return deny('টাকা বা পণ্য কোনোটিই দেওয়া হয়নি। রিটার্ন নয়, নিচের সাধারণ Cancel ব্যবহার করুন।');
  return {enabled:true,reason:'',mode:paid===total&&!hasDelivered?'FULL_UNDELIVERED':'FULL_RETURN'};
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
  // A malformed 2xx is an UNKNOWN outcome; the caller must preserve key/body and retry.
  const validProducts=(parts:unknown):parts is Array<{productId:string;pieces:number}>=>
    Array.isArray(parts)&&parts.every(p=>p&&typeof p.productId==='string'&&p.productId.length>0&&
      Number.isSafeInteger(p.pieces)&&p.pieces>=0);
  const sum=(parts:Array<{pieces:number}>)=>parts.reduce((n,p)=>n+BigInt(p.pieces),0n);
  if(!result||result.invoiceId!==id||result.status!=='REFUNDED'||result.scope!==body.scope||
    typeof result.replayed!=='boolean'||result.creditMinor!==body.expectedCreditMinor||
    result.refundAmountMinor!==body.refundAmountMinor||result.dueMinor!==0||
    result.reference!==(body.reference??null)||
    result.externalReversalExecuted!==false||
    typeof result.returnId!=='string'||!result.returnId||
    typeof result.recordedAt!=='string'||!Number.isFinite(Date.parse(result.recordedAt))||
    !validProducts(result.releasedByProduct)||sum(result.releasedByProduct)>BigInt(Number.MAX_SAFE_INTEGER)||
    !Number.isSafeInteger(result.physicalRestockedPieces)||result.physicalRestockedPieces<0)
    throw new Error('রিটার্নের নিশ্চিত ফল পাওয়া যায়নি');
  if(body.scope==='FULL_UNDELIVERED'){
    if(result.scope!=='FULL_UNDELIVERED'||result.recordedOnly!==true||result.method!==body.method||
      typeof result.refundId!=='string'||!result.refundId||result.physicalRestockedPieces!==0)
      throw new Error('রিটার্নের নিশ্চিত ফল পাওয়া যায়নি');
  }else{
    if(result.scope!=='FULL_RETURN'||result.method!==(body.method??null)||
      result.recordedOnly!==(body.refundAmountMinor>0)||
      (body.refundAmountMinor>0?(typeof result.refundId!=='string'||!result.refundId):result.refundId!==null)||
      !validProducts(result.restockedByProduct)||
      sum(result.restockedByProduct)!==BigInt(result.physicalRestockedPieces)||
      (!body.receivedItems.length&&result.physicalRestockedPieces!==0))
      throw new Error('রিটার্নের নিশ্চিত ফল পাওয়া যায়নি');
  }
  return result;
}
