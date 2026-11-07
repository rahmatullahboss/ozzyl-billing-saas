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
