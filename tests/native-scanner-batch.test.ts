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
test('unit barcode uses the exact server quote and invalidates stale combined-quantity price',()=>{
  const p=product('O123456','PCS',30);
  const unitId='00000000-0000-4000-8000-000000000081';
  p.sellingUnits=[{id:unitId,productId:p.id,code:'BOX',label:'Box',
    baseUnitsPerUnit:'10',retailPriceMinor:'1400',wholesalePriceMinor:null,
    wholesaleMinQuantity:null,parentUnitId:null,barcode:'MUS-BOX_12',
    isDefault:false,active:true,version:3}];
  const quote=(steps:number)=>({productId:p.id,sellingUnitId:unitId,
    sellingUnitVersion:3,sellingUnitCode:'BOX',sellingQuantity:String(steps),
    sellingFactor:'10',sellingUnitPriceMinor:'1400',priceMode:'RETAIL' as const,
    baseStockUnits:String(10*steps),lineTotalMinor:String(1400*steps)});
  const initial=mergeNativeScanSelection([],[
    {selection:{barcode:'MUS-BOX_12',steps:2},product:p,sellingUnitQuote:quote(2)}
  ],()=>'box');
  assert.equal(initial[0].quantity,'2');
  assert.equal(initial[0].price,'14.00');
  assert.equal(initial[0].sellingUnitQuoteVerified,true);
  const merged=mergeNativeScanSelection(initial,[
    {selection:{barcode:'MUS-BOX_12',steps:1},product:p,sellingUnitQuote:quote(1)}
  ],()=>'unused');
  assert.equal(merged[0].quantity,'3');
  assert.equal(merged[0].price,'');
  assert.equal(merged[0].sellingUnitQuoteVerified,false);
  assert.equal(initial[0].quantity,'2');
  assert.throws(()=>mergeNativeScanSelection([],[
    {selection:{barcode:'MUS-BOX_12',steps:2},product:p,
      sellingUnitQuote:{...quote(2),lineTotalMinor:'1400'}}
  ],()=>'bad'),/authoritative server quote/);
});

test('Android mixed unit, scale and ordinary batch stays atomic on shortage',()=>{
  const box=product('O123456','PCS',30);
  const unitId='00000000-0000-4000-8000-000000000081';
  box.sellingUnits=[{id:unitId,productId:box.id,code:'BOX',label:'Box',
    baseUnitsPerUnit:'10',retailPriceMinor:'1400',wholesalePriceMinor:null,
    wholesaleMinQuantity:null,parentUnitId:null,barcode:'MUS-BOX_12',
    isDefault:false,active:true,version:3}];
  const scale=product('O654321','KG',300);
  const batch=[
    {selection:{barcode:'MUS-BOX_12',steps:2},product:box,
      sellingUnitQuote:{productId:box.id,sellingUnitId:unitId,sellingUnitVersion:3,
        sellingUnitCode:'BOX',sellingQuantity:'2',sellingFactor:'10',
        sellingUnitPriceMinor:'1400',priceMode:'RETAIL' as const,
        baseStockUnits:'20',lineTotalMinor:'2800'}},
    {selection:{barcode:'2950012345678',steps:2},product:scale,
      scaleQuote:{barcode:'2950012345678',quantity:'0.2',
        unitPriceMinor:1500,baseUnits:'200',unitCode:'KG' as const}}
  ];
  const original=[{id:'empty',description:'',quantity:'1',price:'0'}];
  assert.throws(()=>mergeNativeScanSelection(original,batch,()=>'next'),/স্টক/);
  assert.deepEqual(original,[{id:'empty',description:'',quantity:'1',price:'0'}]);
  scale.availablePieces=500;
  const accepted=mergeNativeScanSelection(original,batch,()=>'next');
  assert.equal(accepted.length,3);
  assert.equal(accepted[0].sellingUnitId,unitId);
  assert.deepEqual(accepted.slice(1).map(x=>[x.scaleBarcode,x.quantity,x.scaleQuoteVerified]),
    [['2950012345678','0.2',true],['2950012345678','0.2',true]]);
  assert.throws(()=>mergeNativeScanSelection([],[
    {selection:{barcode:'2950012345678',steps:1},product:scale,
      scaleQuote:{...batch[1].scaleQuote!,baseUnits:'201'}}
  ],()=>'bad'),/পরিমাণ/);
});

test('ordinary scan never combines into an existing scale or bundle line',()=>{
  const p=product('O123456','PCS',20);
  const current=[{id:'scale',description:p.name,quantity:'2',price:'15',
    productId:p.id,scaleBarcode:'O123456',scaleQuoteVerified:true}];
  const merged=mergeNativeScanSelection(current,[
    {selection:{barcode:p.barcodeCode,steps:1},product:p}
  ],()=>'regular');
  assert.equal(merged.length,2);
  assert.equal(merged[0].quantity,'2');
  assert.equal(merged[1].quantity,'1');
});
