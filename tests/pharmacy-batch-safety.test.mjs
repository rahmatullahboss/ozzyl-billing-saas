import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 batchExpiryAlerts,planMultiProductPharmacyFefo,
 planBatchQuarantine,planBatchDamage,planBatchReceiving
} from '../src/pharmacy/batch-safety.ts';
import {PharmacyAllocationError} from '../src/pharmacy/fefo-allocation.ts';
const date='2026-11-13';
const batch=(id,productId,expiresOn,saleablePieces,extra={})=>
 ({batchId:id,productId,expiresOn,saleablePieces,recalled:false,quarantined:false,...extra});
const product=(productId,batches,more={})=>({
 productId,batches,active:true,trackStock:true,unitCode:'PCS',
 onHandPieces:12,reservedPieces:0,...more
});
const failure=(fn,code)=>assert.throws(fn,e=>e instanceof PharmacyAllocationError&&e.code===code);
test('two-product FEFO planning is deterministic and never posts inventory',()=>{
 const rows=[
  product('z',[batch('z1','z','2026-11-16',3),batch('z2','z','2027-02-01',4)]),
  product('a',[batch('a2','a','2026-11-20',3),batch('a1','a','2026-11-14',1)]),
 ];
 const plan=planMultiProductPharmacyFefo([
  {productId:'z',pieces:2},{productId:'a',pieces:1},
  {productId:'a',pieces:2}
 ],rows,date);
 assert.deepEqual(plan.map(p=>p.productId),['a','z']);
 assert.deepEqual(plan[0].allocations.map(x=>[x.batchId,x.pieces]),[['a1',1],['a2',2]]);
 assert.equal(rows[1].batches[1].saleablePieces,1);
});
test('canonical reservations and batch shortfall both block entire cart',()=>{
 failure(()=>planMultiProductPharmacyFefo(
  [{productId:'a',pieces:4}],[product('a',[batch('a1','a','2026-11-14',10)],
   {onHandPieces:6,reservedPieces:3})],date),'CANONICAL_AVAILABLE_STOCK_SHORTFALL');
 failure(()=>planMultiProductPharmacyFefo(
  [{productId:'a',pieces:2}],[product('a',[batch('a1','a','2026-11-14',1)])],date),
  'ELIGIBLE_BATCH_STOCK_SHORTFALL');
});
test('cross-product batch contamination, duplicate rows and unknown SKU fail closed',()=>{
 failure(()=>planMultiProductPharmacyFefo(
  [{productId:'a',pieces:1}],[product('a',[batch('wrong','b','2026-11-30',1)])],date),
  'BATCH_PRODUCT_MISMATCH');
 failure(()=>planMultiProductPharmacyFefo(
  [{productId:'a',pieces:1}],[product('a',[]),product('a',[])],date),
  'DUPLICATE_LOCKED_PRODUCT');
 failure(()=>planMultiProductPharmacyFefo(
  [{productId:'unknown',pieces:1}],[],date),'INVALID_PHARMACY_PRODUCT');
 failure(()=>planMultiProductPharmacyFefo(
  [{productId:'a',pieces:1}],[product('a',[],{unitCode:'KG'})],date),
  'INVALID_PHARMACY_PRODUCT');
});
test('zero, fractional, repeated huge quantities and impossible reservation fail',()=>{
 failure(()=>planMultiProductPharmacyFefo([{productId:'a',pieces:0}],[],date),'INVALID_PHARMACY_LINE');
 failure(()=>planMultiProductPharmacyFefo([{productId:'a',pieces:1.5}],[],date),'INVALID_PHARMACY_LINE');
 failure(()=>planMultiProductPharmacyFefo([
  {productId:'a',pieces:1e9},{productId:'a',pieces:1}
 ],[],date),'PHARMACY_CART_OVERFLOW');
 failure(()=>planMultiProductPharmacyFefo([
  {productId:'a',pieces:1}
 ],[product('a',[batch('a1','a','2026-11-30',1)],{onHandPieces:1,reservedPieces:2})],date),
 'INVALID_CANONICAL_STOCK');
});
test('expiry warning respects exact day and recall/quarantine priorities',()=>{
 const alerts=batchExpiryAlerts([
  batch('future','a','2026-12-14',1),
  batch('soon','a','2026-12-13',1),
  batch('today','a','2026-11-13',1),
  batch('recalled','a','2026-11-14',1,{recalled:true}),
  batch('quarantined','a','2026-11-15',1,{quarantined:true})
 ],date,30);
 const status=Object.fromEntries(alerts.map(x=>[x.batchId,x.status]));
 assert.deepEqual(status,{
  today:'EXPIRED',recalled:'RECALLED',quarantined:'QUARANTINED',
  soon:'EXPIRING_SOON',future:'OK'
 });
 failure(()=>batchExpiryAlerts([batch('x','a','2026-02-30',1)],date),
  'INVALID_CALENDAR_DAY');
});
test('expiry unverified recall/quarantine status is NEVER treated as safe',()=>{
 const alerts=batchExpiryAlerts([
  {batchId:'unknown',expiresOn:'2027-01-01'},
  {batchId:'null',expiresOn:'2027-01-01',recalled:false,quarantined:null}
 ],date);
 assert.deepEqual(Object.fromEntries(alerts.map(x=>[x.batchId,x.status])),{null:'UNVERIFIED_HOLD',unknown:'UNVERIFIED_HOLD'});
});
test('quarantine transfers saleable stock but never increases physical stock',()=>{
 assert.deepEqual(planBatchQuarantine({batchId:'a',saleablePieces:6,quarantinedPieces:2},3),{
  batchId:'a',saleableBefore:6,quarantinedBefore:2,
  saleableAfter:3,quarantinedAfter:5,deltaPhysical:0,
  deltaSaleable:-3,deltaQuarantined:3
 });
 failure(()=>planBatchQuarantine({batchId:'a',saleablePieces:2,quarantinedPieces:0},3),
  'BATCH_QUARANTINE_SHORTFALL');
});
test('damage is physical write-off from exactly one inspected bucket',()=>{
 const state={batchId:'a',saleablePieces:4,quarantinedPieces:3};
 assert.deepEqual(planBatchDamage(state,2,'QUARANTINED'),{
  batchId:'a',saleableBefore:4,quarantinedBefore:3,
  saleableAfter:4,quarantinedAfter:1,deltaPhysical:-2,
  deltaSaleable:0,deltaQuarantined:-2
 });
 assert.equal(planBatchDamage(state,1,'SALEABLE').saleableAfter,3);
 failure(()=>planBatchDamage(state,4,'QUARANTINED'),'BATCH_DAMAGE_SHORTFALL');
 failure(()=>planBatchDamage(state,0,'SALEABLE'),'INVALID_DAMAGE_QUANTITY');
});
test('receiving validates immutable source reference, exact cost and future date',()=>{
 const evidence={batchNumber:'LOT A',expiresOn:'2026-11-14',quantityPieces:13,
  costMinor:null,sourceReceiptId:'receipt_case_20261113_A'};
 assert.deepEqual(planBatchReceiving(evidence,date),{...evidence,stockIncreasePieces:13});
 failure(()=>planBatchReceiving({...evidence,expiresOn:'2026-11-13'},date),
  'EXPIRED_RECEIVING_NOT_SALEABLE');
 failure(()=>planBatchReceiving({...evidence,costMinor:1.5},date),'INVALID_RECEIPT_COST');
 failure(()=>planBatchReceiving({...evidence,sourceReceiptId:'bad'},date),
  'INVALID_RECEIPT_IDEMPOTENCY_KEY');
 failure(()=>planBatchReceiving({...evidence,quantityPieces:0},date),
  'INVALID_RECEIPT_QUANTITY');
});
