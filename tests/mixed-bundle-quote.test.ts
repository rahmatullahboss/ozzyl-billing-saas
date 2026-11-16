import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planMixedBundle} from '../shared/mixed-bundle-quote.js';

const soap='11111111-1111-4111-8111-111111111111';
const shampoo='22222222-2222-4222-8222-222222222222';
const recipe=[
  {productId:shampoo,sellingUnitCode:'PCS',quantityPerBundle:'1',baseUnitsPerSellingUnit:'1'},
  {productId:soap,sellingUnitCode:'PCS',quantityPerBundle:'2',baseUnitsPerSellingUnit:'1'}
] as const;
test('two soaps and one shampoo at fixed gift-box price deduct all components once',()=>{
  const r=planMixedBundle({bundleQuantity:'3',unitPriceMinor:'25000',components:recipe});
  assert.equal(r.lineTotalMinor,'75000');
  assert.deepEqual(r.stockTotals,[
    {productId:soap,totalBaseUnits:'6'},
    {productId:shampoo,totalBaseUnits:'3'}
  ]);
  assert.equal(r.components[0].totalBaseUnits,'3');
  assert.equal(r.components[1].totalBaseUnits,'6');
});
test('same physical product can be composed of two distinct unit profiles but stock is aggregated',()=>{
  const r=planMixedBundle({bundleQuantity:'2',unitPriceMinor:'15000',components:[
    {productId:soap,sellingUnitCode:'BOX',quantityPerBundle:'0.5',baseUnitsPerSellingUnit:'12'},
    {productId:soap,sellingUnitCode:'PCS',quantityPerBundle:'3',baseUnitsPerSellingUnit:'1'}
  ]});
  assert.deepEqual(r.stockTotals,[{productId:soap,totalBaseUnits:'18'}]);
});
test('reject fractional base, invalid totals, repeated profile and empty recipe before transaction',()=>{
  assert.throws(()=>planMixedBundle({bundleQuantity:'1',unitPriceMinor:'100',components:[
    {productId:soap,sellingUnitCode:'BOX',quantityPerBundle:'0.001',baseUnitsPerSellingUnit:'12'}
  ]}),/FRACTIONAL_BASE/);
  assert.throws(()=>planMixedBundle({bundleQuantity:'1',unitPriceMinor:'100',components:[recipe[0],recipe[0]]}),/DUPLICATE/);
  assert.throws(()=>planMixedBundle({bundleQuantity:'1',unitPriceMinor:'100',components:[]}),/COUNT_INVALID/);
  assert.throws(()=>planMixedBundle({bundleQuantity:'0',unitPriceMinor:'100',components:recipe}),/QUANTITY_INVALID/);
  assert.throws(()=>planMixedBundle({bundleQuantity:'2',unitPriceMinor:'10000000000',components:recipe}),/PRICE_LIMIT/);
  assert.throws(()=>planMixedBundle({bundleQuantity:'1',unitPriceMinor:'100',components:[
    {productId:soap,sellingUnitCode:'PCS',quantityPerBundle:'10000000',baseUnitsPerSellingUnit:'1'}
  ]}),/QUANTITY_INVALID/);
});
