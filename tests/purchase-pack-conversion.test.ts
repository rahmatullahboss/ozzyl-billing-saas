import {test} from 'node:test';
import assert from 'node:assert/strict';
import {convertPurchasePack} from '../shared/purchase-pack-conversion.js';

test('10 cartons x 12 pieces are exactly 120 pieces of stock',()=>{
  const r=convertPurchasePack({packQuantity:'10',contentQuantity:'12',unitCode:'PCS'});
  assert.deepEqual(r,{baseUnitsPerPack:12,receivedBaseUnits:120,receivedSaleUnitQuantity:'120'});
  assert.equal(r.receivedBaseUnits-3*12-5,79);
});
test('sacks of 25 kg and fractional carton quantity use exact grams',()=>{
  assert.deepEqual(convertPurchasePack({packQuantity:'2',contentQuantity:'25',unitCode:'KG'}),{
    baseUnitsPerPack:25000,receivedBaseUnits:50000,receivedSaleUnitQuantity:'50'
  });
  assert.deepEqual(convertPurchasePack({packQuantity:'0.5',contentQuantity:'12',unitCode:'PCS'}),{
    baseUnitsPerPack:12,receivedBaseUnits:6,receivedSaleUnitQuantity:'6'
  });
});
test('litres and metres remain in their own dimensions',()=>{
  assert.equal(convertPurchasePack({packQuantity:'3',contentQuantity:'1.5',unitCode:'L'}).receivedBaseUnits,4500);
  assert.equal(convertPurchasePack({packQuantity:'3',contentQuantity:'2',unitCode:'M'}).receivedBaseUnits,6000);
});
test('reject unrepresentable fractions, zero, negative, malformed and overflow before DB transaction',()=>{
  const scenarios=[
    {packQuantity:'0.5',contentQuantity:'1',unitCode:'PCS'},
    {packQuantity:'0.001',contentQuantity:'1',unitCode:'G'},
    {packQuantity:'1',contentQuantity:'0',unitCode:'PCS'},
    {packQuantity:'0',contentQuantity:'12',unitCode:'PCS'},
    {packQuantity:'-2',contentQuantity:'12',unitCode:'PCS'},
    {packQuantity:'1.1234',contentQuantity:'12',unitCode:'PCS'},
    {packQuantity:'1000000',contentQuantity:'25000',unitCode:'PCS'}
  ] as const;
  for(const input of scenarios)assert.throws(()=>convertPurchasePack(input));
});
