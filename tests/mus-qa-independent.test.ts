import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defineSellingUnits,quoteSellingUnit} from '../shared/selling-units.js';
import {planPackReclassification,validatePackAllocation} from '../shared/physical-pack-allocations.js';
import {planMixedBundle} from '../shared/mixed-bundle-quote.js';

const soap='11111111-1111-4111-8111-111111111111';
const rice='22222222-2222-4222-8222-222222222222';
const units=defineSellingUnits({defaultUnitCode:'PCS',defaultRetailPriceMinor:'1500',extraUnits:[
 {code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'15000',wholesalePriceMinor:'13000',wholesaleMinQuantity:'5',parentCode:'PCS',barcode:'BOX-QA'},
 {code:'CARTON',label:'Carton',baseUnitsPerUnit:'120',retailPriceMinor:'140000',parentCode:'BOX',barcode:'CART-QA'}
]});
test('QA independent: 2 cartons received; 1 box, 3 pieces, 1 carton consume 135 not double counted',()=>{
 const opening=240n;
 const deduct=BigInt(quoteSellingUnit({unit:units[1],quantity:'1'}).baseStockUnits)
  +BigInt(quoteSellingUnit({unit:units[0],quantity:'3'}).baseStockUnits)
  +BigInt(quoteSellingUnit({unit:units[2],quantity:'1'}).baseStockUnits);
 assert.equal(deduct,135n);
 assert.equal(opening-deduct,105n);
 assert.equal(BigInt(quoteSellingUnit({unit:units[1],quantity:'1'}).lineTotalMinor),15000n);
 assert.equal(BigInt(quoteSellingUnit({unit:units[0],quantity:'12'}).lineTotalMinor),18000n);
});
test('QA independent: sweep exact integer quantities and prices without JS Number stock mutation',()=>{
 for(let factor=1;factor<=120;factor++){
  const profile={...units[0],baseUnitsPerUnit:String(factor),retailPriceMinor:'999999'};
  for(const n of [1,3,7,9,19]){
   const q=quoteSellingUnit({unit:profile,quantity:String(n)});
   assert.equal(BigInt(q.baseStockUnits),BigInt(factor*n));
   assert.equal(BigInt(q.lineTotalMinor),999999n*BigInt(n));
  }
 }
});
test('QA independent: wholesale threshold and no permissive fallback',()=>{
 for(const qty of ['1','4','4.5']){
  assert.throws(()=>quoteSellingUnit({unit:units[1],quantity:qty,mode:'WHOLESALE',wholesaleAuthorized:true}),/WHOLESALE_MIN_QUANTITY/);
 }
 assert.throws(()=>quoteSellingUnit({unit:units[1],quantity:'6',mode:'WHOLESALE',wholesaleAuthorized:false}),/UNAUTHORIZED/);
 const five=quoteSellingUnit({unit:units[1],quantity:'5',mode:'WHOLESALE',wholesaleAuthorized:true});
 assert.equal(five.lineTotalMinor,'65000');
});
test('QA independent: malformed quantities and pricing fail closed',()=>{
 for(const q of ['0','-1','NaN','Infinity','1e2','1.0001','1,000','.5','00.5','1 ',' 1','1.2.3']){
  assert.throws(()=>quoteSellingUnit({unit:units[0],quantity:q}),q);
 }
 for(const amount of ['1.1','-1','1e3','+1','001','10000000001']){
  assert.throws(()=>defineSellingUnits({defaultUnitCode:'PCS',defaultRetailPriceMinor:amount,extraUnits:[]}),amount);
 }
});
test('QA independent: sealed 120 units reverse classification, no stock creation',()=>{
 let state={physicalBaseUnits:'120',reservedBaseUnits:'0',sealedPackCount:'10',looseBaseUnits:'0',baseUnitsPerSealedPack:'12'};
 for(let i=0;i<10;i++){
  const o=planPackReclassification({state,kind:'OPEN',packCount:'1'});
  assert.equal(o.stockBaseDelta,'0');
  state=o.after;
  validatePackAllocation(state);
 }
 assert.equal(state.looseBaseUnits,'120');
 assert.equal(state.sealedPackCount,'0');
 for(let i=0;i<10;i++)state=planPackReclassification({state,kind:'REPACK',packCount:'1'}).after;
 assert.equal(state.sealedPackCount,'10');
 assert.equal(state.looseBaseUnits,'0');
});
test('QA independent: reservation blocks both pack directions',()=>{
 for(const kind of ['OPEN','REPACK'] as const){
  assert.throws(()=>planPackReclassification({state:{physicalBaseUnits:'120',reservedBaseUnits:'1',sealedPackCount:'5',looseBaseUnits:'60',baseUnitsPerSealedPack:'12'},kind,packCount:'1'}),/PACK_RESERVATION_ALLOCATION_REQUIRED/);
 }
});
test('QA independent: aggregated bundle stock exactly conserves duplicate product across UOMs',()=>{
 const plan=planMixedBundle({bundleQuantity:'3',unitPriceMinor:'14999',components:[
  {productId:soap,sellingUnitCode:'BOX',quantityPerBundle:'0.5',baseUnitsPerSellingUnit:'12'},
  {productId:soap,sellingUnitCode:'PCS',quantityPerBundle:'2',baseUnitsPerSellingUnit:'1'},
  {productId:rice,sellingUnitCode:'G',quantityPerBundle:'125',baseUnitsPerSellingUnit:'1'}
 ]});
 assert.equal(plan.lineTotalMinor,'44997');
 assert.deepEqual(plan.stockTotals,[{productId:soap,totalBaseUnits:'24'},{productId:rice,totalBaseUnits:'375'}]);
 assert.equal(new Set(plan.stockTotals.map(x=>x.productId)).size,2);
});
test('QA independent: fractional component base and price overflow fail before any posting',()=>{
 assert.throws(()=>planMixedBundle({bundleQuantity:'1',unitPriceMinor:'100',components:[
  {productId:soap,sellingUnitCode:'BOX',quantityPerBundle:'0.001',baseUnitsPerSellingUnit:'12'}]}),/FRACTIONAL_BASE/);
 assert.throws(()=>planMixedBundle({bundleQuantity:'1000000',unitPriceMinor:'10001',components:[
  {productId:soap,sellingUnitCode:'PCS',quantityPerBundle:'1',baseUnitsPerSellingUnit:'1'}]}),/PRICE_LIMIT/);
});
