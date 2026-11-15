import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  snapshotAuthorizedBundle,planBundleHandover,planBundleReceivedReturn
} from '../shared/mixed-bundle-fulfilment.js';
const soap='11111111-1111-4111-8111-111111111111';
const shampoo='22222222-2222-4222-8222-222222222222';
const recipeId='33333333-3333-4333-8333-333333333333';
const components=[
  {productId:soap,sellingUnitId:'44444444-4444-4444-8444-444444444444',
    sellingUnitVersion:'1',sellingUnitCode:'PCS',quantityPerBundle:'2',
    baseUnitsPerSellingUnit:'1',allocatedPriceMinorPerBundle:'15000'},
  {productId:shampoo,sellingUnitId:'55555555-5555-4555-8555-555555555555',
    sellingUnitVersion:'2',sellingUnitCode:'PCS',quantityPerBundle:'1',
    baseUnitsPerSellingUnit:'1',allocatedPriceMinorPerBundle:'10000'}
] as const;
const snapshot=()=>snapshotAuthorizedBundle({
  recipeId,recipeVersion:'7',bundleQuantity:'3',unitPriceMinor:'25000',components
});
test('original version, component prices, quantities and sorted physical stock are immutable',()=>{
  const s=snapshot();
  assert.equal(s.totalMinor,'75000');
  assert.equal(s.recipeVersion,'7');
  assert.deepEqual(s.stockTotals,[
    {productId:soap,totalBaseUnits:'6'},
    {productId:shampoo,totalBaseUnits:'3'}
  ]);
  assert.deepEqual(s.components.map(c=>c.allocatedMinorTotal),['45000','30000']);
  assert.equal(Object.isFrozen(s.components[0]),true);
  assert.equal(Object.isFrozen(s),true);
});
test('partial bundle handovers debit only remaining component quantities',()=>{
  const s=snapshot();
  const first=planBundleHandover({snapshot:s,alreadyDeliveredBundles:'0',deliverBundles:'1'});
  assert.deepEqual(first.componentDebits,[
    {productId:soap,baseUnits:'2'},{productId:shampoo,baseUnits:'1'}
  ]);
  const second=planBundleHandover({snapshot:s,alreadyDeliveredBundles:'1',deliverBundles:'2'});
  assert.deepEqual(second.componentDebits,[
    {productId:soap,baseUnits:'4'},{productId:shampoo,baseUnits:'2'}
  ]);
  assert.throws(()=>planBundleHandover({snapshot:s,alreadyDeliveredBundles:'2',deliverBundles:'2'}),/OVERDELIVERY/);
});
test('two mixed unit profiles of same product yield exactly one stock lock/debit',()=>{
  const s=snapshotAuthorizedBundle({
    recipeId,recipeVersion:'1',bundleQuantity:'2',unitPriceMinor:'18000',components:[
      {...components[0],sellingUnitCode:'BOX',quantityPerBundle:'1',baseUnitsPerSellingUnit:'12',allocatedPriceMinorPerBundle:'15000'},
      {...components[0],sellingUnitCode:'PCS',quantityPerBundle:'3',baseUnitsPerSellingUnit:'1',allocatedPriceMinorPerBundle:'3000'}
    ]
  });
  assert.deepEqual(planBundleHandover({snapshot:s,alreadyDeliveredBundles:'0',deliverBundles:'1'}).componentDebits,[
    {productId:soap,baseUnits:'15'}
  ]);
});
test('received returns credit immutable allocation once; reject replay and missing handover',()=>{
  const s=snapshot();
  const first=planBundleReceivedReturn({
    snapshot:s,componentIndex:0,deliveredBaseUnits:'4',
    previouslyReturnedBaseUnits:'0',alreadyCreditedMinor:'0',newReceivedBaseUnits:'1'
  });
  assert.equal(first.restoreBaseUnits,'1');
  assert.equal(first.newCreditMinor,'7500');
  const next=planBundleReceivedReturn({
    snapshot:s,componentIndex:0,deliveredBaseUnits:'4',
    previouslyReturnedBaseUnits:'1',alreadyCreditedMinor:'7500',newReceivedBaseUnits:'1'
  });
  assert.equal(next.newCreditMinor,'7500');
  assert.throws(()=>planBundleReceivedReturn({
    snapshot:s,componentIndex:0,deliveredBaseUnits:'4',
    previouslyReturnedBaseUnits:'1',alreadyCreditedMinor:'0',newReceivedBaseUnits:'1'
  }),/CREDIT_DRIFT/);
  assert.throws(()=>planBundleReceivedReturn({
    snapshot:s,componentIndex:0,deliveredBaseUnits:'1',
    previouslyReturnedBaseUnits:'1',alreadyCreditedMinor:'7500',newReceivedBaseUnits:'1'
  }),/EXCEEDS_HANDOVER/);
});
test('reject mismatched component allocations or fractional single-bundle physical units',()=>{
  assert.throws(()=>snapshotAuthorizedBundle({
    recipeId,recipeVersion:'1',bundleQuantity:'1',unitPriceMinor:'25000',
    components:[{...components[0],allocatedPriceMinorPerBundle:'100'}]
  }),/ALLOCATION_PRICE_MISMATCH/);
  assert.throws(()=>snapshotAuthorizedBundle({
    recipeId,recipeVersion:'1',bundleQuantity:'2',unitPriceMinor:'25000',
    components:[{...components[0],quantityPerBundle:'0.5',baseUnitsPerSellingUnit:'3',allocatedPriceMinorPerBundle:'25000'}]
  }),/FRACTIONAL_BASE/);
});
