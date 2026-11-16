import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkNativeScanSelection,mergeNativeScanSelection} from '../web/retail/native-scanner-cart.js';
import type {ShopProduct} from '../web/StoreTools.js';

function product(code:string,unitCode:ShopProduct['unitCode']='PCS',stock=9):ShopProduct{
  return {id:'f1e812af-16d6-408d-bbda-daf88ce3b5'+code.slice(-2),name:'Product '+code,
    barcodeCode:code,unitCode,unitPriceMinor:1500,active:true,
    trackStock:true,availablePieces:stock} as ShopProduct;
}
test('native scanner returns distinct barcode selection with quantity steps',()=>{
  assert.deepEqual(checkNativeScanSelection([
    {barcode:'O123456',steps:2},{barcode:'O654321',steps:1}
  ]),[{barcode:'O123456',steps:2},{barcode:'O654321',steps:1}]);
  for(const invalid of [
    [{barcode:'O123456',steps:0}],
    [{barcode:'O123456',steps:1000}],
    [{barcode:'O123456',steps:1.1}],
    [{barcode:'O123456',steps:2},{barcode:'O123456',steps:1}],
    [{barcode:'https://external.test',steps:1}],
    new Array(61).fill({barcode:'O123456',steps:1})
  ])assert.throws(()=>checkNativeScanSelection(invalid));
});

test('MUS native camera accepts exact configured unit barcode only when rollout enabled',()=>{
  const batch=[{barcode:'MUS-BOX_12',steps:2}];
  assert.throws(()=>checkNativeScanSelection(batch));
  assert.deepEqual(checkNativeScanSelection(batch,true),batch);
  assert.throws(()=>checkNativeScanSelection([{barcode:'MUS-BOX_12/../../x',steps:1}],true));
  assert.throws(()=>checkNativeScanSelection([{barcode:'MUS-BOX_12 ',steps:1}],true));
  assert.throws(()=>checkNativeScanSelection([{barcode:'MUS-BOX_12',steps:0}],true));
});
test('two distinct products return as two billing rows; repeated selection merges quantity',()=>{
  let sequence=0;
  const a=product('O123456');
  const b=product('O654321');
  const selected=checkNativeScanSelection([{barcode:a.barcodeCode,steps:3},{barcode:b.barcodeCode,steps:1}]);
  const rows=mergeNativeScanSelection([
    {id:'original',description:'',quantity:'1',price:'0'}
  ],selected.map((selection,index)=>({selection,product:index===0?a:b})),()=>String(++sequence));
  assert.equal(rows.length,2);
  assert.equal(rows[0].id,'original');
  assert.equal(rows[0].quantity,'3');
  assert.equal(rows[1].quantity,'1');
  const merged=mergeNativeScanSelection(rows,[
    {selection:{barcode:a.barcodeCode,steps:2},product:a}
  ],()=>String(++sequence));
  assert.equal(merged.length,2);
  assert.equal(merged[0].quantity,'5');
});
test('fractional stock units and shortage fail without partial cart mutation',()=>{
  const kilo=product('O123456','KG',200);
  const normal=product('O654321');
  const old=[{id:'old',description:'',quantity:'1',price:'0'}];
  const merged=mergeNativeScanSelection(old,[{
    selection:{barcode:kilo.barcodeCode,steps:2},product:kilo
  }],()=>'new');
  assert.equal(merged[0].quantity,'0.2');
  assert.equal(old[0].quantity,'1');
  assert.throws(()=>mergeNativeScanSelection(old,[
    {selection:{barcode:normal.barcodeCode,steps:1},product:normal},
    {selection:{barcode:kilo.barcodeCode,steps:3},product:kilo}
  ],()=>'new'),/স্টক/);
  assert.deepEqual(old,[{id:'old',description:'',quantity:'1',price:'0'}]);
});
test('inactive or mismatched product response cannot add a native scan',()=>{
  assert.throws(()=>mergeNativeScanSelection([],[{
    selection:{barcode:'O123456',steps:1},product:product('O999999')
  }],()=>'x'),/সক্রিয় নয়/);
});
