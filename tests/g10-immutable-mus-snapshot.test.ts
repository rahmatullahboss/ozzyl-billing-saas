import test from 'node:test';
import assert from 'node:assert/strict';
import {quoteG10SnapshotExchange} from '../src/commerce/exchange-sale-snapshot.js';

const original={
  soldQuantity:'1',sellingUnitCode:'CARTON',baseUnitsPerSellingUnit:'120',
  discountedLineTotalMinor:'12000',soldUnitPriceMinor:'13000',
  originalTaxMinor:'0',originalCOGSMinor:'8500',
  deliveredBaseUnits:'120',previouslyReturnedBaseUnits:'0'
};
const replacement={
  sellingUnitCode:'BOX',baseUnitsPerSellingUnit:'12',
  unitPriceMinor:'1500',availableBaseUnits:'240',stockTracked:true,active:true
};

test('G10 immutable carton->box exchange restores/deducts exact base and quotes upgrade',()=>{
  const q=quoteG10SnapshotExchange({original,replacement,
    returnedQuantity:'1',replacementQuantity:'10'});
  assert.equal(q.returnedBaseUnits,'120');
  assert.equal(q.replacementBaseUnits,'120');
  assert.equal(q.returnedCreditMinor,'12000');
  assert.equal(q.replacementTotalMinor,'15000');
  assert.equal(q.difference.action,'EXTRA_COLLECTION');
  assert.equal(q.difference.additionalCollectionMinor,'3000');
  assert.equal(q.originalCOGSMinor,'8500');
  assert.equal(q.originalUnitPriceMinor,'13000');
  assert.equal(q.postingAllowed,false);
});

test('G10 same value and downgrade return due do not pretend provider payout',()=>{
  const even=quoteG10SnapshotExchange({original,replacement:{
    ...replacement,unitPriceMinor:'1200'},returnedQuantity:'1',replacementQuantity:'10'});
  assert.equal(even.difference.action,'EVEN');
  assert.equal(even.difference.differenceMinor,'0');
  const low=quoteG10SnapshotExchange({original,replacement:{
    ...replacement,unitPriceMinor:'900'},returnedQuantity:'1',replacementQuantity:'10'});
  assert.equal(low.difference.action,'MANUAL_REFUND_DUE');
  assert.equal(low.difference.manualRefundDueMinor,'3000');
  assert.equal(low.postingAllowed,false);
});

test('G10 cumulative discounted rounding uses immutable sold quantity/base',()=>{
  const partial={...original,soldQuantity:'3',baseUnitsPerSellingUnit:'1',
    deliveredBaseUnits:'3',discountedLineTotalMinor:'100',soldUnitPriceMinor:'35',
    previouslyReturnedBaseUnits:'1'};
  const got=quoteG10SnapshotExchange({original:partial,replacement:{
    ...replacement,sellingUnitCode:'PCS',baseUnitsPerSellingUnit:'1',
    unitPriceMinor:'33'},returnedQuantity:'1',replacementQuantity:'1'});
  assert.equal(got.returnedCreditMinor,'33'); // floor(200/3)-floor(100/3)
});

test('G10 refuses stock/over-return/fractional piece/tax and tampered quantity',()=>{
  const quote=(patch:Record<string,unknown>={})=>quoteG10SnapshotExchange({
    original:{...original,...(patch.original as object??{})},
    replacement:{...replacement,...(patch.replacement as object??{})},
    returnedQuantity:String(patch.returnedQuantity??'1'),
    replacementQuantity:String(patch.replacementQuantity??'1')
  });
  assert.throws(()=>quote({returnedQuantity:'2'}),/G10_OVER_RETURN/);
  assert.throws(()=>quote({replacementQuantity:'21'}),/G10_STOCK_SHORTAGE/);
  assert.throws(()=>quote({returnedQuantity:'0.001'}),/G10_FRACTIONAL_BASE_UNITS/);
  assert.throws(()=>quote({original:{originalTaxMinor:'100'}}),/G10_TAX_REVERSAL_NOT_CERTIFIED/);
  assert.throws(()=>quote({replacement:{active:false}}),/G10_UNIT_SNAPSHOT_UNAVAILABLE/);
  assert.throws(()=>quote({replacement:{baseUnitsPerSellingUnit:'12.5'}}),/G10_SNAPSHOT_INTEGER_INVALID/);
  assert.throws(()=>quote({original:{previouslyReturnedBaseUnits:'120'}}),/G10_OVER_RETURN/);
});

test('G10 preserves unknown COGS, never substitutes current product cost',()=>{
  const q=quoteG10SnapshotExchange({
    original:{...original,originalCOGSMinor:null},
    replacement,returnedQuantity:'1',replacementQuantity:'1'});
  assert.equal(q.originalCOGSMinor,null);
});
