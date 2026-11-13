import test from 'node:test';
import assert from 'node:assert/strict';
import {pathaoAdapter,pathaoReady,verifyPathaoMerchantStore} from '../src/courier-providers/pathao.js';
import type {MerchantPathaoCredentials,CourierBookingInput} from '../src/courier-providers/contracts.js';

const merchant:MerchantPathaoCredentials={
  clientId:'qa-client-267',clientSecret:'qa-secret-not-live',
  username:'test@example.invalid',password:'synthetic-test-password',
  storeId:123456,environment:'SANDBOX'
};
const request:CourierBookingInput={
  bookingRef:'OZZ-12345678-1234-1234-1234-123456789012',
  name:'QA Buyer',phone:'01712345678',address:'Road 3, Barguna Sadar, Barguna District',
  dueMinor:12550,note:'Keep parcel sealed',packageQuantity:2,packageWeightKg:0.75
};
test('Pathao requires complete address, explicitly declared weight and quantity',()=>{
  assert.equal(pathaoReady(request),true);
  for(const change of [
    {packageWeightKg:null},{packageWeightKg:0.25},{packageWeightKg:10.01},
    {packageQuantity:0},{packageQuantity:51},{address:'Too short'}
  ]){
    assert.equal(pathaoReady({...request,...change}),false,JSON.stringify(change));
  }
});
test('Pathao uses merchant-injected OAuth + official address auto-detection payload',async()=>{
  const calls:string[]=[];
  const transport:typeof fetch=async(input,init)=>{
    const url=String(input);
    calls.push(url);
    const payload=JSON.parse(String(init?.body)) as Record<string,unknown>;
    if(url.endsWith('/issue-token')){
      assert.equal(payload.client_id,merchant.clientId);
      assert.equal(payload.client_secret,merchant.clientSecret);
      assert.equal(payload.username,merchant.username);
      assert.equal(payload.password,merchant.password);
      return new Response(JSON.stringify({access_token:'test-token-pathao-not-live'}),
        {status:200});
    }
    assert.equal(url,'https://courier-api-sandbox.pathao.com/aladdin/api/v1/orders');
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer test-token-pathao-not-live');
    assert.equal(payload.store_id,merchant.storeId);
    assert.equal(payload.merchant_order_id,request.bookingRef);
    assert.equal(payload.item_weight,0.75);
    assert.equal(payload.item_quantity,2);
    assert.equal(payload.amount_to_collect,125.5);
    assert.equal(payload.recipient_phone,'01712345678');
    for(const omitted of ['recipient_city','recipient_zone','recipient_area','client_secret','password'])
      assert.equal(Object.hasOwn(payload,omitted),false,omitted);
    return new Response(JSON.stringify({code:200,data:{consignment_id:'PATHAO_QA_099'}}),{status:200});
  };
  assert.deepEqual(await pathaoAdapter.book(merchant,request,transport),
    {kind:'success',id:'PATHAO_QA_099',tracking:'PATHAO_QA_099'});
  assert.equal(calls.length,2);
});
test('Pathao has NO global fallback, no requests without weight or before live approval',async()=>{
  let outbound=0;
  const transport:typeof fetch=async()=>{outbound++;throw Error('Unexpected provider call');};
  assert.equal((await pathaoAdapter.book(merchant,{...request,packageWeightKg:null},transport)).kind,'rejected');
  const prev=process.env.OZZYL_PATHAO_LIVE_BOOKING_ENABLED;
  delete process.env.OZZYL_PATHAO_LIVE_BOOKING_ENABLED;
  try{
    assert.equal((await pathaoAdapter.book({...merchant,environment:'PRODUCTION'},request,transport)).kind,'rejected');
  }finally{
    if(prev!==undefined)process.env.OZZYL_PATHAO_LIVE_BOOKING_ENABLED=prev;
  }
  assert.equal(outbound,0);
});
test('unknown create_order response never retries; Pathao cannot infer consignment ID by invoice',async()=>{
  let orderCalls=0;
  const transport:typeof fetch=async(input)=>{
    if(String(input).endsWith('/issue-token'))
      return new Response(JSON.stringify({access_token:'test-token-pathao-not-live'}),{status:200});
    orderCalls++;
    return new Response('unexpected upstream',{status:502});
  };
  assert.deepEqual(await pathaoAdapter.book(merchant,request,transport),
    {kind:'ambiguous',code:'NETWORK_UNKNOWN'});
  assert.equal(orderCalls,1);
  assert.deepEqual(await pathaoAdapter.lookupByInvoice(merchant,request.bookingRef,transport),{kind:'unknown'});
  assert.equal(orderCalls,1);
});

test('Pathao merchant pickup verification uses read-only /stores and checks ACTIVE store ownership',async()=>{
  const calls:string[]=[];
  const transport:typeof fetch=async(input,init)=>{
    const url=String(input);calls.push(url);
    if(url.endsWith('/issue-token'))
      return new Response(JSON.stringify({access_token:'test-token-pathao-not-live'}),{status:200});
    assert.equal(url,'https://courier-api-sandbox.pathao.com/aladdin/api/v1/stores');
    assert.equal(init?.method,'GET');
    assert.equal(new Headers(init?.headers).get('authorization'),'Bearer test-token-pathao-not-live');
    return new Response(JSON.stringify({code:200,data:{data:[
      {store_id:12345,is_active:1},
      {store_id:merchant.storeId,is_active:1}
    ]}}),{status:200});
  };
  assert.equal(await verifyPathaoMerchantStore(merchant,transport),true);
  assert.deepEqual(calls,[
    'https://courier-api-sandbox.pathao.com/aladdin/api/v1/issue-token',
    'https://courier-api-sandbox.pathao.com/aladdin/api/v1/stores'
  ]);
  assert.equal(await verifyPathaoMerchantStore({...merchant,storeId:98999},transport),false);
  assert.equal(calls.filter(x=>x.endsWith('/orders')).length,0);
});
test('Pathao pickup verification rejects inactive/invalid store and failed login',async()=>{
  let orders=0;
  const token:typeof fetch=async(input)=>{
    if(String(input).endsWith('/issue-token'))
      return new Response(JSON.stringify({access_token:'test-token-pathao-not-live'}),{status:200});
    orders++;
    return new Response(JSON.stringify({code:200,data:{data:[
      {store_id:merchant.storeId,is_active:0}
    ]}}),{status:200});
  };
  assert.equal(await verifyPathaoMerchantStore(merchant,token),false);
  assert.equal(orders,1,'Only read-only store lookup, never booking');
  let authCalls=0;
  const badLogin:typeof fetch=async()=>{
    authCalls++;
    return new Response(JSON.stringify({code:401}),{status:401});
  };
  assert.equal(await verifyPathaoMerchantStore(merchant,badLogin),false);
  assert.equal(authCalls,1,'Failed auth cannot query store or create an order');
  assert.equal(await verifyPathaoMerchantStore({...merchant,storeId:0},badLogin),false);
  assert.equal(authCalls,1,'Invalid Store ID fails before any provider call');
});
