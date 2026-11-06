import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {TrackedOrderDetailResponse} from '../shared/order-delivery-contract.js';
import {paymentReceiptAtEvent,handoverReceiptAtEvent} from '../shared/order-print-history.js';

const detail:TrackedOrderDetailResponse={
  order:{
    invoiceId:'invoice-1',invoiceNumber:'000201',shopId:'shop-1',
    status:'POSTED',customerName:'ক্রেতা',customerPhone:'+8801712345678',
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-11-16',
    paymentDueOn:'2026-11-17',deliveryStage:'FULFILLED',
    deliveryStatus:'DELIVERED',paymentStatus:'PAID',
    totalMinor:1_000_000,discountMinor:0,discountMode:'NONE',discountRateBps:0,
    receivedMinor:1_000_000,dueMinor:0,
    lineItems:[{id:'line-1',description:'গম ২ কেজি',productId:null,
      quantity:'2',deliveredQuantity:'2',reservedPieces:0,
      requiresDelivery:true,unitPriceMinor:500000,lineTotalMinor:1_000_000}],
    deliveryNote:null,createdAt:'2026-11-06T06:00:00Z',updatedAt:'2026-11-16T07:00:00Z'
  },
  payments:[
    {id:'pay-1',invoiceId:'invoice-1',amountMinor:300_000,method:'CASH',
      receivedOn:'2026-11-06',receivedAt:'2026-11-06T06:00:00Z',
      reference:null,receivedByUserId:'owner',recordedAt:'2026-11-06T06:00:00Z'},
    {id:'pay-2',invoiceId:'invoice-1',amountMinor:200_000,method:'MANUAL_BANK',
      receivedOn:'2026-11-11',receivedAt:'2026-11-11T06:00:00Z',
      reference:'manual-reference',receivedByUserId:'owner',recordedAt:'2026-11-11T06:00:00Z'},
    {id:'pay-3',invoiceId:'invoice-1',amountMinor:500_000,method:'CASH',
      receivedOn:'2026-11-16',receivedAt:'2026-11-16T06:00:00Z',
      reference:null,receivedByUserId:'owner',recordedAt:'2026-11-16T06:00:00Z'}
  ],
  handovers:[
    {id:'hand-1',invoiceId:'invoice-1',handedOverOn:'2026-11-10',
      recordedAt:'2026-11-10T06:00:00Z',actorUserId:'owner',recipientName:'ক্রেতা',
      note:null,items:[{invoiceLineId:'line-1',quantity:'1.250'}]},
    {id:'hand-2',invoiceId:'invoice-1',handedOverOn:'2026-11-16',
      recordedAt:'2026-11-16T06:00:00Z',actorUserId:'owner',recipientName:'ক্রেতা',
      note:null,items:[{invoiceLineId:'line-1',quantity:'0.750'}]}
  ],
  audit:[]
};

test('reprinting each historical installment keeps the original previous paid, received and remaining amounts',()=>{
  assert.deepEqual(
    [paymentReceiptAtEvent(detail,'pay-1')?.earlierMinor,
      paymentReceiptAtEvent(detail,'pay-1')?.paidAtEventMinor,
      paymentReceiptAtEvent(detail,'pay-1')?.dueAfterEventMinor],
    [0,300_000,700_000]);
  assert.deepEqual(
    [paymentReceiptAtEvent(detail,'pay-2')?.earlierMinor,
      paymentReceiptAtEvent(detail,'pay-2')?.paidAtEventMinor,
      paymentReceiptAtEvent(detail,'pay-2')?.dueAfterEventMinor],
    [300_000,500_000,500_000]);
  assert.deepEqual(
    [paymentReceiptAtEvent(detail,'pay-3')?.earlierMinor,
      paymentReceiptAtEvent(detail,'pay-3')?.paidAtEventMinor,
      paymentReceiptAtEvent(detail,'pay-3')?.dueAfterEventMinor],
    [500_000,1_000_000,0]);
});
test('historical partial handover challan prints remaining AT THAT EVENT, not current remaining',()=>{
  assert.deepEqual(handoverReceiptAtEvent(detail,'hand-1')?.items,
    [{invoiceLineId:'line-1',description:'গম ২ কেজি',quantity:'1.250',remainingQuantity:'0.75'}]);
  assert.deepEqual(handoverReceiptAtEvent(detail,'hand-2')?.items,
    [{invoiceLineId:'line-1',description:'গম ২ কেজি',quantity:'0.750',remainingQuantity:'0'}]);
});
test('invalid or foreign payment/handover IDs do not turn into a normal invoice or an invented receipt',()=>{
  assert.equal(paymentReceiptAtEvent(detail,'foreign-payment'),null);
  assert.equal(handoverReceiptAtEvent(detail,'foreign-handover'),null);
  assert.equal(handoverReceiptAtEvent({
    ...detail,handovers:[{...detail.handovers[0],items:[{invoiceLineId:'not-this-invoice',quantity:'1'}]}]
  },'hand-1'),null);
  assert.equal(paymentReceiptAtEvent({
    ...detail,payments:[...detail.payments,{...detail.payments[2],id:'overpaid',
      amountMinor:1}]
  },'overpaid'),null);
});
test('thousandth-piece handovers retain exact decimal quantity without float precision drift',()=>{
  const tiny={...detail,order:{...detail.order,lineItems:[
    {...detail.order.lineItems[0],quantity:'0.003',deliveredQuantity:'0.003'}
  ]},handovers:[
    {...detail.handovers[0],items:[{invoiceLineId:'line-1',quantity:'0.001'}]},
    {...detail.handovers[1],items:[{invoiceLineId:'line-1',quantity:'0.002'}]}
  ]};
  assert.equal(handoverReceiptAtEvent(tiny,'hand-1')?.items[0].remainingQuantity,'0.002');
  assert.equal(handoverReceiptAtEvent(tiny,'hand-2')?.items[0].remainingQuantity,'0');
});
