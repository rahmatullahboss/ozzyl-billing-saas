import test from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {projectSupplierSettlementRows,loadSupplierSettlementReviewTx}
 from '../src/retail/gl-supplier-settlement-review.js';

const shop='00000000-0000-4000-8000-000000000001';
const payable='00000000-0000-4000-8000-000000000002';
const item={
 payableId:payable,originalMinor:'1000',receiptMinor:'1000',
 receiptAt:new Date('2026-12-01T04:00:00Z'),
 payableAt:new Date('2026-12-01T04:00:01Z'),orderMatches:true,
 paidMinor:'200',paymentCount:'1',paymentBadCount:'0',
 returnedCreditMinor:'300',apOffsetMinor:'150',receivableMinor:'150',
 returnCount:'1',returnBadCount:'0'
};
test('GL05AV separates paid, AP offset and refund receivable; never declares journals',()=>{
 const v=projectSupplierSettlementRows([item]);
 assert.equal(v.status,'RECORDED_AP_ADJUSTMENTS_GL_UNCERTIFIED');
 assert.equal(v.originalMinor,'1000');
 assert.equal(v.paidMinor,'200');
 assert.equal(v.returnCreditMinor,'300');
 assert.equal(v.apOffsetMinor,'150');
 assert.equal(v.refundReceivableAllocationMinor,'150');
 assert.equal(v.recordedDueMinor,'650');
 assert.equal(v.cashOrBankDisbursementVerified,false);
 assert.equal(v.supplierApJournalCovered,false);
 assert.equal(v.inventoryAssetJournalCovered,false);
 assert.equal(v.refundReceiptsReconciled,false);
 assert.equal(v.canPostJournal,false);
});
test('GL05AV no AP and no settlement must never indicate GL coverage',()=>{
 const empty=projectSupplierSettlementRows([]);
 assert.equal(empty.status,'NO_RECORDED_SUPPLIER_AP');
 assert.equal(empty.recordedDueMinor,'0');
 assert.equal(empty.supplierApJournalCovered,false);
 const v=projectSupplierSettlementRows([{...item,paidMinor:'0',paymentCount:'0',
  returnedCreditMinor:'0',apOffsetMinor:'0',receivableMinor:'0',returnCount:'0'}]);
 assert.equal(v.status,'RECORDED_AP_NO_ADJUSTMENT_GL_UNCERTIFIED');
 assert.equal(v.recordedDueMinor,'1000');
});
test('GL05AV source mismatch and dishonest chronology fail closed',()=>{
 const wrong=[
  {...item,receiptMinor:'999'},
  {...item,orderMatches:false},
  {...item,paymentBadCount:'1'},
  {...item,returnBadCount:'1'},
  {...item,apOffsetMinor:'151'},
  {...item,paidMinor:'950'},
  {...item,returnedCreditMinor:'2000',apOffsetMinor:'150',receivableMinor:'1850'},
  {...item,payableAt:new Date('2026-11-30T00:00:00Z')},
  {...item,receiptAt:null},
 ];
 for(const row of wrong){
  const x=projectSupplierSettlementRows([row]);
  assert.equal(x.status,'RECORDED_AP_SOURCE_CONFLICT');
  assert.equal(x.recordedDueMinor,null);
  assert.equal(x.originalMinor,null);
  assert.equal(x.conflictPayableCount,'1');
 }
});
test('GL05AV exact bigint, duplicate ID and bounded raw events',()=>{
 assert.throws(()=>projectSupplierSettlementRows([{...item,paidMinor:'1.20'}]),/GL05AV_BAD_INTEGER/);
 assert.throws(()=>projectSupplierSettlementRows([{...item,paidMinor:'-2'}]),/GL05AV_BAD_INTEGER/);
 assert.throws(()=>projectSupplierSettlementRows([{...item,paidMinor:'9223372036854775808'}]),/GL05AV_AMOUNT_OVERFLOW/);
 assert.throws(()=>projectSupplierSettlementRows([item,item]),/GL05AV_DUPLICATE_PAYABLE/);
 assert.throws(()=>projectSupplierSettlementRows([{...item,paymentCount:'1001'}]),/GL05AV_BAD_EVENT_COUNT/);
 const x=projectSupplierSettlementRows([],true);
 assert.equal(x.status,'SOURCE_SCAN_OVERFLOW');
 assert.equal(x.recordedDueMinor,null);
 assert.equal(x.paymentCount,null);
});
test('GL05AV only reads same scope in repeatable-read read-only transaction',async()=>{
 const queries:{sql:string,args:unknown[]}[]=[];
 let n=0;
 const tx={query:async(sql:string,args:unknown[])=>{
  queries.push({sql,args});
  n++;
  if(n===1)return {rows:[{isolation:'repeatable read',readonly:'on',
   cutoff:new Date('2026-12-03T18:00:00Z'),completed:true}]};
  if(n<5)return {rows:[{n:'1'}]};
  return {rows:[item]};
 }} as unknown as PoolClient;
 const v=await loadSupplierSettlementReviewTx(tx,shop,'2026-12-03');
 assert.equal(v.recordedDueMinor,'650');
 assert.equal(queries.length,5);
 assert(queries.every(q=>/^\s*SELECT/.test(q.sql)));
 assert.deepEqual(queries[0].args,['2026-12-03']);
 for(const q of queries.slice(1))assert.deepEqual(q.args,[shop,new Date('2026-12-03T18:00:00Z')]);
});
test('GL05AV denies untrusted tx modes and returns explicit overflow',async()=>{
 const bad={query:async()=>({rows:[{isolation:'read committed',readonly:'off',
  cutoff:new Date('2026-12-03T18:00:00Z'),completed:true}]})} as unknown as PoolClient;
 await assert.rejects(loadSupplierSettlementReviewTx(bad,shop,'2026-12-03'),
  /GL05AV_READONLY/);
 const tx={query:async(sql:string)=>sql.includes('current_setting')?
  {rows:[{isolation:'repeatable read',readonly:'on',
   cutoff:new Date('2026-12-03T18:00:00Z'),completed:true}]}:
  {rows:[{n:'101'}]}} as unknown as PoolClient;
 const overflow=await loadSupplierSettlementReviewTx(tx,shop,'2026-12-03');
 assert.equal(overflow.status,'SOURCE_SCAN_OVERFLOW');
 assert.equal(overflow.originalMinor,null);
 await assert.rejects(loadSupplierSettlementReviewTx(tx,'wrong-shop','2026-12-03'),
  /GL05AV_INVALID_SCOPE/);
});
