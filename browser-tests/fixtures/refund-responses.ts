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
