import test from 'node:test';
import assert from 'node:assert/strict';
import {planBatchPriceQuote} from '../src/pharmacy/batch-price-quote.js';
import {buildBatchPriceDraftSplit,type BatchSplitRow} from '../web/pharmacy-batch-draft-split.js';
const today='2026-12-12', productId='product',locationId='location';
type Lot={batchId:string;expiresOn:string;freeBase:string;printedMrpMinor:string|null;printedMrpBaseUnits:string|null};
const lots:Lot[]=[
 {batchId:'old',expiresOn:'2027-01-01',freeBase:'5',printedMrpMinor:'1000',printedMrpBaseUnits:'10'},
 {batchId:'new',expiresOn:'2027-02-01',freeBase:'10',printedMrpMinor:'1200',printedMrpBaseUnits:'10'}
];
const row:BatchSplitRow={id:'original',productId,description:'Synthetic OTC',quantity:'7',price:'1.20'};
function quote(configuredPriceMinor='120',sourceLots:Lot[]=lots){
 const p=planBatchPriceQuote({lots:sourceLots,today,quantity:'7',factor:'1',configuredPriceMinor});
 return {productId,locationId,sellingUnitId:null,factor:'1',configuredPriceMinor,...p};
}
function apply(r=row,q=quote(),cartLineCount=1){
 let next=0;return buildBatchPriceDraftSplit({row:r,quote:q,locationId,cartLineCount,newId:()=>String(++next)});
}
test('mixed printed MRP becomes separate original invoice lines with exact poisha and quantity',()=>{
 const split=apply();assert.deepEqual(split.map(x=>({id:x.id,quantity:x.quantity,price:x.price})),
  [{id:'original',quantity:'5',price:'1.00'},{id:'1',quantity:'2',price:'1.20'}]);
 assert.equal(split.reduce((s,x)=>s+BigInt(x.quantity)*BigInt(Math.round(Number(x.price)*100)),0n),740n);
});
test('below-MRP manually entered price never increases and neighbors combine',()=>{
 const split=apply({...row,price:'0.90'},quote('90'));assert.equal(split.length,1);
 assert.equal(split[0].price,'0.90');assert.equal(split[0].quantity,'7');
});
test('stale cart amount and quantity, location, unit, price and row limit fail closed',()=>{
 assert.throws(()=>apply({...row,quantity:'8'}),/REQUote_REQUIRED/i);
 assert.throws(()=>apply({...row,price:'1.19'}),/REQUote_REQUIRED/i);
 assert.throws(()=>apply({...row,sellingUnitId:'strip'}),/REQUote_REQUIRED/i);
 assert.throws(()=>apply({...row,serialNumbers:['sn-1']}),/REQUote_REQUIRED/i);
 assert.throws(()=>apply({...row,priceTier:'WHOLESALE' as const}),/REQUote_REQUIRED/i);
 assert.throws(()=>apply(row,{...quote(),locationId:'another'}),/REQUote_REQUIRED/i);
 assert.throws(()=>apply(row,quote(),50),/REQUote_REQUIRED/i);
});
test('unknown, zero or unverified MRP blocks draft auto split',()=>{
 const unknown=quote('120',[{...lots[0],freeBase:'7',printedMrpMinor:null,printedMrpBaseUnits:null}]);
 assert.throws(()=>apply(row,unknown),/REQUote_REQUIRED/i);
 const forged={...quote(),totalMinor:'999'};
 assert.throws(()=>apply(row,forged),/REQUote_REQUIRED/i);
});
test('forged batch order or suggested price higher than input is rejected',()=>{
 const q=quote();
 assert.throws(()=>apply(row,{...q,lines:[{...q.lines[0],unitPriceMinor:'999'},q.lines[1]]}),/REQUote_REQUIRED/i);
 assert.throws(()=>apply(row,{...q,allocations:[...q.allocations].reverse()}),/REQUote_REQUIRED/i);
 assert.throws(()=>apply(row,{...q,lines:[]}),/REQUote_REQUIRED/i);
});
