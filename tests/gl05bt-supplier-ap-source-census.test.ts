import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSupplierApSourceCensus,loadSupplierApSourceCensusTx}
 from '../src/retail/gl-supplier-ap-source-census.js';

const a='11111111-1111-4111-8111-111111111111';
const b='22222222-2222-4222-8222-222222222222';
const c='33333333-3333-4333-8333-333333333333';
const d='44444444-4444-4444-8444-444444444444';
test('GL05BT empty shop is explicitly NO SOURCE, not settled',()=>{
 const r=projectSupplierApSourceCensus([],[]);
 assert.equal(r.status,'NO_RECORDED_AP_SOURCE');
 assert.equal(r.scanComplete,true);
 assert.equal(r.canPostJournal,false);
 assert.equal(r.bankSettlementVerified,false);
 assert.equal(r.journalAuditVerified,false);
});
test('GL05BT linked exact amount matches only recorded source, NEVER GL approval',()=>{
 const r=projectSupplierApSourceCensus([
  {receiptId:a,receiptMinor:'500',payableId:b,payableMinor:'500'}
 ],[{payableId:b}]);
 assert.equal(r.status,'RECORDED_SOURCE_LINKS_MATCH');
 assert.equal(r.receiptCount,'1');
 assert.equal(r.payableCount,'1');
 assert.equal(r.canPostJournal,false);
 assert.equal(r.mappingApprovalVerified,false);
});
test('GL05BT missing payable, mismatch and unmatched payable show conflict',()=>{
 const r=projectSupplierApSourceCensus([
  {receiptId:a,receiptMinor:'500',payableId:b,payableMinor:'300'},
  {receiptId:c,receiptMinor:'450',payableId:null,payableMinor:null}
 ],[{payableId:b},{payableId:d}]);
 assert.equal(r.status,'RECORDED_SOURCE_CONFLICT');
 assert.equal(r.missingPayableCount,'1');
 assert.equal(r.amountMismatchCount,'1');
 assert.equal(r.unlinkedPayableCount,'1');
 assert.equal(r.canPostJournal,false);
});
test('GL05BT 101+ never returns a partial exact count or false PASS',()=>{
 const records=Array.from({length:101},(_,i)=>({
  receiptId:'11111111-1111-4111-8111-'+String(i).padStart(12,'0'),
  receiptMinor:'1',payableId:null,payableMinor:null
 }));
 const r=projectSupplierApSourceCensus(records,[]);
 assert.equal(r.status,'SOURCE_SCAN_OVERFLOW');
 assert.equal(r.scanComplete,false);
 assert.equal(r.receiptCount,null);
 assert.equal(r.canPostJournal,false);
});
test('GL05BT malformed IDs, amounts, duplicate sources and impossible census fail closed',()=>{
 const valid={receiptId:a,receiptMinor:'1',payableId:b,payableMinor:'1'};
 for(const row of [
  {...valid,receiptId:'invalid'},
  {...valid,receiptMinor:'01'},
  {...valid,payableMinor:'-1'},
  {...valid,payableMinor:null}
 ]){
  assert.throws(()=>projectSupplierApSourceCensus([row],[{payableId:b}]),/GL05BT_/);
 }
 assert.throws(()=>projectSupplierApSourceCensus([valid,valid],[{payableId:b}]),/GL05BT_/);
 assert.throws(()=>projectSupplierApSourceCensus([valid],[{payableId:c}]),/GL05BT_/);
 assert.throws(()=>projectSupplierApSourceCensus([valid],[{payableId:b},{payableId:b}]),/GL05BT_/);
});
test('GL05BT SQL remains bound to selected shop and runs only SELECT',async()=>{
 const statements:string[]=[],params:unknown[]=[];
 const tx={query:async(sql:string,args:unknown[])=>{
  statements.push(sql);params.push(args[0]);
  if(sql.includes('LEFT JOIN'))return {rows:[{
   receiptId:a,receiptMinor:'200',payableId:b,payableMinor:'200'
  }]};
  return {rows:[{payableId:b}]};
 }} as never;
 const r=await loadSupplierApSourceCensusTx(tx,a);
 assert.equal(r.status,'RECORDED_SOURCE_LINKS_MATCH');
 assert.equal(statements.length,2);
 assert.ok(statements.every(s=>/SELECT/i.test(s)&&!/(?:INSERT|UPDATE|DELETE|TRUNCATE|GRANT|ALTER)/i.test(s)));
 assert.deepEqual(params,[a,a]);
});
