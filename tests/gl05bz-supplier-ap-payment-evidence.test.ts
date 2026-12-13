import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSupplierPaymentEvidence as project,loadSupplierPaymentEvidenceTx}
 from '../src/retail/gl-supplier-ap-payment-evidence.js';
const shop='11111111-1111-4111-8111-111111111111';
const zero={paymentCount:'0',cashCount:'0',bankCount:'0',mobileCount:'0',
 invalidSourceCount:'0',cashMinor:'0',bankMinor:'0',mobileMinor:'0'};
test('GL05BZ empty source cannot imply verified payment, mapping, posting',()=>{
 const r=project(zero);
 assert.equal(r.status,'NO_RECORDED_SUPPLIER_PAYMENTS');
 assert.equal(r.scanComplete,true);
 assert.equal(r.bankDisbursementVerified,false);
 assert.equal(r.canPostJournal,false);
});
test('GL05BZ exact methods with amounts remain recorded-only',()=>{
 const r=project({...zero,paymentCount:'3',cashCount:'1',bankCount:'1',
  mobileCount:'1',cashMinor:'100',bankMinor:'200',mobileMinor:'300'});
 assert.equal(r.status,'RECORDED_METHODS_NOT_DISBURSEMENT_VERIFIED');
 assert.equal(r.bankMinor,'200');
 assert.equal(r.mobileDisbursementVerified,false);
 assert.equal(r.cashHandoverVerified,false);
});
test('GL05BZ bad source count hides every amount rather than false-finance total',()=>{
 const r=project({...zero,paymentCount:'2',cashCount:'2',cashMinor:'200',
  invalidSourceCount:'1'});
 assert.equal(r.status,'RECORDED_PAYMENT_SOURCE_CONFLICT');
 assert.equal(r.invalidSourceCount,'1');
 assert.equal(r.cashMinor,null);
 assert.equal(r.bankMinor,null);
 assert.equal(r.mobileMinor,null);
});
test('GL05BZ large bound 10000 completed and >10000 overflow never partial',()=>{
 const ok=project({...zero,paymentCount:'10000',bankCount:'10000',bankMinor:'10000'});
 assert.equal(ok.scanComplete,true);
 const over=project({...zero,paymentCount:'10001',bankCount:'10001',
  bankMinor:(9007199254740991n*10001n).toString()});
 assert.equal(over.status,'PAYMENT_SCAN_OVERFLOW');
 assert.equal(over.scanComplete,false);
 assert.equal(over.paymentCount,null);
 assert.equal(over.bankMinor,null);
 assert.equal(over.canPostJournal,false);
});
test('GL05BZ count mismatch and invalid money rejected',()=>{
 for(const row of [
  {...zero,paymentCount:'1'},
  {...zero,cashCount:'1',cashMinor:'1'},
  {...zero,paymentCount:'1',cashCount:'1',cashMinor:'0'},
  {...zero,paymentCount:'1',cashCount:'1',cashMinor:'01'},
  {...zero,paymentCount:'1',cashCount:'1',invalidSourceCount:'2'},
  {...zero,bankMinor:'2'},
  {...zero,bankCount:'1',paymentCount:'1',bankMinor:'-2'},
  {...zero,paymentCount:'10002'}
 ])assert.throws(()=>project(row),/GL05BZ_/);
});
test('GL05BZ query is one shop-scoped bounded SELECT with no write',async()=>{
 const queries:{sql:string;params:unknown[]}[]=[];
 const tx={query:async(sql:string,params:unknown[])=>{
  queries.push({sql,params});return {rows:[{...zero,paymentCount:'1',
   bankCount:'1',bankMinor:'150'}]};
 }} as never;
 const r=await loadSupplierPaymentEvidenceTx(tx,shop);
 assert.equal(r.status,'RECORDED_METHODS_NOT_DISBURSEMENT_VERIFIED');
 assert.deepEqual(queries[0].params,[shop]);
 assert.equal(queries.length,1);
 assert.match(queries[0].sql,/LIMIT 10001/);
 assert.match(queries[0].sql,/pay\.shop_id=\$1::uuid/);
 assert.match(queries[0].sql,/LEFT JOIN public\.purchase_payables/);
 assert.match(queries[0].sql,/recorded_only IS DISTINCT FROM TRUE/);
 assert.ok(!/\b(?:INSERT|UPDATE|DELETE|TRUNCATE|GRANT|ALTER|DROP)\b/i.test(queries[0].sql));
 await assert.rejects(loadSupplierPaymentEvidenceTx(tx,'bad'),/GL05BZ_INVALID_SHOP/);
});
test('GL05BZ no row or multiple rows never certifies source',async()=>{
 for(const rows of [[],[zero,zero]]) {
  const tx={query:async()=>({rows})} as never;
  await assert.rejects(loadSupplierPaymentEvidenceTx(tx,shop),/GL05BZ_NONUNIQUE_AGGREGATE/);
 }
});
