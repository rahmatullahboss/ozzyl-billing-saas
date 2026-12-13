import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {parsePrintedBatchMrp} from '../web/retail/purchase-receipt-draft.js';
import {purchaseReceiptInput} from '../src/retail/purchase-schema.js';
test('exact printed pack amount in minor units',()=>{
 assert.deepEqual(parsePrintedBatchMrp('12.05','10'),{amountMinor:'1205',baseUnits:'10'});
 assert.deepEqual(parsePrintedBatchMrp('0.01','1'),{amountMinor:'1',baseUnits:'1'});
 assert.equal(parsePrintedBatchMrp('',''),undefined);
});
test('no inferred basis or floating point conversion',()=>{
 for(const [a,b] of [['12',''],['','10'],['0','1'],['12.005','1'],['1e2','1'],['12','1.5'],['12','0'],['12','1000000001']])assert.throws(()=>parsePrintedBatchMrp(a,b));
});
test('GRN schema rejects malformed and partial MRP safely',()=>{
 const payload=(printedMrp:unknown)=>({lines:[{purchaseOrderLineId:randomUUID(),receivePacks:'1',pharmacyBatch:{batchNumber:'QA-LOT',manufacturer:'Synthetic',expiresOn:'2028-01-01',sourceReference:'QA evidence',printedMrp}}]});
 for(const price of ['abc','1.2','0','-1','10000000001','01'])assert.equal(purchaseReceiptInput.safeParse(payload({amountMinor:price,baseUnits:'1'})).success,false);
 for(const basis of ['abc','1.5','0','1000000001'])assert.equal(purchaseReceiptInput.safeParse(payload({amountMinor:'100',baseUnits:basis})).success,false);
 assert.equal(purchaseReceiptInput.safeParse(payload({amountMinor:'100'})).success,false);
 assert.equal(purchaseReceiptInput.safeParse(payload({amountMinor:'1205',baseUnits:'10'})).success,true);
});
