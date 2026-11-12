import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defineVariant,snapshotVariantStock} from '../shared/product-variant-contract.js';

const ids={shopId:'ca54bdca-c7a4-4a44-9a4f-bc1cb77f7035',
  productId:'25ea38bb-1e7b-4a89-9010-68030296b526',
  variantId:'88f9dbf4-7d88-4d46-b9a1-b228e90a2cef',size:'Large',color:'Blue'};
test('G08 size/color variant identity is normalized and SKU uniqueness key stable',()=>{
  const a=defineVariant({size:'  Large  ',color:'Blue',sku:'  Shirt-L-Blue  '});
  const b=defineVariant({size:'large',color:' blue ',sku:'shirt-l-blue'});
  assert.equal(a.combinationKey,b.combinationKey);
  assert.equal(a.normalizedSku,b.normalizedSku);
  assert.equal(a.sku,'Shirt-L-Blue');
  assert.equal(a.size,'Large');
  assert.equal(Object.isFrozen(a),true);
});
test('G08 distinct combinations and length prefix prevent key collisions',()=>{
  const a=defineVariant({size:'ab',color:'c',sku:'1'});
  const b=defineVariant({size:'a',color:'bc',sku:'2'});
  assert.notEqual(a.combinationKey,b.combinationKey);
  assert.notEqual(defineVariant({size:'XL',sku:'3'}).combinationKey,defineVariant({color:'XL',sku:'4'}).combinationKey);
});
test('G08 invoice return identity snapshots exact measured quantity without stock posting',()=>{
  const result=snapshotVariantStock({...ids,sku:'RICE-25KG',barcodeCode:'230000001234',
    unitCode:'KG',quantity:'0.750'});
  assert.equal(result.baseUnits,'750');
  assert.equal(result.quantity,'0.750');
  assert.equal(result.variantId,ids.variantId);
  assert.equal(result.size,'Large');
  assert.equal(result.color,'Blue');
  assert.equal(result.combinationKey,defineVariant({size:'Large',color:'Blue',sku:'RICE-25KG'}).combinationKey);
  assert.equal(Object.isFrozen(result),true);
});
test('G08 fail-closed invalid SKU, unselected options, IDs and non-representable quantity',()=>{
  assert.throws(()=>defineVariant({sku:'X'}),/VARIANT_OPTION_REQUIRED/);
  assert.throws(()=>defineVariant({size:'L',sku:'   '}),/VARIANT_SKU_INVALID/);
  assert.throws(()=>defineVariant({size:'L'.repeat(61),sku:'x'}),/TOO_LONG/);
  assert.throws(()=>snapshotVariantStock({...ids,sku:'SKU',barcodeCode:'bar',unitCode:'PCS',quantity:'0.1'}));
  assert.throws(()=>snapshotVariantStock({...ids,variantId:'other-tenant',sku:'SKU',barcodeCode:'bar',unitCode:'PCS',quantity:'1'}));
  assert.throws(()=>snapshotVariantStock({...ids,sku:'SKU',barcodeCode:'',unitCode:'PCS',quantity:'1'}));
});
