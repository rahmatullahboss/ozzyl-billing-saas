import test from 'node:test';
import assert from 'node:assert/strict';
import {SOURCE_SCAN_LIMIT,projectSupplierApSourceAggregate as project,
 loadSupplierApSourceAggregateTx} from '../src/retail/gl-supplier-ap-source-aggregate.js';
const shop='11111111-1111-4111-8111-111111111111';
const sample={receiptCount:'0',payableCount:'0',
 missingPayableCount:'0',amountMismatchCount:'0',unlinkedPayableCount:'0'};
test('GL05BW empty source is not falsely recorded as reconciled or bank certified',()=>{
 const r=project(sample);
 assert.equal(r.status,'NO_RECORDED_AP_SOURCE');
 assert.equal(r.scanLimit,SOURCE_SCAN_LIMIT);
 assert.equal(r.scanComplete,true);
 assert.equal(r.canPostJournal,false);
 assert.equal(r.mappingApprovalVerified,false);
 assert.equal(r.bankSettlementVerified,false);
});
test('GL05BW full 9,999 recorded source records can be exact without any posting approval',()=>{
 const r=project({...sample,receiptCount:'9999',payableCount:'9999'});
 assert.equal(r.status,'RECORDED_SOURCE_LINKS_MATCH');
 assert.equal(r.scanComplete,true);
 assert.equal(r.receiptCount,'9999');
 assert.equal(r.journalAuditVerified,false);
});
test('GL05BW 10,000 is a complete cohort, 10,001 is incomplete and all counts null',()=>{
 const exact=project({...sample,receiptCount:'10000',payableCount:'10000'});
 assert.equal(exact.status,'RECORDED_SOURCE_LINKS_MATCH');
 const over=project({...sample,receiptCount:'10001',payableCount:'10001'});
 assert.equal(over.status,'SOURCE_SCAN_OVERFLOW');
 assert.equal(over.scanComplete,false);
 assert.equal(over.receiptCount,null);
 assert.equal(over.payableCount,null);
 assert.equal(over.amountMismatchCount,null);
 assert.equal(over.canPostJournal,false);
});
test('GL05BW source mismatch and missing link always signal recorded source conflict',()=>{
 const r=project({...sample,receiptCount:'5',payableCount:'4',
  missingPayableCount:'1',amountMismatchCount:'2'});
 assert.equal(r.status,'RECORDED_SOURCE_CONFLICT');
 assert.equal(r.missingPayableCount,'1');
 assert.equal(r.amountMismatchCount,'2');
 const orphan=project({...sample,receiptCount:'3',payableCount:'4',unlinkedPayableCount:'1'});
 assert.equal(orphan.status,'RECORDED_SOURCE_CONFLICT');
 assert.equal(orphan.unlinkedPayableCount,'1');
});
test('GL05BW invalid, duplicate count values and inconsistent cross-census never pass',()=>{
 for(const v of [
  {...sample,receiptCount:'-1'},
  {...sample,payableCount:'001'},
  {...sample,receiptCount:'10002'},
  {...sample,receiptCount:'3',payableCount:'1'},
  {...sample,receiptCount:'3',payableCount:'2',missingPayableCount:'4'},
  {...sample,receiptCount:'3',payableCount:'3',amountMismatchCount:'4'},
  {...sample,receiptCount:'3',payableCount:'3',unlinkedPayableCount:'4'}
 ])assert.throws(()=>project(v),/GL05BW_/);
});
test('GL05BW SQL calls one bounded aggregate with exact shop scope, joins and no write',async()=>{
 const queries:{sql:string;params:unknown[]}[]=[];
 const tx={query:async(sql:string,params:unknown[])=>{
  queries.push({sql,params});return {rows:[{...sample,receiptCount:'2',payableCount:'2'}]};
 }} as never;
 const r=await loadSupplierApSourceAggregateTx(tx,shop);
 assert.equal(r.status,'RECORDED_SOURCE_LINKS_MATCH');
 assert.equal(queries.length,1);
 assert.deepEqual(queries[0].params,[shop]);
 assert.equal((queries[0].sql.match(/LIMIT 10001/g)||[]).length,2);
 assert.equal((queries[0].sql.match(/WHERE [rp]\.shop_id=\$1::uuid/g)||[]).length,2);
 assert.match(queries[0].sql,/LEFT JOIN public\.purchase_payables/);
 assert.match(queries[0].sql,/LEFT JOIN public\.purchase_receipts/);
 assert.ok(!/\b(?:INSERT|UPDATE|DELETE|TRUNCATE|GRANT|ALTER|DROP)\b/i.test(queries[0].sql));
 await assert.rejects(loadSupplierApSourceAggregateTx(tx,'bad'),/GL05BW_INVALID_SHOP/);
});
test('GL05BW unexpected duplicate/empty query rows refuse any source claim',async()=>{
 const tx={query:async()=>({rows:[]})} as never;
 await assert.rejects(loadSupplierApSourceAggregateTx(tx,shop),/GL05BW_NONUNIQUE_SOURCE_AGGREGATE/);
});
