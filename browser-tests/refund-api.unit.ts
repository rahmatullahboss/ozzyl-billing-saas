import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {TrackedOrders} from '../web/TrackedOrders.js';
import {RefundDialog,TrackedReturnDialog} from '../web/retail/RefundDialog.js';
import {OrderRequestError,trackedReturnAvailability,returnTrackedOrder,type TrackedReturnInput} from '../web/order-delivery-api.js';
import {refundDetail,trackedReturnRecord} from './fixtures/refund-responses.js';
const body:TrackedReturnInput={confirmed:true,scope:'FULL_UNDELIVERED',reason:'Synthetic full undelivered return',expectedCreditMinor:10000,refundAmountMinor:10000,method:'CASH'};

test('legacy detail without each A01 adjustment field remains fail-closed',()=>{
  for(const field of ['creditAdjustmentMinor','refundedMinor','netReceivedMinor','adjustedTotalMinor'] as const){
    const detail=structuredClone(refundDetail);delete detail.order[field];
    const result=trackedReturnAvailability(detail,'OWNER',true);
    assert.equal(result.enabled,false);assert.match(result.reason,/সহায়তায়/);
  }
});
test('A01 detail enables only fully paid, physical and wholly undelivered order',()=>{
  const detail=structuredClone(refundDetail);
  assert.equal(trackedReturnAvailability(detail,'OWNER',true).enabled,true);
  const cases=[
    (d:typeof detail)=>{d.order.receivedMinor=5000;d.order.dueMinor=5000;},
    (d:typeof detail)=>{d.order.receivedMinor=0;d.order.dueMinor=10000;},
    (d:typeof detail)=>{d.order.lineItems[0].deliveredQuantity='0.001';},
    (d:typeof detail)=>{d.order.lineItems[0].requiresDelivery=false;},
    (d:typeof detail)=>{d.order.status='VOIDED';},
    (d:typeof detail)=>{d.handovers.push({id:'handover',invoiceId:d.order.invoiceId,items:[],handedOverOn:'2026-11-07',recordedAt:'2026-11-07T01:00:00Z',actorUserId:'owner-1',recipientName:null,note:null});},
    (d:typeof detail)=>{d.order.lineItems=[];},
    (d:typeof detail)=>{d.order.totalMinor=NaN;},
    (d:typeof detail)=>{d.order.deliveryStage='FULFILLED';},
    (d:typeof detail)=>{d.order.deliveryStatus='DELIVERED';},
    (d:typeof detail)=>{d.order.creditAdjustmentMinor=1;},
    (d:typeof detail)=>{d.order.refundedMinor=1;},
    (d:typeof detail)=>{d.order.netReceivedMinor=9999;},
    (d:typeof detail)=>{d.order.adjustedTotalMinor=9999;},
    (d:typeof detail)=>{d.order.lineItems[0].lineTotalMinor=9999;},
    (d:typeof detail)=>{d.order.totalMinor=Number.MAX_SAFE_INTEGER+1;},
    (d:typeof detail)=>{d.payments[0].amountMinor=9999;},
    (d:typeof detail)=>{d.payments[0].amountMinor=1.1;},
    (d:typeof detail)=>{d.order.lineItems[0].reservedPieces=-1;},
    (d:typeof detail)=>{d.order.lineItems[0].reservedPieces=Number.MAX_SAFE_INTEGER;d.order.lineItems.push({...d.order.lineItems[0],id:'line-2'});}
  ];
  for(const change of cases){const current=structuredClone(detail);change(current);assert.equal(trackedReturnAvailability(current,'OWNER',true).enabled,false);}
  assert.equal(trackedReturnAvailability(detail,'CASHIER',true).enabled,false);
  assert.equal(trackedReturnAvailability(detail,'OWNER',false).enabled,false);
});
test('exact payment aggregate uses BigInt; multiple real installments may sum to full received',()=>{
  const detail=structuredClone(refundDetail);
  detail.payments=[{...detail.payments[0],amountMinor:9999},{...detail.payments[0],id:'payment-2',amountMinor:1}];
  assert.equal(trackedReturnAvailability(detail,'OWNER',true).enabled,true);
  detail.payments.push({...detail.payments[0],id:'payment-3',amountMinor:1});
  assert.equal(trackedReturnAvailability(detail,'OWNER',true).enabled,false);
});
test('a valid full prepaid order over the per-installment cap remains refundable',()=>{
  const detail=structuredClone(refundDetail);
  detail.order.totalMinor=2_000_000_000_000;
  detail.order.receivedMinor=2_000_000_000_000;
  detail.order.netReceivedMinor=2_000_000_000_000;
  detail.order.adjustedTotalMinor=2_000_000_000_000;
  detail.order.lineItems[0].lineTotalMinor=2_000_000_000_000;
  detail.order.discountMinor=0;
  detail.payments=[
    {...detail.payments[0],amountMinor:1_000_000_000_000},
    {...detail.payments[0],id:'payment-2',amountMinor:1_000_000_000_000}
  ];
  assert.equal(trackedReturnAvailability(detail,'OWNER',true).enabled,true);
});
test('return client uses only dedicated endpoint, encoded tenant/invoice, exact payload and idempotency header',async()=>{
  const original=globalThis.fetch;const requests:Array<{url:string;init:RequestInit}>=[];
  globalThis.fetch=async(url,init)=>{requests.push({url:String(url),init:init!});return new Response(JSON.stringify({...trackedReturnRecord,invoiceId:'invoice / id',replayed:true}),{status:200});};
  try{
    const result=await returnTrackedOrder('shop / id','invoice / id',body,'same-key-123456');
    assert.equal(result.replayed,true);assert.equal(requests.length,1);
    assert.equal(requests[0].url,'/api/shops/shop%20%2F%20id/orders/invoice%20%2F%20id/returns');
    assert.equal(requests[0].init.method,'POST');assert.equal(requests[0].init.credentials,'same-origin');assert.equal(requests[0].init.cache,'no-store');
    assert.equal((requests[0].init.headers as Record<string,string>)['idempotency-key'],'same-key-123456');
    assert.deepEqual(JSON.parse(String(requests[0].init.body)),body);
  }finally{globalThis.fetch=original;}
});
test('return client preserves HTTP rejection status and backend code; never auto-retries',async()=>{
  const original=globalThis.fetch;let requests=0;
  globalThis.fetch=async()=>{requests++;return new Response(JSON.stringify({message:'Synthetic owner denied',code:'FORBIDDEN'}),{status:403});};
  try{
    await assert.rejects(returnTrackedOrder('fixture-shop','tracked-invoice',body,'same-key-123456'),e=>{
      assert.ok(e instanceof OrderRequestError);assert.equal(e.status,403);assert.equal(e.code,'FORBIDDEN');assert.match(e.message,/FORBIDDEN/);return true;
    });assert.equal(requests,1);
  }finally{globalThis.fetch=original;}
});
test('malformed or mismatched success is an unknown outcome, not financial success',async()=>{
  const original=globalThis.fetch;
  try{
    for(const change of [
      {creditMinor:9999},{refundAmountMinor:9999},{dueMinor:-1},{invoiceId:'other-invoice'},
      {recordedOnly:false},{externalReversalExecuted:true},{physicalRestockedPieces:2},
      {method:'MANUAL_BANK'},{reference:'unexpected'},{recordedAt:'invalid'},{returnId:''},{refundId:''},{releasedByProduct:[{productId:'product-1',pieces:-1}]}
    ]){
      globalThis.fetch=async()=>new Response(JSON.stringify({...trackedReturnRecord,...change}),{status:200});
      await assert.rejects(returnTrackedOrder('fixture-shop','tracked-invoice',body,'same-key-123456'),/নিশ্চিত ফল/);
    }
  }finally{globalThis.fetch=original;}
});
test('same key/body can replay exact success after an uncertain network outcome',async()=>{
  const original=globalThis.fetch;const attempts:Array<{body:unknown;headers:unknown}>=[];
  globalThis.fetch=async(_url,init)=>{
    attempts.push({body:init?.body,headers:init?.headers});
    if(attempts.length===1)throw new TypeError('Synthetic network loss');
    return new Response(JSON.stringify({...trackedReturnRecord,replayed:true}),{status:200});
  };
  try{
    await assert.rejects(returnTrackedOrder('fixture-shop','tracked-invoice',body,'same-key-123456'),/network loss/);
    const result=await returnTrackedOrder('fixture-shop','tracked-invoice',body,'same-key-123456');
    assert.equal(result.replayed,true);assert.deepEqual(attempts[0],attempts[1]);
  }finally{globalThis.fetch=original;}
});
test('owner impact is separate credit/refund/zero physical/restock; cashier renders no tracked UI',()=>{
  const props={open:true,shopId:'fixture-shop',detail:refundDetail,active:true,role:'OWNER' as const,onClose:()=>{},onRecorded:()=>{}};
  const html=renderToStaticMarkup(React.createElement(TrackedReturnDialog,props));
  for(const text of ['রিফান্ড সর্বোচ্চ','credit সমন্বয়','শারীরিক ফেরত','০ / না','রিজার্ভ মুক্ত','রেকর্ডমাত্র','স্বয়ংক্রিয় রিভার্সাল হবে না'])assert.ok(html.includes(text),text);
  assert.equal((html.match(/type="checkbox"/g)??[]).length,1,'one explicit financial confirmation; no physical return checkbox');
  assert.equal((html.match(/type="number"/g)??[]).length,0,'no unsupported partial refund/quantity inputs');
  assert.equal(renderToStaticMarkup(React.createElement(TrackedReturnDialog,{...props,role:'CASHIER'})),'');
  assert.equal(renderToStaticMarkup(React.createElement(TrackedOrders,{shopId:'fixture-shop',shopName:'Synthetic',active:true,role:'CASHIER'})),'');
});
test('ordinary refund remains full-only and preserves existing cashier permission hint',()=>{
  const html=renderToStaticMarkup(React.createElement(RefundDialog,{open:true,shopId:'fixture-shop',invoiceId:'ordinary-invoice',invoiceNumber:'BILL-1',status:'POSTED',totalMinor:10000,role:'CASHIER',onClose:()=>{},onRecorded:()=>{}}));
  assert.ok(html.includes('পূর্ণ বিক্রির রিফান্ড রেকর্ড'));assert.ok(html.includes('৳100.00'));
  assert.ok(html.includes('ক্যাশিয়ার কেবল মালিকের অনুমতিতে'));assert.ok(html.includes('স্বয়ংক্রিয় রিভার্সাল হবে না'));
  assert.equal((html.match(/type="number"/g)??[]).length,0);
});

test('refund money display keeps the final poisha at the safe integer boundary',()=>{
  const total=Number.MAX_SAFE_INTEGER;
  const html=renderToStaticMarkup(React.createElement(RefundDialog,{open:true,shopId:'fixture-shop',invoiceId:'ordinary-invoice',invoiceNumber:'BILL-1',status:'POSTED',totalMinor:total,role:'OWNER',onClose:()=>{},onRecorded:()=>{}}));
  const expected='৳'+(BigInt(total)/100n).toLocaleString('en-BD')+'.91';
  assert.ok(html.includes(expected),expected);
});


test('tracked full refund permits safe totals over the per-installment cap but never unsafe integers',()=>{
  const detail=structuredClone(refundDetail);
  for(const amount of [1_000_000_000_000,1_000_000_000_001,2_000_000_000_000]){
    Object.assign(detail.order,{totalMinor:amount,receivedMinor:amount,netReceivedMinor:amount,adjustedTotalMinor:amount});
    detail.order.lineItems[0].lineTotalMinor=amount;
    detail.payments=amount<=1_000_000_000_000?[{...detail.payments[0],amountMinor:amount}]:[
      {...detail.payments[0],amountMinor:1_000_000_000_000},
      {...detail.payments[0],id:'second-payment',amountMinor:amount-1_000_000_000_000}
    ];
    assert.equal(trackedReturnAvailability(detail,'OWNER',true).enabled,true);
  }
  Object.assign(detail.order,{totalMinor:Number.MAX_SAFE_INTEGER+1,receivedMinor:Number.MAX_SAFE_INTEGER+1});
  assert.equal(trackedReturnAvailability(detail,'OWNER',true).enabled,false);
});
