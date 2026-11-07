import type {TrackedOrderDetailResponse,TrackedReturnRecord} from '../../web/order-delivery-api.js';
export const refundDetail:TrackedOrderDetailResponse={
  order:{invoiceId:'tracked-invoice',invoiceNumber:'000042',shopId:'fixture-shop',status:'POSTED',customerName:'Synthetic Customer',customerPhone:'01700000000',
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-11-08',paymentDueOn:null,deliveryStage:'PENDING',deliveryStatus:'NOT_DELIVERED',
    paymentStatus:'PAID',totalMinor:10000,discountMinor:0,discountMode:'NONE',discountRateBps:0,receivedMinor:10000,dueMinor:0,
    creditAdjustmentMinor:0,refundedMinor:0,netReceivedMinor:10000,adjustedTotalMinor:10000,
    lineItems:[{id:'line-1',description:'Synthetic reserved item',productId:'product-1',quantity:'2.000',deliveredQuantity:'0.000',reservedPieces:2,
      requiresDelivery:true,unitPriceMinor:5000,lineTotalMinor:10000}],deliveryNote:null,createdAt:'2026-11-07T01:00:00Z',updatedAt:'2026-11-07T01:00:00Z'},
  payments:[{id:'payment-1',invoiceId:'tracked-invoice',amountMinor:10000,method:'CASH',receivedOn:'2026-11-07',receivedAt:'2026-11-07T01:00:00Z',
    reference:null,receivedByUserId:'owner-1',recordedAt:'2026-11-07T01:00:00Z'}],handovers:[],audit:[]
};
export const trackedReturnRecord:TrackedReturnRecord={returnId:'return-1',invoiceId:'tracked-invoice',status:'REFUNDED',scope:'FULL_UNDELIVERED',
  creditMinor:10000,refundAmountMinor:10000,dueMinor:0,refundId:'refund-1',method:'CASH',reference:null,recordedAt:'2026-11-07T01:30:00Z',
  recordedOnly:true,externalReversalExecuted:false,physicalRestockedPieces:0,releasedByProduct:[{productId:'product-1',pieces:2}],replayed:false};

/** Synthetic ONLY: A01 FULL_RETURN contract variants; native PG tests use real responses. */
export function fullReturnDetail(kind:'PARTIAL_UNDELIVERED'|'PARTIAL_DELIVERED'|'FULL_DELIVERED'|'UNPAID_DELIVERED'):TrackedOrderDetailResponse{
  const detail=structuredClone(refundDetail);
  const order=detail.order,line=order.lineItems[0];
  const delivered=kind==='FULL_DELIVERED'?'2.000':'1.000';
  const fullyDelivered=kind==='FULL_DELIVERED';
  if(kind!=='PARTIAL_UNDELIVERED'){
    line.deliveredQuantity=delivered;
    line.reservedPieces=fullyDelivered?0:1;
    order.deliveryStage=fullyDelivered?'FULFILLED':'PARTIAL';
    order.deliveryStatus=fullyDelivered?'DELIVERED':'PARTIAL';
    detail.handovers=[{id:'handover-1',invoiceId:order.invoiceId,
      items:[{invoiceLineId:line.id,quantity:delivered}],
      handedOverOn:'2026-11-07',recordedAt:'2026-11-07T01:20:00Z',actorUserId:'owner-1',recipientName:'Synthetic',note:null}];
  }
  if(!fullyDelivered){
    const paid=kind==='UNPAID_DELIVERED'?0:3000;
    order.receivedMinor=paid;order.dueMinor=10000-paid;
    order.netReceivedMinor=paid;order.paymentStatus=paid===0?'UNPAID':'PARTIAL';
    detail.payments=paid?[{...detail.payments[0],amountMinor:paid}]:[];
  }
  return detail;
}
export function fullReturnResponse(detail:TrackedOrderDetailResponse):TrackedReturnRecord{
  const paid=detail.order.receivedMinor;
  const hasDelivered=detail.order.lineItems.some(l=>Number(l.deliveredQuantity)>0);
  const returned=hasDelivered?detail.order.lineItems.reduce((n,l)=>n+Number(l.deliveredQuantity),0):0;
  const reserved=detail.order.lineItems.reduce((n,l)=>n+l.reservedPieces,0);
  return {returnId:'return-full-1',invoiceId:detail.order.invoiceId,status:'REFUNDED',scope:'FULL_RETURN',
    creditMinor:detail.order.totalMinor,refundAmountMinor:paid,dueMinor:0,refundId:paid?'refund-full-1':null,
    method:paid?'CASH':null,reference:null,recordedAt:'2026-11-07T02:00:00Z',recordedOnly:paid>0,
    externalReversalExecuted:false,physicalRestockedPieces:returned,
    releasedByProduct:reserved?[{productId:'product-1',pieces:reserved}]:[],
    restockedByProduct:returned?[{productId:'product-1',pieces:returned}]:[],replayed:false};
}

/** Synthetic Chrome fixture only — actual money authority is PostgreSQL. */
export function partialItemsDetail(){
  const d=structuredClone(refundDetail);
  Object.assign(d.order,{totalMinor:47500,discountMinor:2500,receivedMinor:20000,dueMinor:27500,
    paymentStatus:'PARTIAL',deliveryStage:'PARTIAL',deliveryStatus:'PARTIAL',
    creditAdjustmentMinor:0,refundedMinor:0,adjustedTotalMinor:47500,netReceivedMinor:20000,
    updatedAt:'2026-11-07T03:00:00Z'});
  Object.assign(d.order.lineItems[0],{quantity:'5.000',deliveredQuantity:'3.000',reservedPieces:2,
    lineTotalMinor:50000,unitPriceMinor:10000,returnedQuantity:'0',
    returnedUnhandedQuantity:'0',returnedReceivedQuantity:'0',netDeliveredQuantity:'3'});
  d.payments[0].amountMinor=20000;
  d.handovers=[{id:'handover-1',invoiceId:d.order.invoiceId,
    items:[{invoiceLineId:d.order.lineItems[0].id,quantity:'3'}],handedOverOn:'2026-11-07',
    recordedAt:'2026-11-07T03:00:00Z',actorUserId:'owner-1',recipientName:'Synthetic Customer',note:null}];
  return d;
}
export function partialItemsAfterFirstEvent(){
  const d=partialItemsDetail();
  Object.assign(d.order,{creditAdjustmentMinor:9500,refundedMinor:0,
    adjustedTotalMinor:38000,netReceivedMinor:20000,dueMinor:18000,updatedAt:'2026-11-07T03:12:00Z'});
  Object.assign(d.order.lineItems[0],{returnedQuantity:'1',returnedUnhandedQuantity:'1',
    returnedReceivedQuantity:'0',netDeliveredQuantity:'3',reservedPieces:1});
  return d;
}
/** Backend's proposed read-only quote shape, not a local production calculator. */
export function partialItemsQuote(detail:ReturnType<typeof partialItemsDetail>,
  draft:import('../../web/order-delivery-api.js').TrackedPartialQuoteDraft,
  creditMinor=9500,restockedPieces=0,releasedPieces=1){
  const o=detail.order;
  const afterCredit=(o.creditAdjustmentMinor??0)+creditMinor;
  const refunds=(o.refundedMinor??0)+draft.refundAmountMinor;
  return {scope:'PARTIAL_ITEMS',invoiceId:o.invoiceId,orderUpdatedAt:o.updatedAt,
    expectedCreditBeforeMinor:o.creditAdjustmentMinor??0,expectedCreditMinor:creditMinor,
    refundAmountMinor:draft.refundAmountMinor,cumulativeCreditMinor:afterCredit,
    cumulativeRefundMinor:refunds,adjustedTotalMinor:o.totalMinor-afterCredit,
    netReceivedMinor:o.receivedMinor-refunds,
    dueMinor:o.totalMinor-afterCredit-o.receivedMinor+refunds,
    allReturned:false,items:draft.items,
    effects:draft.items.map(i=>({invoiceLineId:i.invoiceLineId,returnedQuantity:i.quantity,
      receivedQuantity:i.receivedQuantity,creditMinor:String(creditMinor),
      releasedPieces,restockedPieces})),
    quotedAt:new Date().toISOString(),verified:true as const};
}
export function partialItemsResult(detail:ReturnType<typeof partialItemsDetail>,
  draft:import('../../web/order-delivery-api.js').TrackedPartialQuoteDraft,
  creditMinor=9500,restockedPieces=0,releasedPieces=1){
  const q=partialItemsQuote(detail,draft,creditMinor,restockedPieces,releasedPieces);
  return {scope:'PARTIAL_ITEMS',status:'POSTED',returnId:'return-partial-1',invoiceId:detail.order.invoiceId,
    creditMinor,refundAmountMinor:draft.refundAmountMinor,recordedAt:new Date().toISOString(),
    cumulativeCreditMinor:q.cumulativeCreditMinor,cumulativeRefundMinor:q.cumulativeRefundMinor,
    adjustedTotalMinor:q.adjustedTotalMinor,netReceivedMinor:q.netReceivedMinor,dueMinor:q.dueMinor,
    refundId:draft.refundAmountMinor>0?'refund-partial-1':null,
    method:draft.refundAmountMinor>0?'CASH':null,reference:null,recordedOnly:draft.refundAmountMinor>0,
    externalReversalExecuted:false,allReturned:false,effects:q.effects,replayed:false};
}
