import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendPurchaseScanLine,purchaseScanCodes,purchaseScanLine} from '../web/retail/purchase-barcode.js';
import {convertPurchasePack} from '../shared/purchase-pack-conversion.js';

const product={id:'p',name:'Medicine',sku:'MED',active:true,trackStock:true,unitCode:'PCS' as const};
test('manufacturer lookup retains normalized GTIN and raw unit code',()=>{
  assert.deepEqual(purchaseScanCodes(' 4006381333931 '),{unitCode:'4006381333931',productCode:'04006381333931'});
});
test('group codes cannot be treated as ordinary purchase lines',()=>{
  assert.throws(()=>purchaseScanCodes('B0123456789ABCDEF'));
});
test('product barcode never guesses package contents or purchase cost',()=>{
  assert.deepEqual(purchaseScanLine({product}),{productId:'p',packageLabel:'',packQuantity:'1',contentQuantity:'',unitCostText:''});
});
test('configured box uses exact conversion, not sale price',()=>{
  const line=purchaseScanLine({product,sellingUnit:{sellingUnitCode:'BOX',sellingFactor:'10'}});
  assert.equal(line.contentQuantity,'10');
  assert.equal(line.unitCostText,'');
  assert.equal(convertPurchasePack({unitCode:'PCS',contentQuantity:line.contentQuantity,packQuantity:'10'}).receivedBaseUnits,100);
});
test('measured package converts base units exactly',()=>{
  assert.equal(purchaseScanLine({product:{...product,unitCode:'KG'},sellingUnit:{sellingUnitCode:'BAG',sellingFactor:'2500'}}).contentQuantity,'2.5');
});
test('reject inactive, untracked, ambiguous group and invalid factor',()=>{
  assert.throws(()=>purchaseScanLine({product:{...product,active:false}}));
  assert.throws(()=>purchaseScanLine({product:{...product,trackStock:false}}));
  assert.throws(()=>purchaseScanLine({product,scanGroup:{}}));
  assert.throws(()=>purchaseScanLine({product,sellingUnit:{sellingUnitCode:'BOX',sellingFactor:'0'}}));
});
test('repeat scans preserve separate purchase lines and entered prices',()=>{
  const line=purchaseScanLine({product});
  const first={...line,unitCostText:'120'};
  assert.deepEqual(appendPurchaseScanLine([first],line),[first,line]);
  assert.deepEqual(appendPurchaseScanLine([{...line,productId:''}],line),[line]);
  assert.throws(()=>appendPurchaseScanLine(Array(50).fill(first),line));
});
