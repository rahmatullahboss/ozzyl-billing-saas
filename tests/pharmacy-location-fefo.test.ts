import test from 'node:test';
import assert from 'node:assert/strict';
import {planLocationFefo,type LocationBatch} from '../src/pharmacy/location-fefo.js';
const scope={shopId:'s',locationId:'a',productId:'p'};
const batch=(id:string,overrides:Partial<LocationBatch>={}):LocationBatch=>({...scope,batchId:id,
 manufacturerId:'manufacturer-'+id,batchNumber:'same-lot-label',purchaseReceiptLineId:'grn-'+id,
 expiresOn:'2027-02-01',saleablePieces:10,reservedPieces:0,quarantinedPieces:0,recalled:false,...overrides});
const today='2026-11-22';
test('FEFO at one location preserves distinct original GRN and manufacturer identities',()=>{
 const lots=[batch('b'),batch('a',{expiresOn:'2026-12-01',reservedPieces:3,quarantinedPieces:2})];
 const result=planLocationFefo({...scope,physicalPieces:22,reservedPieces:3},lots,12,today);
 assert.deepEqual(result.map(x=>[x.batchId,x.pieces,x.purchaseReceiptLineId,x.manufacturerId]),
 [['a',7,'grn-a','manufacturer-a'],['b',5,'grn-b','manufacturer-b']]);
});
test('expired today, recalled and quarantined pieces cannot satisfy FEFO',()=>{
 const lots=[batch('expired',{expiresOn:today}),batch('recalled',{recalled:true}),
 batch('hold',{saleablePieces:0,quarantinedPieces:10}),batch('good',{saleablePieces:2,reservedPieces:1})];
 assert.throws(()=>planLocationFefo({...scope,physicalPieces:32,reservedPieces:1},lots,2,today),
 /ELIGIBLE_BATCH_STOCK_SHORTFALL/);
 assert.equal(planLocationFefo({...scope,physicalPieces:32,reservedPieces:1},lots,1,today)[0].batchId,'good');
});
test('tenant, product and location scope cannot be mixed',()=>{
 for(const override of [{shopId:'foreign'},{locationId:'b'},{productId:'q'}]){
  assert.throws(()=>planLocationFefo({...scope,physicalPieces:10,reservedPieces:0},[batch('a',override)],1,today),
 /BATCH_LOCATION_SCOPE_MISMATCH/);
 }
});
test('missing provenance, duplicate identity and balance drift fail closed',()=>{
 const balance={...scope,physicalPieces:10,reservedPieces:0};
 assert.throws(()=>planLocationFefo(balance,[batch('a',{manufacturerId:''})],1,today),/INVALID_LOCATION_BATCH/);
 assert.throws(()=>planLocationFefo(balance,[batch('a'),batch('a')],1,today),/DUPLICATE_BATCH_ID/);
 assert.throws(()=>planLocationFefo(balance,[batch('a',{saleablePieces:9})],1,today),/LOCATION_BATCH_BALANCE_DRIFT/);
 assert.throws(()=>planLocationFefo(balance,[batch('a',{reservedPieces:1})],1,today),/LOCATION_BATCH_BALANCE_DRIFT/);
});
