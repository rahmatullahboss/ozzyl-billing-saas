import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {after,test} from 'node:test';
import type {PoolClient} from 'pg';
import {createRestaurantPreparedFullRefundRecorder} from '../src/restaurant-prepared-recorded-refund.js';

const originalFlag=process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED;
const shop='00000000-0000-4000-8000-000000000001',
 invoice='00000000-0000-4000-8000-000000000002',
 actor='00000000-0000-4000-8000-000000000003',
 token='[REDACTED_SECRET]',
 key='rest09_refund_qa_key_001';
const request={expectedTotalMinor:6000,method:'CASH' as const,
 reason:'Original Restaurant meal was refunded',reference:null};
const sample={refund_id:'00000000-0000-4000-8000-000000000011',
 invoice_reversal_id:'00000000-0000-4000-8000-000000000012',
 recorded_refund_gl_id:'00000000-0000-4000-8000-000000000013',
 exact_replay:false,recorded_only:true,raw_ingredient_restored:false};
let recorder=createRestaurantPreparedFullRefundRecorder(async()=>{
 throw Error('RESTAURANT_REFUND_UNIT_RUNNER_NOT_CONFIGURED');
});
const configure=(reader:(sql:string,values?:unknown[])=>unknown)=>{
 const calls:Array<{sql:string;values:unknown[]|undefined}>=[];
 recorder=createRestaurantPreparedFullRefundRecorder(async <T>(
  _shopId:string,run:(tx:PoolClient)=>Promise<T>
 ):Promise<T>=>{
  // Deliberately isolated test-only query substitute; no runtime DB mutator.
  const client={query:async(sql:string,values?:unknown[])=>{
   calls.push({sql,values});
   return {rows:sql.includes('set_config')?[]:[reader(sql,values)]};
  }} as unknown as PoolClient;
  return run(client);
 });
 return calls;
};
const post=()=>recorder(shop,invoice,actor,token,key,request);
after(()=>{
 if(originalFlag===undefined)delete process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED;
 else process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED=originalFlag;
});
test('HTTP release flag OFF prevents even SQL call',async()=>{
 process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED='false';
 const calls=configure(()=>sample);
 await assert.rejects(post(),(e:unknown)=>
  (e as {code?:string}).code==='RESTAURANT_PREPARED_REFUND_DISABLED');
 assert.equal(calls.length,0);
});
test('released Owner call uses only the restricted source function with signed token GUC',async()=>{
 process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED='true';
 const calls=configure(()=>sample);
 const receipt=await post();
 assert.equal(calls.length,2);
 assert.match(calls[0].sql,/set_config\('app.g17_bearer_token'/);
 assert.deepEqual(calls[0].values,[token]);
 assert.match(calls[1].sql,/restaurant_record_full_prepared_refund/);
 assert.equal(calls[1].values?.[3],createHash('sha256').update(token).digest('hex'));
 assert.equal(calls[1].values?.[0],shop);
 assert.equal(calls[1].values?.[1],invoice);
 assert.equal(receipt.recordedOnly,true);
 assert.equal(receipt.rawIngredientRestored,false);
 assert.equal(receipt.externalBankOrCashSettlementConfirmed,false);
 assert.equal(receipt.recordedRefundAmountMinor,'6000');
 assert.ok(calls.every(c=>!/INSERT INTO stock_movements|UPDATE location_stock/i.test(c.sql)));
});
test('confirmed same-key SQL replay reports replay and no raw inventory restoration',async()=>{
 process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED='true';
 configure(()=>({...sample,exact_replay:true}));
 const receipt=await post();
 assert.equal(receipt.exactReplay,true);
 assert.equal(receipt.rawIngredientRestored,false);
});
test('missing original GL receipt or arbitrary stock-restored result fails closed',async()=>{
 process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED='true';
 for(const invalid of [{...sample,recorded_refund_gl_id:''},
   {...sample,raw_ingredient_restored:true},
   {...sample,recorded_only:false}]){
  configure(()=>invalid);
  await assert.rejects(post(),(e:unknown)=>
   (e as {code?:string}).code==='RESTAURANT_REFUND_RECEIPT_UNVERIFIED');
 }
});
test('SQL authority OFF and protected finance source errors map to safe HTTP failures',async()=>{
 process.env.OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED='true';
 for(const [sqlCode,expected] of [
  ['42501','RESTAURANT_RECORDED_REFUND_AUTHORITY_DENIED'],
  ['23514','RESTAURANT_RECORDED_REFUND_SOURCE_CONFLICT'],
  ['40001','RESTAURANT_RECORDED_REFUND_SOURCE_CONFLICT'],
  ['23505','RESTAURANT_RECORDED_REFUND_SOURCE_CONFLICT']
 ]){
  configure(()=>{
   throw Object.assign(new Error('REDACTED_DATABASE_ERROR'),{code:sqlCode});
  });
  await assert.rejects(post(),(e:unknown)=>
   (e as {code?:string}).code===expected);
 }
});
