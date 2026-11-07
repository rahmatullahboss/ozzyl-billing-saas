import test from 'node:test';
import assert from 'node:assert/strict';
import {OrderRequestError,trackedQuantityMilli,trackedReturnAvailability,trackedPartialAvailability,
  returnTrackedOrder,requestPartialQuote,acceptPartialQuote,partialRefundMinor,
  type TrackedReturnInput,type TrackedPartialQuoteDraft} from '../web/order-delivery-api.js';
import {refundDetail,trackedReturnRecord,fullReturnDetail,fullReturnResponse,
  partialItemsDetail,partialItemsAfterFirstEvent,partialItemsQuote,partialItemsResult} from './fixtures/refund-responses.js';

const legacyBody:TrackedReturnInput={confirmed:true,scope:'FULL_UNDELIVERED',
  reason:'Synthetic full undelivered return',expectedCreditMinor:10000,refundAmountMinor:10000,method:'CASH'};
test('UI availability rejects missing money snapshots and invalid roles',()=>{
  for(const field of ['creditAdjustmentMinor','refundedMinor','netReceivedMinor','adjustedTotalMinor'] as const){
    const detail=structuredClone(refundDetail);delete detail.order[field];
    assert.equal(trackedReturnAvailability(detail,'OWNER',true).enabled,false);
  }
  assert.equal(trackedReturnAvailability(refundDetail,'CASHIER',true).enabled,false);
  assert.equal(trackedReturnAvailability(refundDetail,'OWNER',false).enabled,false);
  assert.equal(trackedReturnAvailability(refundDetail,'OWNER',true).mode,'FULL_UNDELIVERED');
});
test('real supported FULL_RETURN states: partial-paid, partial-delivered, delivered unpaid/full-paid',()=>{
  for(const kind of ['PARTIAL_UNDELIVERED','PARTIAL_DELIVERED','FULL_DELIVERED','UNPAID_DELIVERED'] as const){
    const d=fullReturnDetail(kind);
    assert.deepEqual(trackedReturnAvailability(d,'OWNER',true),{enabled:true,reason:'',mode:'FULL_RETURN'},kind);
  }
});
test('unsafe stock, service, old history or unsupported unpaid untouched remain closed',()=>{
  const changes=[
    (d:typeof refundDetail)=>{d.order.lineItems[0].requiresDelivery=false;},
    (d:typeof refundDetail)=>{d.order.lineItems[0].reservedPieces=-1;},
    (d:typeof refundDetail)=>{d.order.lineItems[0].lineTotalMinor=9999;},
    (d:typeof refundDetail)=>{d.payments[0].amountMinor=1;},
    (d:typeof refundDetail)=>{d.order.totalMinor=Number.MAX_SAFE_INTEGER+1;},
    (d:typeof refundDetail)=>{d.order.creditAdjustmentMinor=1;},
    (d:typeof refundDetail)=>{d.order.refundedMinor=1;},
    (d:typeof refundDetail)=>{d.order.deliveryStage='FULFILLED';},
    (d:typeof refundDetail)=>{d.order.receivedMinor=0;d.order.netReceivedMinor=0;d.order.dueMinor=10000;d.order.paymentStatus='UNPAID';d.payments=[];},
    (d:typeof refundDetail)=>{d.order.status='VOIDED';}
  ];
  for(const change of changes){
    const d=structuredClone(refundDetail);change(d);
    assert.equal(trackedReturnAvailability(d,'OWNER',true).enabled,false);
  }
  const partial=fullReturnDetail('PARTIAL_DELIVERED');
  partial.handovers[0].items[0].quantity='0.500';
  assert.equal(trackedReturnAvailability(partial,'OWNER',true).enabled,false);
  partial.handovers[0].items[0].quantity='1.000';
  partial.handovers[0].items.push({invoiceLineId:'foreign-line',quantity:'1'});
  assert.equal(trackedReturnAvailability(partial,'OWNER',true).enabled,false);
});
test('paid events and exact thousandths are reconciled with bigint, no float rounding',()=>{
  const d=structuredClone(refundDetail);
  d.payments=[{...d.payments[0],amountMinor:9999},{...d.payments[0],id:'p2',amountMinor:1}];
  assert.equal(trackedReturnAvailability(d,'OWNER',true).enabled,true);
  d.payments.push({...d.payments[0],id:'p3',amountMinor:1});
  assert.equal(trackedReturnAvailability(d,'OWNER',true).enabled,false);
  assert.equal(trackedQuantityMilli('0.001'),1n);
  assert.equal(trackedQuantityMilli('1.125'),1125n);
  assert.equal(trackedQuantityMilli('1.1234'),null);
});
test('valid full prepaid return may exceed single installment limit but never unsafe JS integer',()=>{
  const d=structuredClone(refundDetail);
  const amount=2_000_000_000_000;
  Object.assign(d.order,{totalMinor:amount,receivedMinor:amount,netReceivedMinor:amount,adjustedTotalMinor:amount});
  d.order.lineItems[0].lineTotalMinor=amount;
  d.payments=[{...d.payments[0],amountMinor:1_000_000_000_000},
    {...d.payments[0],id:'p2',amountMinor:1_000_000_000_000}];
  assert.equal(trackedReturnAvailability(d,'OWNER',true).enabled,true);
  d.order.totalMinor=Number.MAX_SAFE_INTEGER+1;
  assert.equal(trackedReturnAvailability(d,'OWNER',true).enabled,false);
});
test('legacy return POST keeps exact encoded route, method, idempotency and body',async()=>{
  const original=globalThis.fetch,requests:Array<{url:string;init:RequestInit}>=[];
  globalThis.fetch=async(url,init)=>{requests.push({url:String(url),init:init!});
    return new Response(JSON.stringify({...trackedReturnRecord,invoiceId:'invoice / id',replayed:true}),{status:200});};
  try{
    assert.equal((await returnTrackedOrder('shop / id','invoice / id',legacyBody,'same-key-123456')).replayed,true);
    assert.equal(requests.length,1);
    assert.equal(requests[0].url,'/api/shops/shop%20%2F%20id/orders/invoice%20%2F%20id/returns');
    assert.equal(requests[0].init.method,'POST');
    assert.equal(requests[0].init.credentials,'same-origin');
    assert.equal(requests[0].init.cache,'no-store');
    assert.equal((requests[0].init.headers as Record<string,string>)['idempotency-key'],'same-key-123456');
    assert.deepEqual(JSON.parse(String(requests[0].init.body)),legacyBody);
  }finally{globalThis.fetch=original;}
});
test('FULL_RETURN client accepts exact inspected restock response and zero paid/no refund record',async()=>{
  const original=globalThis.fetch;
  const d=fullReturnDetail('PARTIAL_DELIVERED');
  const body:TrackedReturnInput={confirmed:true,scope:'FULL_RETURN',reason:'Inspected all physical returns',
    expectedCreditMinor:10000,refundAmountMinor:3000,method:'CASH',
    receivedItems:[{invoiceLineId:'line-1',quantity:'1.000',inspected:true}]};
  try{
    globalThis.fetch=async()=>new Response(JSON.stringify(fullReturnResponse(d)),{status:201});
    const result=await returnTrackedOrder('fixture-shop','tracked-invoice',body,'same-key-123456');
    assert.equal(result.scope,'FULL_RETURN');
    assert.equal(result.physicalRestockedPieces,1);
    const unpaid=fullReturnDetail('UNPAID_DELIVERED');
    globalThis.fetch=async()=>new Response(JSON.stringify(fullReturnResponse(unpaid)),{status:201});
    const zero:TrackedReturnInput={...body,refundAmountMinor:0};
    delete zero.method;
    const free=await returnTrackedOrder('fixture-shop','tracked-invoice',zero,'same-key-234567');
    assert.equal(free.refundId,null);
    assert.equal(free.recordedOnly,false);
  }finally{globalThis.fetch=original;}
});
test('malformed FULL_RETURN success cannot commit UI success or rewrite receipt/stock',async()=>{
  const original=globalThis.fetch;
  const d=fullReturnDetail('PARTIAL_DELIVERED');
  const body:TrackedReturnInput={confirmed:true,scope:'FULL_RETURN',reason:'Inspected all physical returns',
    expectedCreditMinor:10000,refundAmountMinor:3000,method:'CASH',
    receivedItems:[{invoiceLineId:'line-1',quantity:'1.000',inspected:true}]};
  try{
    for(const change of [{invoiceId:'other'},{scope:'FULL_UNDELIVERED'},
      {creditMinor:10001},{refundAmountMinor:3001},{physicalRestockedPieces:2},
      {restockedByProduct:[{productId:'product-1',pieces:2}]},{recordedOnly:false},
      {refundId:null},{externalReversalExecuted:true},{recordedAt:'invalid'},
      {method:null},{dueMinor:-1},{releasedByProduct:[{productId:'product-1',pieces:-1}]}]){
      globalThis.fetch=async()=>new Response(JSON.stringify({...fullReturnResponse(d),...change}),{status:200});
      await assert.rejects(returnTrackedOrder('fixture-shop','tracked-invoice',body,'same-key-123456'),/নিশ্চিত ফল/);
    }
  }finally{globalThis.fetch=original;}
});
test('HTTP rejection retains status & no automatic replay; unknown outcome may retry same key',async()=>{
  const original=globalThis.fetch;let calls=0;
  try{
    globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({message:'Unauthorized',code:'FORBIDDEN'}),{status:403});};
    await assert.rejects(returnTrackedOrder('fixture-shop','tracked-invoice',legacyBody,'same-key-123456'),e=>{
      assert.ok(e instanceof OrderRequestError);assert.equal(e.status,403);assert.equal(e.code,'FORBIDDEN');return true;});
    assert.equal(calls,1);
    const requests:string[]=[];globalThis.fetch=async(_url,init)=>{
      requests.push(String(init?.body)+String((init?.headers as Record<string,string>)['idempotency-key']));
      if(requests.length===1)throw new TypeError('Synthetic loss');
      return new Response(JSON.stringify({...trackedReturnRecord,replayed:true}),{status:200});
    };
    await assert.rejects(returnTrackedOrder('fixture-shop','tracked-invoice',legacyBody,'same-key-123456'),/Synthetic loss/);
    assert.equal((await returnTrackedOrder('fixture-shop','tracked-invoice',legacyBody,'same-key-123456')).replayed,true);
    assert.deepEqual(requests[0],requests[1]);
  }finally{globalThis.fetch=original;}
});

test('PARTIAL_ITEMS availability accepts repeated credits and rejects stale/incomplete detail',()=>{
  for(const d of [partialItemsDetail(),partialItemsAfterFirstEvent()]){
    assert.deepEqual(trackedPartialAvailability(d,'OWNER',true),{enabled:true,reason:''});
    assert.equal(trackedPartialAvailability(d,'CASHIER',true).enabled,false);
    assert.equal(trackedPartialAvailability(d,'OWNER',false).enabled,false);
  }
  for(const corrupt of [
    (d:ReturnType<typeof partialItemsDetail>)=>{delete d.order.lineItems[0].returnedQuantity;},
    (d:ReturnType<typeof partialItemsDetail>)=>{d.order.lineItems[0].returnedReceivedQuantity='4';},
    (d:ReturnType<typeof partialItemsDetail>)=>{d.order.creditAdjustmentMinor=1;},
    (d:ReturnType<typeof partialItemsDetail>)=>{d.order.lineItems[0].netDeliveredQuantity='2';},
    (d:ReturnType<typeof partialItemsDetail>)=>{d.handovers[0].items[0].quantity='2';},
    (d:ReturnType<typeof partialItemsDetail>)=>{d.order.status='VOIDED';},
  ]){
    const d=partialItemsDetail();corrupt(d);assert.equal(trackedPartialAvailability(d,'OWNER',true).enabled,false);
  }
});
test('PARTIAL_ITEMS amount strings are exact paisha and never floating-point/unsafe',()=>{
  assert.equal(partialRefundMinor('0'),0);
  assert.equal(partialRefundMinor('50.03'),5003);
  assert.equal(partialRefundMinor('90071992547409.91'),9007199254740991);
  assert.equal(partialRefundMinor('0.001'),null);
  assert.equal(partialRefundMinor('-1'),null);
  assert.equal(partialRefundMinor('Infinity'),null);
  assert.equal(partialRefundMinor('90071992547410.00'),null);
});
test('PARTIAL_ITEMS authenticated server quote must exactly match memo, selected items, exact amount, effects and version',async()=>{
  const d=partialItemsDetail();
  const draft:TrackedPartialQuoteDraft={scope:'PARTIAL_ITEMS',refundAmountMinor:0,items:[{
    invoiceLineId:'line-1',quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]};
  const q=partialItemsQuote(d,draft);
  assert.ok(acceptPartialQuote(d,draft,q));
  for(const change of [
    {invoiceId:'cross-invoice'},{orderUpdatedAt:'stale'}, {verified:false}, {expectedCreditBeforeMinor:1},
    {expectedCreditMinor:9501}, {dueMinor:9999}, {allReturned:true}, {refundAmountMinor:1},
    {items:[{...draft.items[0],restockable:true}]},
    {effects:[{...q.effects[0],restockedPieces:1}]},
    {effects:[{...q.effects[0],creditMinor:'9501'}]}
  ]){
    assert.equal(acceptPartialQuote(d,draft,{...q,...change}),null);
  }
  const original=globalThis.fetch;let calls=0;
  globalThis.fetch=async(url,init)=>{calls++;
    assert.equal(String(url),'/api/shops/fixture-shop/orders/tracked-invoice/returns/preview');
    assert.equal(init?.method,'POST');assert.equal(init?.cache,'no-store');
    assert.deepEqual(JSON.parse(String(init?.body)),draft);
    return new Response(JSON.stringify(q),{status:200});
  };
  try{assert.equal((await requestPartialQuote('fixture-shop','tracked-invoice',d,draft)).expectedCreditMinor,9500);
    assert.equal(calls,1);
  }finally{globalThis.fetch=original;}
});
test('PARTIAL_ITEMS client validates real response shape and rejects malformed 2xx without false success',async()=>{
  const d=partialItemsDetail();
  const draft:TrackedPartialQuoteDraft={scope:'PARTIAL_ITEMS',refundAmountMinor:0,items:[{
    invoiceLineId:'line-1',quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]};
  const input:TrackedReturnInput={confirmed:true,reason:'Native client contract regression',scope:'PARTIAL_ITEMS',
    expectedCreditBeforeMinor:0,expectedCreditMinor:9500,refundAmountMinor:0,items:draft.items};
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>new Response(JSON.stringify(partialItemsResult(d,draft)),{status:201});
    const ok=await returnTrackedOrder('fixture-shop','tracked-invoice',input,'same-key-123456');
    assert.equal(ok.scope,'PARTIAL_ITEMS');assert.equal(ok.status,'POSTED');assert.equal(ok.dueMinor,18000);
    const base=partialItemsResult(d,draft);
    for(const change of [
      {invoiceId:'wrong'},{scope:'FULL_RETURN'},{status:'REFUNDED'},{creditMinor:9501},
      {cumulativeCreditMinor:9501},{dueMinor:-1},{refundId:'fake-refund'},
      {effects:[{...base.effects[0],creditMinor:'9501'}]},
      {externalReversalExecuted:true},{recordedAt:'invalid'}
    ]){
      globalThis.fetch=async()=>new Response(JSON.stringify({...base,...change}),{status:200});
      await assert.rejects(returnTrackedOrder('fixture-shop','tracked-invoice',input,'same-key-123456'),/নিশ্চিত ফল/);
    }
  }finally{globalThis.fetch=original;}
});
