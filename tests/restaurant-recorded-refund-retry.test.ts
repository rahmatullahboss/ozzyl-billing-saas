import assert from 'node:assert/strict';
import {test} from 'node:test';
import {clearRecordedRefundPending,readRecordedRefundPending,
 recordedRefundStorageKey,saveRecordedRefundPending,sameRecordedRefundSource,
 type RecordedRefundPending} from '../web/restaurant-recorded-refund-retry.js';

const shop='00000000-0000-4000-8000-000000000001';
const invoice='00000000-0000-4000-8000-000000000002';
class MemorySessionStorage{
 values=new Map<string,string>();
 getItem(key:string){return this.values.get(key)??null;}
 setItem(key:string,value:string){this.values.set(key,value);}
 removeItem(key:string){this.values.delete(key);}
}
const pending=():RecordedRefundPending=>({
 idempotencyKey:'recorded_refund_retry_0000000001',
 payload:{expectedTotalMinor:6000,method:'CASH',
  reason:'Approved full recorded restaurant refund',reference:null}
});

test('exact original request is recovered after navigation, never a newly generated key',()=>{
 const store=new MemorySessionStorage(),request=pending();
 assert.equal(saveRecordedRefundPending(store,shop,invoice,request),true);
 assert.deepEqual(readRecordedRefundPending(store,shop,invoice,'6000'),
  {kind:'pending',pending:request});
});
test('same request can safely be saved again but different key and amount cannot replace it',()=>{
 const store=new MemorySessionStorage(),original=pending();
 assert.equal(saveRecordedRefundPending(store,shop,invoice,original),true);
 assert.equal(saveRecordedRefundPending(store,shop,invoice,original),true);
 const different={...original,idempotencyKey:'recorded_refund_retry_0000000002'};
 assert.equal(saveRecordedRefundPending(store,shop,invoice,different),false);
 const altered={...original,payload:{...original.payload,expectedTotalMinor:6001}};
 assert.equal(saveRecordedRefundPending(store,shop,invoice,altered),false);
 assert.deepEqual(readRecordedRefundPending(store,shop,invoice,'6000'),
  {kind:'pending',pending:original});
});
test('saved retry is scoped to exact shop and invoice',()=>{
 const store=new MemorySessionStorage(),original=pending();
 assert.equal(saveRecordedRefundPending(store,shop,invoice,original),true);
 assert.deepEqual(readRecordedRefundPending(store,shop,'00000000-0000-4000-8000-000000000099','6000'),
  {kind:'empty'});
 assert.deepEqual(readRecordedRefundPending(store,'00000000-0000-4000-8000-000000000099',invoice,'6000'),
  {kind:'empty'});
});
test('changed original invoice amount requires manual review, not new request creation',()=>{
 const store=new MemorySessionStorage();
 assert.equal(saveRecordedRefundPending(store,shop,invoice,pending()),true);
 assert.deepEqual(readRecordedRefundPending(store,shop,invoice,'6001'),{kind:'invalid'});
});
test('corrupt, overlong or forged browser-state payload fails closed',()=>{
 const store=new MemorySessionStorage(),key=recordedRefundStorageKey(shop,invoice);
 for(const raw of ['{','x'.repeat(2049),JSON.stringify({
  version:1,shopId:shop,invoiceId:invoice,pending:{
   idempotencyKey:'recorded_refund_retry_0000000001',
   payload:{...pending().payload,reference:'  altered  '}
  }})]){
  store.setItem(key,raw);
  assert.deepEqual(readRecordedRefundPending(store,shop,invoice,'6000'),{kind:'invalid'});
  assert.equal(saveRecordedRefundPending(store,shop,invoice,pending()),false);
 }
});
test('storage permission failures prevent mutation request from being safely queued',()=>{
 const broken={getItem:(_key:string):string|null=>{throw Error('storage disabled');},
  setItem:(_key:string,_value:string):void=>{throw Error('storage disabled');}};
 assert.deepEqual(readRecordedRefundPending(broken,shop,invoice,'6000'),{kind:'invalid'});
 assert.equal(saveRecordedRefundPending(broken,shop,invoice,pending()),false);
});
test('verified success clears only that invoice request; no other invoice is affected',()=>{
 const store=new MemorySessionStorage(),another='00000000-0000-4000-8000-000000000003';
 assert.equal(saveRecordedRefundPending(store,shop,invoice,pending()),true);
 assert.equal(saveRecordedRefundPending(store,shop,another,pending()),true);
 clearRecordedRefundPending(store,shop,invoice);
 assert.deepEqual(readRecordedRefundPending(store,shop,invoice,'6000'),{kind:'empty'});
 assert.equal(readRecordedRefundPending(store,shop,another,'6000').kind,'pending');
});

test('mounted Owner refund form cannot reuse old request for another invoice with same amount',()=>{
 const original={shopId:shop,invoiceId:invoice,originalTotalMinor:'6000'};
 assert.equal(sameRecordedRefundSource(original,{...original}),true);
 assert.equal(sameRecordedRefundSource(original,{
  ...original,invoiceId:'00000000-0000-4000-8000-000000000099'}),false);
});
test('mounted Owner refund form rejects tenant change even when invoice and amount are unchanged',()=>{
 const original={shopId:shop,invoiceId:invoice,originalTotalMinor:'6000'};
 assert.equal(sameRecordedRefundSource(original,{
  ...original,shopId:'00000000-0000-4000-8000-000000000099'}),false);
});
test('mounted Owner refund form rejects changed original amount on the same invoice',()=>{
 const original={shopId:shop,invoiceId:invoice,originalTotalMinor:'6000'};
 assert.equal(sameRecordedRefundSource(original,{...original,originalTotalMinor:'6001'}),false);
});
