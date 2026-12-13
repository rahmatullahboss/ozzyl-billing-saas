import test from 'node:test';
import assert from 'node:assert/strict';
import {planBatchPriceQuote as quote} from '../src/pharmacy/batch-price-quote.js';
const lot=(batchId:string,expiresOn:string,freeBase:string,printedMrpMinor:string|null,printedMrpBaseUnits:string|null='1')=>({batchId,expiresOn,freeBase,printedMrpMinor,printedMrpBaseUnits});
const base={today:'2026-12-11',quantity:'5',factor:'1',configuredPriceMinor:'1200'};
test('mixed MRP FEFO price split does not increase configured price',()=>{
 const a=lot('a','2027-01-01','2','1000'),b=lot('b','2027-02-01','4','1300');
 const p=quote({...base,lots:[b,a]});
 assert.deepEqual(p.lines,[{quantity:'2',unitPriceMinor:'1000',batchIds:['a']},{quantity:'3',unitPriceMinor:'1200',batchIds:['b']}]);
 assert.equal(p.totalMinor,'5600');assert.equal(p.mixedPrice,true);assert.equal(p.saleAllowed,false);
 assert.equal(p.quoteDigest,quote({...base,lots:[a,b]}).quoteDigest);
});
test('whole selling units never blend batches; exact rational ceiling rounds down',()=>{
 const p=quote({...base,quantity:'2',factor:'4',configuredPriceMinor:'500',lots:[lot('a','2027-01-01','3','100','3'),lot('b','2027-02-01','8','100','3')]});
 assert.equal(p.allocations.length,1);assert.equal(p.allocations[0].batchId,'b');assert.equal(p.lines[0].unitPriceMinor,'133');assert.equal(p.totalMinor,'266');
});
test('unknown MRP never invented, explicit manual review',()=>{
 const p=quote({...base,lots:[lot('a','2027-01-01','5',null,null)]});
 assert.equal(p.unknownMrpQuantity,'5');assert.equal(p.requiresManualReview,true);assert.equal(p.allocations[0].ceilingMinor,null);
});
test('expired and reserved-adjusted shortage, invalid identity and prices fail closed',()=>{
 assert.throws(()=>quote({...base,lots:[lot('a','2026-12-11','5','1000')]}),/STOCK_SHORTFALL/);
 assert.throws(()=>quote({...base,lots:[lot('a','2027-01-01','4','1000')]}),/STOCK_SHORTFALL/);
 const a=lot('a','2027-01-01','5','1000');
 assert.throws(()=>quote({...base,lots:[a,a]}),/DUPLICATE_LOT/);
 assert.throws(()=>quote({...base,lots:[{...a,printedMrpBaseUnits:null}]}),/INVALID_MRP/);
 assert.throws(()=>quote({...base,lots:[{...a,printedMrpMinor:'1.5'}]}),/INTEGER/);
});
test('zero floor requires review and same-price neighboring lots combine',()=>{
 const p=quote({...base,lots:[lot('a','2027-01-01','2','1','10'),lot('b','2027-02-01','3','1','10')]});
 assert.equal(p.lines.length,1);assert.equal(p.lines[0].unitPriceMinor,'0');assert.equal(p.requiresManualReview,true);
});
