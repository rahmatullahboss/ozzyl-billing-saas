import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCollectionPayment,collectTrackedPayment,handoverTrackedOrder,getCollectionContext,type CollectionContext,buildOrderCancelDraft,cancelTrackedOrder} from '../web/order-delivery-api.js';
const branch={id:'actual-branch',name:'Actual',code:'B',active:true};
const context:CollectionContext={active:true,branches:[branch],shift:{id:'shift',branchId:branch.id}};
test('legacy body contains no G16 fields',()=>{
  assert.deepEqual(buildCollectionPayment(501,'CASH','  ','2026-11-20',null,''),{amountMinor:501,method:'CASH',receivedOn:'2026-11-20'});
  assert.deepEqual(buildCollectionPayment(501,'CASH','  ','2026-11-20',{active:false,branches:[],shift:null},''),{amountMinor:501,method:'CASH',receivedOn:'2026-11-20'});
});
test('cash uses actual open shift, not an unrelated requested branch',()=>{
  assert.deepEqual(buildCollectionPayment(501,'CASH',' R ','2026-11-20',context,'other'),{amountMinor:501,method:'CASH',receivedOn:'2026-11-20',reference:'R',branchId:'actual-branch',cashShiftId:'shift'});
  assert.throws(()=>buildCollectionPayment(501,'CASH','','2026-11-20',{...context,shift:null},'actual-branch'));
  assert.throws(()=>buildCollectionPayment(501,'CASH','','2026-11-20',{...context,branches:[]},'actual-branch'));
});
test('noncash uses explicit verified branch, no physical drawer; rejects invalid money',()=>{
  assert.deepEqual(buildCollectionPayment(501,'MANUAL_BANK','','2026-11-20',context,branch.id),{amountMinor:501,method:'MANUAL_BANK',receivedOn:'2026-11-20',branchId:branch.id});
  assert.throws(()=>buildCollectionPayment(501,'MANUAL_BANK','','2026-11-20',context,'other'));
  assert.throws(()=>buildCollectionPayment(0,'CASH','','2026-11-20',context,''));
  assert.throws(()=>buildCollectionPayment(1.5,'CASH','','2026-11-20',context,''));
});
test('frozen payment replay and combined handover preserve precise branch, date, amount and key',async()=>{
  const old=globalThis.fetch;
  const requests:Array<{url:string;body:string;key:string}>=[];
  globalThis.fetch=async(input,init)=>{
    requests.push({url:String(input),body:String(init?.body),key:new Headers(init?.headers).get('idempotency-key')??''});
    return new Response(JSON.stringify({newPaymentId:'paid'}),{status:200});
  };
  try{
    const payment=buildCollectionPayment(501,'CASH','','2026-11-20',context,'');
    await collectTrackedPayment('shop','invoice',payment,'same-key');
    await collectTrackedPayment('shop','invoice',payment,'same-key');
    assert.deepEqual(requests[0],requests[1]);
    assert.equal(JSON.parse(requests[0].body).receivedOn,'2026-11-20');
    await handoverTrackedOrder('shop','invoice',{items:[{invoiceLineId:'line',quantity:'1',serialNumbers:['IMEI-1']}],handedOverOn:'2026-11-20',payment},'atomic-key');
    assert.equal(requests[2].key,'atomic-key');
    assert.deepEqual(JSON.parse(requests[2].body).payment,payment);
    assert.deepEqual(JSON.parse(requests[2].body).items[0].serialNumbers,['IMEI-1']);
  }finally{globalThis.fetch=old;}
});
test('unpaid service void requires actual authorized branch; physical and legacy void preserve original semantics',async()=>{
  const reason='  Synthetic cancellation  ';
  assert.deepEqual(buildOrderCancelDraft(reason,true,context,'other'),{reason:'Synthetic cancellation'});
  assert.deepEqual(buildOrderCancelDraft(reason,false,null,'other'),{reason:'Synthetic cancellation'});
  assert.throws(()=>buildOrderCancelDraft(reason,false,context,'other'));
  const body=buildOrderCancelDraft(reason,false,context,branch.id);
  assert.deepEqual(body,{reason:'Synthetic cancellation',branchId:branch.id});
  const old=globalThis.fetch;const sent:string[]=[];
  globalThis.fetch=async(_url,init)=>{sent.push(JSON.stringify([init?.body,new Headers(init?.headers).get('idempotency-key')]));return new Response('{}',{status:200});};
  try{
    await cancelTrackedOrder('shop','invoice',body,'void-key');
    await cancelTrackedOrder('shop','invoice',body,'void-key');
    assert.equal(sent[0],sent[1]);
  }finally{globalThis.fetch=old;}
});
test('context reads authoritative active mode and filters inactive branches; unknown mode denied',async()=>{
  const old=globalThis.fetch;
  let current:unknown={g16Active:true,shift:{id:'shift',branchId:branch.id,status:'OPEN'}};
  globalThis.fetch=async(input)=>new Response(JSON.stringify(String(input).endsWith('/current')?current:{branches:[branch,{...branch,id:'inactive',active:false}]}),{status:200});
  try{
    assert.deepEqual(await getCollectionContext('shop'),context);
    current={g16Active:false,shift:null};
    assert.deepEqual(await getCollectionContext('shop'),{active:false,branches:[],shift:null});
    current={shift:null};
    await assert.rejects(()=>getCollectionContext('shop'));
  }finally{globalThis.fetch=old;}
});
