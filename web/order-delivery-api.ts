import type {
  CreateTrackedOrderInput, TrackedOrderDetailResponse as BaseOrderDetailResponse, TrackedOrderListResponse,
  TrackedOrderFinancialSummary, TrackedOrderHandoverInput, OrderPaymentMethod,
  OrderHandoverMethod, OrderPaymentInput
} from '../shared/order-delivery-contract.js';
import type {PrintPaper} from '../shared/print-profile-contract.js';
import {mixedPackRestockBase} from '../shared/tracked-mixed-pack-return.js';

// A01's additive detail fields. Older servers omit them and remain fail-closed.
// Shared DTO/status integration remains owned by A00.
export type TrackedOrderDetailResponse=Omit<BaseOrderDetailResponse,'order'>&{
  order:Omit<BaseOrderDetailResponse['order'],'lineItems'>&{
    creditAdjustmentMinor?:number;refundedMinor?:number;netReceivedMinor?:number;adjustedTotalMinor?:number;
    lineItems:Array<BaseOrderDetailResponse['order']['lineItems'][number]&{
      returnedQuantity?:string;returnedUnhandedQuantity?:string;
      returnedReceivedQuantity?:string;netDeliveredQuantity?:string;
    }>;
  };
};
export type {TrackedOrderListResponse, TrackedOrderFinancialSummary};
export type TrackedPartialItem={
  invoiceLineId:string;quantity:string;receivedQuantity:string;
  inspected:boolean;restockable:boolean;
  originalSaleMovementId?:string;
  originalBatchSaleEventId?:string;
  serialNumbers?:string[];releaseSerialNumbers?:string[];physicalPackIds?:string[];releasePhysicalPackIds?:string[];intactSealsInspected?:true;damagedPackSerialNumbers?:string[];
};
export type RefundPaymentAllocation={paymentId:string;amountMinor:number};
export type OriginalReturnEmiIntent=
 |{action:'RESCHEDULE';planId:string;expectedRevision:number;ownerConfirmed:true;expectedRemainingDueMinor:number;
   terms:{frequency:'WEEKLY'|'MONTHLY';firstDueOn:string;installmentCount:number;reason:string}}
 |{action:'CANCEL';planId:string;expectedRevision:number;ownerConfirmed:true;expectedRemainingDueMinor:0;reason:string};
export type OriginalReturnEmiContext=
 |{schemaReady:false;active:false}
 |{schemaReady:true;active:false}
 |{schemaReady:true;active:true;planId:string;revisionNo:number;
   remainingDueMinor:number;effectiveStatus:string;
   terms:{frequency:'WEEKLY'|'MONTHLY';firstDueOn:string;installmentCount:number}};
export type OriginalReturnEmiSelection={loading:boolean;active:boolean;ready:boolean;
  error:string|null;intent?:OriginalReturnEmiIntent};
export type TrackedPartialReturnInput={
  emiReconciliation?:OriginalReturnEmiIntent;
  refundPaymentAllocations?:RefundPaymentAllocation[];
  confirmed:true;scope:'PARTIAL_ITEMS';reason:string;
  expectedCreditBeforeMinor:number;expectedCreditMinor:number;
  refundAmountMinor:number;method?:OrderPaymentMethod;reference?:string;branchId?:string;cashShiftId?:string;returnLocationId?:string;
  items:TrackedPartialItem[];
};
export type TrackedPartialEffect={
  invoiceLineId:string;releasedPieces:number;restockedPieces:number;
  returnedQuantity:string;receivedQuantity:string;creditMinor:string;
};
export type TrackedPartialReturnRecord={
  scope:'PARTIAL_ITEMS';status:'POSTED'|'REFUNDED';returnId:string;invoiceId:string;
  creditMinor:number;refundAmountMinor:number;
  cumulativeCreditMinor:number;cumulativeRefundMinor:number;
  adjustedTotalMinor:number;netReceivedMinor:number;dueMinor:number;
  refundId:string|null;method:OrderPaymentMethod|null;reference:string|null;
  recordedAt:string;recordedOnly:boolean;externalReversalExecuted:false;
  effects:TrackedPartialEffect[];allReturned:boolean;replayed:boolean;
};
/** Proposed A00 read-only quote contract. NO mutation endpoint is enabled
 * until the authenticated backend returns a validated quote tied to this draft.
 */
export type TrackedPartialQuoteDraft={
  scope:'PARTIAL_ITEMS';items:TrackedPartialItem[];refundAmountMinor:number;
};
export type TrackedPartialQuote={
  scope:'PARTIAL_ITEMS';invoiceId:string;orderUpdatedAt:string;
  expectedCreditBeforeMinor:number;expectedCreditMinor:number;refundAmountMinor:number;
  cumulativeCreditMinor:number;cumulativeRefundMinor:number;
  adjustedTotalMinor:number;netReceivedMinor:number;dueMinor:number;
  allReturned:boolean;items:TrackedPartialItem[];
  effects:TrackedPartialEffect[];quotedAt:string;verified:true;
};
export type TrackedReturnInput={
  emiReconciliation?:OriginalReturnEmiIntent;
  confirmed:true;scope:'FULL_UNDELIVERED';reason:string;refundPaymentAllocations?:RefundPaymentAllocation[];
  expectedCreditMinor:number;refundAmountMinor:number;method:OrderPaymentMethod;reference?:string;branchId?:string;cashShiftId?:string;
}|{
  emiReconciliation?:OriginalReturnEmiIntent;
  confirmed:true;scope:'FULL_RETURN';reason:string;refundPaymentAllocations?:RefundPaymentAllocation[];
  expectedCreditMinor:number;refundAmountMinor:number;method?:OrderPaymentMethod;reference?:string;branchId?:string;cashShiftId?:string;
  returnLocationId?:string;
  receivedItems:Array<{invoiceLineId:string;quantity:string;inspected:true;returnLocationId?:string;serialNumbers?:string[];physicalPackIds?:string[];intactSealsInspected?:true}>;
}|TrackedPartialReturnInput;
type ReturnResultBase={
  refundPaymentAllocations?:RefundPaymentAllocation[];
  emiReconciliation?:{planId:string;action:'RESCHEDULED'|'CANCELLED';
    revisionNo:number;remainingDueMinor:number;eventCount:1;ownerApproved:true};
  returnId:string;invoiceId:string;creditMinor:number;refundAmountMinor:number;
  reference:string|null;recordedAt:string;externalReversalExecuted:false;replayed:boolean;refundBranchId?:string;returnLocationId?:string;returnLineLocations?:{invoiceLineId:string;returnLocationId:string}[];
};
export type TrackedReturnRecord=ReturnResultBase&(
  {scope:'FULL_UNDELIVERED';status:'REFUNDED';dueMinor:0;
   refundId:string;method:OrderPaymentMethod;recordedOnly:true;physicalRestockedPieces:0;
   releasedByProduct:Array<{productId:string;pieces:number}>}
  |{scope:'FULL_RETURN';status:'REFUNDED';dueMinor:0;
   refundId:string|null;method:OrderPaymentMethod|null;
   recordedOnly:boolean;physicalRestockedPieces:number;
   releasedByProduct:Array<{productId:string;pieces:number}>;
   restockedByProduct:Array<{productId:string;pieces:number}>}
  |TrackedPartialReturnRecord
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
/** Exact stock acknowledgement for ACTIVE ordinary PCS full returns only. */
export function verifyG16FullReturnStock(detail:TrackedOrderDetailResponse,result:TrackedReturnRecord){
  if(result.scope!=='FULL_RETURN')throw Error('Physical return scope not verified.');
  const expected=new Map<string,{released:bigint;restocked:bigint}>();
  for(const l of detail.order.lineItems){
    const delivered=trackedQuantityMilli(l.deliveredQuantity);
    const factor=l.sellingUnitId?trackedQuantityMilli(l.sellingFactor??''):1000n;
    if(!l.productId||delivered===null||factor===null||factor<=0n||delivered*factor%1000000n!==0n||!Number.isSafeInteger(l.reservedPieces)||l.reservedPieces<0)
      throw Error('Original return quantity is not verified.');
    const prev=expected.get(l.productId)??{released:0n,restocked:0n};
    expected.set(l.productId,{released:prev.released+BigInt(l.reservedPieces),restocked:prev.restocked+delivered*factor/1000000n});
  }
  for(const [field,rows] of [['released',result.releasedByProduct],['restocked',result.restockedByProduct]] as const){
    const wanted=new Map([...expected].filter(([,v])=>v[field]>0n).map(([id,v])=>[id,v[field]]));
    if(rows.length!==wanted.size||new Set(rows.map(r=>r.productId)).size!==rows.length||
      rows.some(r=>!Number.isSafeInteger(r.pieces)||BigInt(r.pieces)!==wanted.get(r.productId)))
      throw Error('Physical return stock outcome is not verified. Retry the original request.');
  }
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

export async function orderApi<T>(shopId:string,path:string,options:{method?:'GET'|'POST'|'PUT';body?:unknown;key?:string}={}):Promise<T>{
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
/** Owner-only original read. A missing/read-failed plan is never guessed. */
export async function getOriginalReturnEmiContext(shopId:string,invoiceId:string){
  const context=await orderApi<OriginalReturnEmiContext>(shopId,
    '/orders/'+encodeURIComponent(invoiceId)+'/return-emi');
  if(!context||context.schemaReady!==true)return {schemaReady:false as const,active:false as const};
  if(context.active!==true)return {schemaReady:true as const,active:false as const};
  if(!/^[0-9a-f-]{36}$/i.test(context.planId)||!Number.isSafeInteger(context.revisionNo)||
    context.revisionNo<1||!Number.isSafeInteger(context.remainingDueMinor)||
    context.remainingDueMinor<0||
    !['MONTHLY','WEEKLY'].includes(context.terms.frequency)||
    !Number.isSafeInteger(context.terms.installmentCount)||
    context.terms.installmentCount<1||context.terms.installmentCount>60)
    throw new Error('Original signed installment agreement cannot be verified');
  return context;
}
export type CreateOrderReply=TrackedOrderDetailResponse&{replayed?:boolean;newPaymentId?:string;newHandoverId?:string};
export async function createTrackedOrder(shopId:string,body:CreateTrackedOrderInput,key:string){
  const result=await orderApi<CreateOrderReply>(shopId,'/orders',{method:'POST',body,key});
  if(body.autoReleaseReservation&&result?.order?.autoReleaseReservation!==true)throw Error('Automatic reservation release was not confirmed.');
  if(body.reservationExpiresOn&&result?.order?.reservationExpiresOn!==body.reservationExpiresOn)
    throw Error('Original reservation deadline outcome not verified. Retry the original request.');
  if(body.lineAllocations?.length){
    const groups=result?.g16SourceAllocationGroups,lines=result?.order?.lineItems;
    if(!Array.isArray(groups)||groups.length!==body.lineAllocations.length||!Array.isArray(lines))
      throw Error('Original split source outcome not verified. Retry the original request.');
    const expectedSources=new Map((body.lineSources??[]).map(s=>[s.lineNo,s.sourceLocationId]));
    let offset=0;
    for(const [i,row] of body.lines.entries()){
      const alloc=body.lineAllocations.find(g=>g.lineNo===i+1);
      if(!alloc){
        const l=lines[offset++];
        if(!l||l.productId!==row.productId||l.sourceLocationId!==(expectedSources.get(i+1)??body.sourceLocationId)||Number(l.quantity)!==Number(row.quantity)||l.unitPriceMinor!==row.unitPriceMinor)
          throw Error('Original unsplit source outcome not verified. Retry the original request.');
        continue;
      }
      const g=groups.find(x=>x.inputLineNo===i+1);
      if(!g||g.productId!==row.productId||g.unitPriceMinor!==row.unitPriceMinor||Number(g.quantity)!==Number(row.quantity)||g.parts.length!==alloc.allocations.length)
        throw Error('Original split group outcome not verified. Retry the original request.');
      for(const [j,a] of alloc.allocations.entries()){
        const l=lines[offset++],part=g.parts[j];
        if(!l||!part||l.id!==part.invoiceLineId||l.productId!==row.productId||l.unitPriceMinor!==row.unitPriceMinor||l.sourceLocationId!==a.sourceLocationId||part.sourceLocationId!==a.sourceLocationId||Number(l.quantity)!==Number(a.quantity)||Number(part.quantity)!==Number(a.quantity))
          throw Error('Original split allocation receipt mismatch. Retry the original request.');
      }
    }
    if(offset!==lines.length)throw Error('Original split line count mismatch. Retry the original request.');
  }else if(body.lineSources?.length){
    const lines=result?.order?.lineItems;
    const sources=new Map(body.lineSources.map(l=>[l.lineNo,l.sourceLocationId]));
    if(!Array.isArray(lines)||lines.length!==body.lines.length||lines.some((l,i)=>
      l.productId!==body.lines[i].productId||l.sourceLocationId!==(sources.get(i+1)??body.sourceLocationId)))
      throw Error('Original line source outcome not verified. Retry the original request.');
  }
  return result;
}
export type OrderAttentionFilter='ALL'|'DUE'|'DELIVERY'|'OVERDUE'|'COMPLETED'|'RESERVATION_EXPIRED';
export function listTrackedOrders(shopId:string,query:string,page=1,attention:OrderAttentionFilter='ALL'){
  return orderApi<TrackedOrderListResponse>(shopId,'/orders?q='+encodeURIComponent(query)+'&page='+page+'&limit=25'+(attention==='ALL'?'':'&attention='+attention));
}
export function getTrackedOrder(shopId:string,id:string){
  return orderApi<TrackedOrderDetailResponse>(shopId,'/orders/'+encodeURIComponent(id));
}
export type PharmacyReturnSources={
  invoiceId:string;pharmacyLineIds:string[];
  exactBatchReturnReady?:boolean;
  exactBatchSources?:Array<{invoiceLineId:string;originalSaleMovementId:string;originalBatchSaleEventId:string;
    batchId:string;batchNumber:string;expiresOn:string;soldBase:string;returnedBase:string;remainingBase:string}>;
  sources:Array<{
    invoiceLineId:string;originalSaleMovementId:string;handoverOn:string|null;
    soldBase:string;returnedBase:string;remainingBase:string
  }>;
};
export function getPharmacyReturnSources(shopId:string,invoiceId:string){
  return orderApi<PharmacyReturnSources>(shopId,
    '/pharmacy/orders/'+encodeURIComponent(invoiceId)+'/return-sources');
}
export function getOrderSummary(shopId:string){
  return orderApi<TrackedOrderFinancialSummary>(shopId,'/order-tracking/summary');
}
export type CollectionContext={active:boolean;branches:Array<{id:string;name:string;code:string;active:boolean}>;
  shift:{id:string;branchId:string}|null};
export async function getCollectionContext(shopId:string):Promise<CollectionContext>{
  const current=await orderApi<{g16Active?:boolean;shift:{id:string;branchId?:string;status:string}|null}>(shopId,'/cash-shifts/current');
  if(typeof current.g16Active!=='boolean')throw Error('G16 collection authority unavailable.');
  if(!current.g16Active)return {active:false,branches:[],shift:null};
  const reply=await orderApi<{branches:CollectionContext['branches']}>(shopId,'/branches');
  return {active:true,branches:reply.branches.filter(branch=>branch.active),
    shift:current.shift?.status==='OPEN'&&current.shift.branchId
      ?{id:current.shift.id,branchId:current.shift.branchId}:null};
}
/** Build exactly once per operation, including date and actual collection source.
 * A retry sends the frozen body; a later branch/shift/date must never change it.
 */
export function buildCollectionPayment(amountMinor:number,method:OrderPaymentMethod,reference:string,
  receivedOn:string,context:CollectionContext|null,branchId:string):OrderPaymentInput{
  if(!Number.isSafeInteger(amountMinor)||amountMinor<=0)throw Error('Invalid collection amount.');
  const body:OrderPaymentInput={amountMinor,method,receivedOn,...(reference.trim()?{reference:reference.trim()}:{})};
  if(!context)return body;
  if(!context.active)return body;
  if(method==='CASH'){
    if(!context.shift||!context.branches.some(b=>b.id===context.shift!.branchId))
      throw Error('An authorized open branch cash shift is required.');
    return {...body,branchId:context.shift.branchId,cashShiftId:context.shift.id};
  }
  if(!context.branches.some(b=>b.id===branchId))throw Error('Select the actual collection branch.');
  return {...body,branchId};
}
/** Refund origination records a refund, not a physical payout. The existing
 * collection context provides current authorized branch and OPEN drawer. */
export function buildTrackedRefundSource(method:OrderPaymentMethod,context:CollectionContext|null,branchId:string):{branchId?:string;cashShiftId?:string}{
  if(!context?.active)return {};
  const source=buildCollectionPayment(1,method,'','2000-01-01',context,branchId);
  return {branchId:source.branchId,...(source.cashShiftId?{cashShiftId:source.cashShiftId}:{})};
}
export function collectTrackedPayment(shopId:string,id:string,body:OrderPaymentInput,key:string){
  return orderApi<CreateOrderReply>(shopId,'/orders/'+encodeURIComponent(id)+'/payments',{method:'POST',key,body});
}
export function handoverTrackedOrder(shopId:string,id:string,body:TrackedOrderHandoverInput,key:string){
  return orderApi<CreateOrderReply>(shopId,'/orders/'+encodeURIComponent(id)+'/handovers',{method:'POST',body,key});
}
export function readyTrackedOrder(shopId:string,id:string,key:string){
  return orderApi<CreateOrderReply>(shopId,'/orders/'+encodeURIComponent(id)+'/ready',{method:'POST',body:{},key});
}
export type ReservationExpiryBatch={confirmed:true;reason:string;orders:{invoiceId:string;expiresOn:string}[]};
export async function expireTrackedReservations(shopId:string,body:ReservationExpiryBatch,key:string){
  const result=await orderApi<{released:{invoiceId:string;expiresOn:string;status:'VOIDED'}[];stockQuantityChanged:false;moneyPosted:false;replayed:boolean}>(shopId,'/order-tracking/expire-reservations',{method:'POST',body,key});
  if(!Array.isArray(result?.released)||result.released.length!==body.orders.length||result.stockQuantityChanged!==false||result.moneyPosted!==false||typeof result.replayed!=='boolean'||body.orders.some(o=>result.released.filter(r=>r.invoiceId===o.invoiceId&&r.expiresOn===o.expiresOn&&r.status==='VOIDED').length!==1))
    throw Error('Original reservation release outcome not verified. Retry the original request.');
  return result;
}
export type OrderCancelDraft={reason:string;branchId?:string;expireReservation?:true};
export function buildOrderCancelDraft(reason:string,physical:boolean,context:CollectionContext|null,branchId:string):OrderCancelDraft{
  const clean=reason.trim();
  if(clean.length<8||clean.length>300)throw Error('বাতিলের কারণ ৮ থেকে ৩০০ অক্ষর হতে হবে।');
  // The original physical order supplies the issue branch on the server.
  // A service-only void must identify the actual authorized branch explicitly.
  if(!context?.active||physical)return {reason:clean};
  if(!context.branches.some(b=>b.id===branchId))throw Error('Select the actual cancellation branch.');
  return {reason:clean,branchId};
}
export function cancelTrackedOrder(shopId:string,id:string,body:OrderCancelDraft,key:string){
  return orderApi<CreateOrderReply>(shopId,'/orders/'+encodeURIComponent(id)+'/cancel',{method:'POST',body,key});
}
export type DraftChoice={
  lines:Array<{description:string;quantity:string;unitPriceMinor:number;productId?:string;requiresDelivery:boolean;sellingUnitId?:string;sellingPriceMode?:'RETAIL'|'WHOLESALE';bundleRecipeId?:string;bundleRecipeVersion?:string;bundleQuantity?:string;scaleBarcode?:string}>;
  customerName:string;customerPhone:string;customerAddress?:string;customerId?:string;
  payment:'FULL'|'PARTIAL'|'NONE';partialMinor:number;method:OrderPaymentMethod;
  delivery:OrderHandoverMethod;expectedDate:string;paymentDueDate:string;deliveryNote:string;totalMinor:number;
  discount?:CreateTrackedOrderInput['discount'];
  g16Source?:{sourceLocationId:string;branchId:string;shift?:{id:string;branchId:string}|null};
  lineSources?:CreateTrackedOrderInput['lineSources'];
  lineAllocations?:CreateTrackedOrderInput['lineAllocations'];
  reservationExpiresOn?:string;
  autoReleaseReservation?:true;
};
export function buildTrackedDraft(draft:DraftChoice,today:string):CreateTrackedOrderInput{
  if(!draft.customerName.trim()||!draft.customerPhone.trim())throw Error('বাকি বা পরে ডেলিভারির জন্য গ্রাহকের নাম ও মোবাইল নম্বর দিন।');
  if(draft.lines.length===0||draft.totalMinor<=0)throw Error('আগে অন্তত একটি বৈধ পণ্য বা সেবা যোগ করুন।');
  if(draft.lines.some(line=>(line.productId||line.bundleRecipeId)&&!line.requiresDelivery))
    throw Error('সেভ করা পণ্যকে সেবা চিহ্নিত করে স্টক/ডেলিভারি এড়ানো যাবে না।');
  if(draft.delivery!=='TAKE_NOW'&&!draft.expectedDate)throw Error('পণ্য দেওয়ার তারিখ নির্বাচন করুন।');
  if(draft.payment==='PARTIAL'&&(draft.partialMinor<=0||draft.partialMinor>=draft.totalMinor))
    throw Error('আংশিক পেমেন্ট শূন্যের বেশি এবং মোট বিলের কম হতে হবে।');
  const paid=draft.payment==='FULL'?draft.totalMinor:draft.payment==='NONE'?0:draft.partialMinor;
  if(draft.g16Source&&paid>0&&draft.method==='CASH'&&!draft.g16Source.shift)
    throw Error('An open branch cash shift is required.');
  if(draft.reservationExpiresOn&&(!draft.g16Source||paid!==0||draft.delivery==='TAKE_NOW'||draft.reservationExpiresOn<today))
    throw Error('Reservation expiry requires an unpaid delayed order and a valid date.');
  if(draft.autoReleaseReservation&&!draft.reservationExpiresOn)throw Error('Automatic release requires a reservation deadline.');
  const paymentSource=draft.g16Source?(draft.method==='CASH'&&draft.g16Source.shift
    ?{branchId:draft.g16Source.shift.branchId,cashShiftId:draft.g16Source.shift.id}
    :{branchId:draft.g16Source.branchId}):{};
  return {
    ...(draft.g16Source?{sourceLocationId:draft.g16Source.sourceLocationId,branchId:draft.g16Source.branchId}:{}),
    customer:{...(draft.customerId?{id:draft.customerId}:{}),name:draft.customerName.trim(),phone:draft.customerPhone.trim(),address:draft.customerAddress?.trim()||null},
    lines:draft.lines,
    ...(draft.lineSources?.length?{lineSources:draft.lineSources}:{}),
    ...(draft.lineAllocations?.length?{lineAllocations:draft.lineAllocations}:{}),
    ...(draft.discount?{discount:draft.discount}:{}),
    handoverMethod:draft.delivery,
    ...(draft.delivery==='TAKE_NOW'?{}:{expectedDeliveryOn:draft.expectedDate}),
    ...(draft.paymentDueDate?{paymentDueOn:draft.paymentDueDate}:{}),
    ...(draft.reservationExpiresOn?{reservationExpiresOn:draft.reservationExpiresOn}:{}),
    ...(draft.autoReleaseReservation?{autoReleaseReservation:true as const}:{}),
    ...(draft.deliveryNote.trim()?{deliveryNote:draft.deliveryNote.trim()}:{}),
    initialPayments:paid>0?[{amountMinor:paid,method:draft.method,receivedOn:today,...paymentSource}]:[]
  };
}

export async function returnTrackedOrder(shopId:string,id:string,body:TrackedReturnInput,key:string){
  const result=await orderApi<TrackedReturnRecord>(shopId,'/orders/'+encodeURIComponent(id)+'/returns',{method:'POST',body,key});
  // A malformed 2xx is an UNKNOWN outcome; the caller must preserve key/body and retry.
  const validProducts=(parts:unknown):parts is Array<{productId:string;pieces:number}>=>
    Array.isArray(parts)&&parts.every(p=>p&&typeof p.productId==='string'&&p.productId.length>0&&
      Number.isSafeInteger(p.pieces)&&p.pieces>=0);
  const sum=(parts:Array<{pieces:number}>)=>parts.reduce((n,p)=>n+BigInt(p.pieces),0n);
  if(body.scope==='FULL_RETURN'&&body.receivedItems.some(l=>l.returnLocationId)){
    const wanted=new Map(body.receivedItems.map(l=>[l.invoiceLineId,l.returnLocationId]));
    const actual=result?.returnLineLocations;
    if(!Array.isArray(actual)||actual.length!==wanted.size||new Set(actual.map(l=>l.invoiceLineId)).size!==wanted.size||
      actual.some(l=>!l.returnLocationId||l.returnLocationId!==wanted.get(l.invoiceLineId)))
      throw Error('Original receiving shelf outcome not verified. Retry the original request.');
  }
  if(!result||result.invoiceId!==id||result.scope!==body.scope||
    (body.refundPaymentAllocations&&(!Array.isArray(result.refundPaymentAllocations)||
      result.refundPaymentAllocations.length!==body.refundPaymentAllocations.length||
      body.refundPaymentAllocations.some(a=>!result.refundPaymentAllocations!.some(b=>b.paymentId===a.paymentId&&b.amountMinor===a.amountMinor))))||
    (body.branchId&&result.refundBranchId!==body.branchId)||
    ('returnLocationId' in body&&body.returnLocationId&&result.returnLocationId!==body.returnLocationId)||
    typeof result.replayed!=='boolean'||
    result.creditMinor!==body.expectedCreditMinor||
    result.refundAmountMinor!==body.refundAmountMinor||
    result.reference!==(body.reference??null)||
    result.externalReversalExecuted!==false||
    typeof result.returnId!=='string'||!result.returnId||
    typeof result.recordedAt!=='string'||!Number.isFinite(Date.parse(result.recordedAt)))
    throw new Error('রিটার্নের নিশ্চিত ফল পাওয়া যায়নি');
  if(body.emiReconciliation){
    const expected=body.emiReconciliation,receipt=result.emiReconciliation;
    if(!receipt||receipt.planId!==expected.planId||
      receipt.action!==(expected.action==='RESCHEDULE'?'RESCHEDULED':'CANCELLED')||
      receipt.revisionNo!==expected.expectedRevision+
        (expected.action==='RESCHEDULE'?1:0)||
      receipt.remainingDueMinor!==result.dueMinor||
      receipt.remainingDueMinor!==expected.expectedRemainingDueMinor||
      receipt.eventCount!==1||receipt.ownerApproved!==true)
      throw new Error('Original return and signed EMI receipt could not be verified. Retry the same request key.');
  }
  if(body.scope==='PARTIAL_ITEMS'){
    if(result.scope!=='PARTIAL_ITEMS'||!validPartialReturnResponse(body,result))
      throw new Error('আংশিক রিটার্নের নিশ্চিত ফল পাওয়া যায়নি');
  }else{
    if(result.scope==='PARTIAL_ITEMS')throw new Error('রিটার্নের নিশ্চিত ফল পাওয়া যায়নি');
    if(result.status!=='REFUNDED'||result.dueMinor!==0||
      !validProducts(result.releasedByProduct)||
      sum(result.releasedByProduct)>BigInt(Number.MAX_SAFE_INTEGER)||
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
  }
  return result;
}

/** 027 cumulative amounts stay in integers; a bad 2xx is an UNKNOWN COMMIT
 * and must be retried with the same frozen key, never counted as success. */
export function validPartialReturnResponse(body:TrackedPartialReturnInput,result:TrackedPartialReturnRecord):boolean{
  const safe=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
  if(result.scope!=='PARTIAL_ITEMS'||!['POSTED','REFUNDED'].includes(result.status)||
    ![result.creditMinor,result.refundAmountMinor,result.cumulativeCreditMinor,
      result.cumulativeRefundMinor,result.adjustedTotalMinor,result.netReceivedMinor,result.dueMinor]
      .every(safe)||result.creditMinor<=0||
    result.cumulativeCreditMinor!==body.expectedCreditBeforeMinor+result.creditMinor||
    result.cumulativeRefundMinor<result.refundAmountMinor||
    result.adjustedTotalMinor<result.netReceivedMinor||
    result.dueMinor!==result.adjustedTotalMinor-result.netReceivedMinor||
    result.allReturned!==(result.status==='REFUNDED')||
    (result.allReturned&&result.dueMinor!==0)||
    result.recordedOnly!==(result.refundAmountMinor>0)||
    result.method!==(body.refundAmountMinor>0?(body.method??null):null)||
    (body.refundAmountMinor>0?!(typeof result.refundId==='string'&&result.refundId):
      result.refundId!==null)||
    !Array.isArray(result.effects)||result.effects.length!==body.items.length)
    return false;
  const used=new Set<string>();let sum=0n;
  for(const e of result.effects){
    const item=body.items.find(i=>i.invoiceLineId===e.invoiceLineId);
    const returned=trackedQuantityMilli(e.returnedQuantity),received=trackedQuantityMilli(e.receivedQuantity);
    const credit=typeof e.creditMinor==='string'&&/^\d+$/.test(e.creditMinor)?BigInt(e.creditMinor):null;
    if(!item||used.has(e.invoiceLineId)||!safe(e.releasedPieces)||!safe(e.restockedPieces)||
      returned===null||received===null||received>returned||credit===null||
      returned!==trackedQuantityMilli(item.quantity)||
      received!==trackedQuantityMilli(item.receivedQuantity))return false;
    used.add(e.invoiceLineId);sum+=credit;
    if(item.receivedQuantity==='0'&&e.restockedPieces!==0)return false;
    if(!item.restockable&&e.restockedPieces!==0)return false;
  }
  return sum===BigInt(result.creditMinor);
}
export function trackedPartialAvailability(detail:TrackedOrderDetailResponse,role:'OWNER'|'CASHIER',active:boolean):
  {enabled:boolean;reason:string}{
  const deny=(reason:string)=>({enabled:false,reason});
  const o=detail.order;
  if(detail.g16PartialReturnEnabled===false)return deny('G16 partial return custody not certified.');
  if(role!=='OWNER')return deny('আংশিক রিটার্ন শুধু মালিক করতে পারবেন।');
  if(!active)return deny('সাবস্ক্রিপশন সক্রিয় নয়।');
  if(o.status!=='POSTED')return deny('এই মেমো বন্ধ; নতুন partial return সম্ভব নয়।');
  if(!Number.isSafeInteger(o.totalMinor)||o.totalMinor<=0||
    !Number.isSafeInteger(o.receivedMinor)||o.receivedMinor<0||o.receivedMinor>o.totalMinor||
    !Number.isSafeInteger(o.creditAdjustmentMinor)||o.creditAdjustmentMinor!<0||
    !Number.isSafeInteger(o.refundedMinor)||o.refundedMinor!<0||
    !Number.isSafeInteger(o.netReceivedMinor)||o.netReceivedMinor!<0||
    !Number.isSafeInteger(o.adjustedTotalMinor)||o.adjustedTotalMinor!<0||
    !Number.isSafeInteger(o.dueMinor)||o.dueMinor<0)
    return deny('সার্ভারের আর্থিক ইতিহাস যাচাই করা যাচ্ছে না।');
  const net=o.receivedMinor-o.refundedMinor!;
  const adj=o.totalMinor-o.creditAdjustmentMinor!;
  if(adj!==o.adjustedTotalMinor||net!==o.netReceivedMinor||adj-net!==o.dueMinor||
    net<0||adj<net||!Number.isSafeInteger(o.discountMinor)||o.discountMinor<0||
    o.paymentStatus!==(net===0?'UNPAID':net===adj?'PAID':'PARTIAL'))
    return deny('আর্থিক credit, refund বা বকেয়া হিসাব মিলছে না।');
  if(!Array.isArray(o.lineItems)||o.lineItems.length===0||o.lineItems.length>50||
    !Array.isArray(detail.payments)||!Array.isArray(detail.handovers)||
    o.lineItems.some(l=>!l.requiresDelivery||!Number.isSafeInteger(l.lineTotalMinor)||l.lineTotalMinor<0)||
    new Set(o.lineItems.map(l=>l.id)).size!==o.lineItems.length||
    o.lineItems.reduce((n,l)=>n+BigInt(l.lineTotalMinor),0n)-BigInt(o.discountMinor)!==BigInt(o.totalMinor)||
    detail.payments.some(p=>!Number.isSafeInteger(p.amountMinor)||p.amountMinor<=0)||
    detail.payments.reduce((n,p)=>n+BigInt(p.amountMinor),0n)!==BigInt(o.receivedMinor))
    return deny('মূল বিল বা পেমেন্টের উৎসতথ্য মিলছে না।');
  const handed=new Map<string,bigint>();
  for(const h of detail.handovers){
    if(!Array.isArray(h.items)||!h.items.length)return deny('ডেলিভারি ইতিহাস অসম্পূর্ণ।');
    for(const item of h.items){
      const qty=trackedQuantityMilli(item.quantity);
      if(qty===null||qty<=0n)return deny('ডেলিভারি পরিমাণ যাচাই হয়নি।');
      handed.set(item.invoiceLineId,(handed.get(item.invoiceLineId)??0n)+qty);
    }
  }
  let hasAvailable=false;
  for(const l of o.lineItems){
    const original=trackedQuantityMilli(l.quantity),delivered=trackedQuantityMilli(l.deliveredQuantity);
    const returned=trackedQuantityMilli(l.returnedQuantity??''),unhanded=trackedQuantityMilli(l.returnedUnhandedQuantity??'');
    const received=trackedQuantityMilli(l.returnedReceivedQuantity??''),netDelivered=trackedQuantityMilli(l.netDeliveredQuantity??'');
    if(original===null||original<=0n||delivered===null||returned===null||unhanded===null||
      received===null||netDelivered===null||
      delivered>original||returned!==unhanded+received||
      received>delivered||unhanded>original-delivered||
      netDelivered!==delivered-received||
      (handed.get(l.id)??0n)!==delivered||
      !Number.isSafeInteger(l.reservedPieces)||l.reservedPieces<0)
      return deny('পণ্যের রিটার্ন ও মূল ডেলিভারি ইতিহাস মিলছে না।');
    if(original>returned)hasAvailable=true;
  }
  if([...handed.keys()].some(id=>!o.lineItems.some(l=>l.id===id)))
    return deny('ভিন্ন মেমোর ডেলিভারি রেকর্ড পাওয়া গেছে।');
  return hasAvailable?{enabled:true,reason:''}:deny('সব পণ্য ফেরত দেওয়া হয়েছে।');
}
/** Exact, lossless poisha conversion; no Number floating-point arithmetic. */
export function partialRefundMinor(input:string):number|null{
  if(!/^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$/.test(input))return null;
  const [whole,frac='']=input.split('.');
  const amount=BigInt(whole)*100n+BigInt(frac.padEnd(2,'0'));
  return amount<=BigInt(Number.MAX_SAFE_INTEGER)?Number(amount):null;
}
export function quantityFromMilli(n:bigint):string{
  if(n<0n)return '0';
  return String(n/1000n)+(n%1000n===0n?'':'.'+String(n%1000n).padStart(3,'0').replace(/0+$/,''));
}
/** Validates authenticated server quote against full immutable draft/state.
 * This is NOT a local money-quote calculator. No verified quote -> no submit. */
export function acceptPartialQuote(detail:TrackedOrderDetailResponse,draft:TrackedPartialQuoteDraft,
  value:unknown):TrackedPartialQuote|null{
  if(!value||typeof value!=='object')return null;
  const q=value as TrackedPartialQuote,o=detail.order;
  const safe=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
  if(q.verified!==true||q.scope!=='PARTIAL_ITEMS'||q.invoiceId!==o.invoiceId||
    q.orderUpdatedAt!==o.updatedAt||!Number.isFinite(Date.parse(q.quotedAt))||
    ![q.expectedCreditBeforeMinor,q.expectedCreditMinor,q.refundAmountMinor,
      q.cumulativeCreditMinor,q.cumulativeRefundMinor,q.adjustedTotalMinor,
      q.netReceivedMinor,q.dueMinor].every(safe)||
    q.expectedCreditMinor<=0||q.refundAmountMinor!==draft.refundAmountMinor||
    q.expectedCreditBeforeMinor!==o.creditAdjustmentMinor||
    q.cumulativeCreditMinor!==q.expectedCreditBeforeMinor+q.expectedCreditMinor||
    q.cumulativeRefundMinor!==o.refundedMinor!+q.refundAmountMinor||
    q.adjustedTotalMinor!==o.totalMinor-q.cumulativeCreditMinor||
    q.netReceivedMinor!==o.receivedMinor-q.cumulativeRefundMinor||
    q.dueMinor!==q.adjustedTotalMinor-q.netReceivedMinor||q.dueMinor<0||
    q.allReturned&&(q.adjustedTotalMinor!==0||q.netReceivedMinor!==0)||
    !Array.isArray(q.items)||q.items.length!==draft.items.length||
    !Array.isArray(q.effects)||q.effects.length!==draft.items.length)return null;
  const seen=new Set<string>();let credit=0n;
  for(const item of q.items){
    const wanted=draft.items.find(x=>x.invoiceLineId===item.invoiceLineId);
    if(!wanted||seen.has(item.invoiceLineId)||
      trackedQuantityMilli(item.quantity)!==trackedQuantityMilli(wanted.quantity)||
      trackedQuantityMilli(item.receivedQuantity)!==trackedQuantityMilli(wanted.receivedQuantity)||
      item.inspected!==wanted.inspected||item.restockable!==wanted.restockable||
       (item.originalSaleMovementId??null)!==(wanted.originalSaleMovementId??null)||
       (item.originalBatchSaleEventId??null)!==(wanted.originalBatchSaleEventId??null))return null;
    // Quote must echo exact physical witness as well as amount.
    if(item.intactSealsInspected!==wanted.intactSealsInspected||JSON.stringify(item.physicalPackIds??[])!==JSON.stringify(wanted.physicalPackIds??[])||JSON.stringify(item.releasePhysicalPackIds??[])!==JSON.stringify(wanted.releasePhysicalPackIds??[])||JSON.stringify(item.damagedPackSerialNumbers??[])!==JSON.stringify(wanted.damagedPackSerialNumbers??[])||JSON.stringify(item.serialNumbers??[])!==JSON.stringify(wanted.serialNumbers??[])||JSON.stringify(item.releaseSerialNumbers??[])!==JSON.stringify(wanted.releaseSerialNumbers??[]))return null;
    seen.add(item.invoiceLineId);
    const effect=q.effects.find(e=>e.invoiceLineId===item.invoiceLineId);
    if(!effect||!safe(effect.releasedPieces)||!safe(effect.restockedPieces)||
      trackedQuantityMilli(effect.returnedQuantity)!==trackedQuantityMilli(item.quantity)||
      trackedQuantityMilli(effect.receivedQuantity)!==trackedQuantityMilli(item.receivedQuantity)||
      (!item.restockable&&effect.restockedPieces!==0)||
      (trackedQuantityMilli(item.receivedQuantity)===0n&&effect.restockedPieces!==0)||
      !/^\d+$/.test(effect.creditMinor))return null;
    if(item.restockable&&item.damagedPackSerialNumbers?.length){
      const line=o.lineItems.find(l=>l.id===item.invoiceLineId);
      const expected=line&&mixedPackRestockBase({receivedQuantity:item.receivedQuantity,sellingFactor:line.sellingFactor??'0',physicalPackIds:item.physicalPackIds,damagedPackSerialNumbers:item.damagedPackSerialNumbers,intactSealsInspected:item.intactSealsInspected,groups:line.sealedPackGroups??[]});
      if(expected===undefined||expected===null||effect.restockedPieces!==expected)return null;
    }
    credit+=BigInt(effect.creditMinor);
  }
  return credit===BigInt(q.expectedCreditMinor)?q:null;
}
export function requestPartialQuote(shopId:string,id:string,detail:TrackedOrderDetailResponse,draft:TrackedPartialQuoteDraft){
  // Backend currently returns 404 until A00 implements this read-only POST.
  // Unlike the return POST this call must not create any financial/stock event.
  return orderApi<unknown>(shopId,'/orders/'+encodeURIComponent(id)+'/returns/preview',
    {method:'POST',body:draft}).then(value=>{
      const q=acceptPartialQuote(detail,draft,value);
      if(!q)throw new Error('সার্ভারের যাচাইকৃত রিটার্ন quote পাওয়া যায়নি');
      return q;
    });
}
