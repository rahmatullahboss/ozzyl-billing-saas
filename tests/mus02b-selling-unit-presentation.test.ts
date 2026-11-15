import test from 'node:test';
import assert from 'node:assert/strict';
import {formatBDT} from '../src/money.js';
import {mergeNativeScanSelection,type ServerSellingUnitQuote} from '../web/retail/native-scanner-cart.js';
import type {ShopProduct} from '../web/StoreTools.js';
import {
  activeSellingUnits,availableInSellingUnit,receiptUnitDisplay,selectedSellingUnit,
  sellingCartKey,sellingUnitPriceHint,stepSellingQuantity,labelProductForSellingUnit,type SellingUnitView
} from '../web/commerce/selling-unit-presentation.js';

const piece:SellingUnitView={
  id:'piece-v1',productId:'p1',code:'PCS',label:'Piece',baseUnitsPerUnit:'1',
  retailPriceMinor:'1500',wholesalePriceMinor:null,wholesaleMinQuantity:null,
  parentUnitId:null,barcode:'OZ-PCS',isDefault:true,active:true,version:1
};
const box:SellingUnitView={
  id:'box-v3',productId:'p1',code:'BOX',label:'Box',baseUnitsPerUnit:'12',
  retailPriceMinor:'14999',wholesalePriceMinor:'12999',wholesaleMinQuantity:'5',
  parentUnitId:'piece-v1',barcode:'OZ-BOX',isDefault:false,active:true,version:3
};
const carton:SellingUnitView={
  id:'carton-v1',productId:'p1',code:'CARTON',label:'Carton',baseUnitsPerUnit:'120',
  retailPriceMinor:'140000',wholesalePriceMinor:null,wholesaleMinQuantity:null,
  parentUnitId:'box-v3',barcode:'OZ-CARTON',isDefault:false,active:true,version:1
};
const product={id:'p1',sku:'SOAP',trackStock:true,stockOnHand:125,availablePieces:125,
  unitCode:'PCS' as const,sellingUnits:[piece,box,carton]};
const scanned=(availablePieces=125)=>({
  ...product,name:'Soap',active:true,unitPriceMinor:1500,barcodeCode:'OZ-PCS',availablePieces
}) as ShopProduct;

const serverQuote=(steps=1):ServerSellingUnitQuote=>({
  productId:'p1',sellingUnitId:box.id,sellingUnitVersion:box.version,
  sellingUnitCode:box.code,sellingQuantity:String(steps),sellingFactor:box.baseUnitsPerUnit,
  sellingUnitPriceMinor:box.retailPriceMinor,priceMode:'RETAIL',
  baseStockUnits:String(12*steps),lineTotalMinor:String(14999*steps)
});

test('MUS-02B: frozen versioned string-priced profiles keep distinct barcodes and cart identities',()=>{
  assert.equal(activeSellingUnits(product).length,3);
  assert.equal(selectedSellingUnit(product)?.id,piece.id);
  assert.equal(selectedSellingUnit(product,box.id)?.barcode,'OZ-BOX');
  assert.notEqual(sellingCartKey(product.id,piece.id),sellingCartKey(product.id,box.id));
  assert.notEqual(sellingCartKey(product.id,box.id),sellingCartKey(product.id,box.id,'WHOLESALE'));
});

test('MUS-02B: availability is derived from canonical base quantity only',()=>{
  assert.equal(availableInSellingUnit(125,box),'10 + 5 base');
  assert.equal(availableInSellingUnit(125,carton),'1 + 5 base');
  assert.equal(availableInSellingUnit(0,box),'0');
  assert.equal(availableInSellingUnit(125,{...box,baseUnitsPerUnit:'0'}),null);
  assert.equal(sellingUnitPriceHint(box),formatBDT(14999)+' / Box');
});

test('MUS-02B: inactive, wrong-product, noncanonical price or factor profiles are excluded',()=>{
  const offered=activeSellingUnits({...product,sellingUnits:[
    piece,{...box,active:false},{...carton,baseUnitsPerUnit:'1.5'},
    {...carton,retailPriceMinor:'Infinity'},{...carton,productId:'foreign-product'}
  ]});
  assert.deepEqual(offered.map(unit=>unit.id),['piece-v1']);
  assert.equal(selectedSellingUnit(product,'unknown'),undefined);
  assert.equal(activeSellingUnits({...product,sellingUnits:[{...box,retailPriceMinor:'14999.00'}]}).length,0);
});

test('MUS-02B: old posted invoices retain exactly the previous legacy formatting',()=>{
  const oldPiece=receiptUnitDisplay({quantity:'2',unitPriceMinor:1500});
  assert.deepEqual(oldPiece,{quantity:'2',price:formatBDT(1500),conversion:'',newSnapshot:false,valid:true});
  const oldWeight=receiptUnitDisplay({quantity:'0.125',unitCode:'KG',unitPriceMinor:20000});
  assert.equal(oldWeight.quantity,'125 গ্রাম');
  assert.equal(oldWeight.price,formatBDT(20000)+' / কেজি');
});

test('MUS-02B: frozen receipt uses original versioned Box price as decimal string',()=>{
  const original=receiptUnitDisplay({
    quantity:'12',unitCode:'PCS',unitPriceMinor:1500,
    sellingUnitId:box.id,sellingUnitVersion:box.version,sellingUnitCode:box.code,
    sellingUnitLabel:'Box',sellingQuantity:'1',sellingFactor:'12',
    sellingUnitPriceMinor:'14999',baseStockUnits:'12',priceMode:'RETAIL'
  });
  assert.deepEqual(original,{
    quantity:'1 Box',price:formatBDT(14999)+' / Box',
    conversion:'1 Box = 12 base',newSnapshot:true,valid:true
  });
  assert.notEqual(original.price,formatBDT(1500*12));
});

test('MUS-02B: incomplete snapshots fail visibly instead of fabricating unit values',()=>{
  const missingPrice=receiptUnitDisplay({
    quantity:'12',unitCode:'PCS',unitPriceMinor:1500,
    sellingUnitId:box.id,sellingUnitVersion:box.version,sellingUnitCode:'BOX',
    sellingQuantity:'1',sellingFactor:'12',baseStockUnits:'12'
  });
  assert.equal(missingPrice.valid,false);
  assert.equal(missingPrice.price,'—');
  assert.equal(missingPrice.quantity,'Unit snapshot unavailable');
  assert.equal(receiptUnitDisplay({
    quantity:'12',unitPriceMinor:14999,
    sellingUnitId:box.id,sellingUnitVersion:3,sellingUnitCode:'BOX',
    sellingQuantity:'0.0001',sellingFactor:'12',sellingUnitPriceMinor:'14999',
    baseStockUnits:'12'
  }).valid,false);
});

test('MUS-02B: unit-specific physical labels use frozen barcode and immutable string price',()=>{
  const printed=labelProductForSellingUnit({
    id:'p1',name:'Soap',sku:'SO-001',barcodeCode:'OZ-PCS',unitPriceMinor:1500,
    manufacturerBarcodes:['8881234567890']
  },box);
  assert.equal(printed.barcodeCode,'OZ-BOX');
  assert.equal(printed.unitPriceMinor,14999);
  assert.equal(printed.name,'Soap (Box)');
  assert.deepEqual(printed.manufacturerBarcodes,['OZ-BOX']);
  assert.throws(()=>labelProductForSellingUnit({
    id:'p1',name:'Soap',sku:'SO-001',barcodeCode:'OZ-PCS',unitPriceMinor:1500
  },{...box,barcode:null}),/barcode/i);
});

test('MUS-02B: server-resolved native unit scan preserves separate Piece/Box cart rows',()=>{
  const source=scanned();
  const first=mergeNativeScanSelection([],[
    {selection:{barcode:'OZ-PCS',steps:2},product:source},
    {selection:{barcode:'OZ-BOX',steps:1},product:source,sellingUnitQuote:serverQuote(1)}
  ],()=>crypto.randomUUID());
  assert.equal(first.length,2);
  assert.equal(first[0].quantity,'2');
  assert.equal(first[1].quantity,'1');
  assert.equal(first[1].sellingUnitId,'box-v3');
  assert.equal(first[1].sellingUnitVersion,3);
  assert.equal(first[1].price,'149.99');
  const same=mergeNativeScanSelection(first,[
    {selection:{barcode:'OZ-BOX',steps:2},product:source,sellingUnitQuote:serverQuote(2)}
  ],()=>crypto.randomUUID());
  assert.equal(same.length,2);
  assert.equal(same[1].quantity,'3');
  assert.equal(same[0].quantity,'2');
});

test('MUS-02B: batch cannot exceed one physical stock even across unit profiles',()=>{
  const original=[{id:'old',description:'',quantity:'1',price:'0'}];
  assert.throws(()=>mergeNativeScanSelection(original,[
    {selection:{barcode:'OZ-PCS',steps:1},product:scanned(12)},
    {selection:{barcode:'OZ-BOX',steps:1},product:scanned(12),sellingUnitQuote:serverQuote(1)}
  ],()=>crypto.randomUUID()),/স্টক/);
  assert.deepEqual(original,[{id:'old',description:'',quantity:'1',price:'0'}]);
});

test('MUS-02B: misbound unit barcode, stale version or noncanonical price quote rejected',()=>{
  for(const bad of [
    {barcode:'OZ-PCS',quote:serverQuote()},
    {barcode:'OZ-BOX',quote:{...serverQuote(),sellingUnitVersion:2}},
    {barcode:'OZ-BOX',quote:{...serverQuote(),sellingUnitPriceMinor:'14999.00'}},
    {barcode:'OZ-BOX',quote:{...serverQuote(),baseStockUnits:'13'}},
    {barcode:'OZ-BOX',quote:{...serverQuote(),productId:'foreign'}}
  ]){
    assert.throws(()=>mergeNativeScanSelection([],[
      {selection:{barcode:bad.barcode,steps:1},product:scanned(),sellingUnitQuote:bad.quote}
    ],()=>crypto.randomUUID()),/quote/i);
  }
});

test('MUS-02B: barcode scan alone never grants wholesale',()=>{
  assert.throws(()=>mergeNativeScanSelection([],[
    {selection:{barcode:'OZ-BOX',steps:1},product:scanned(),
     sellingUnitQuote:{...serverQuote(),priceMode:'WHOLESALE'}}
  ],()=>crypto.randomUUID()),/quote/i);
});

test('MUS-02B: quantity +/- respects 0–3 decimal precision and exact canonical formatting',()=>{
  assert.equal(stepSellingQuantity('0.5',1),'1.5');
  assert.equal(stepSellingQuantity('1.500',-1),'0.5');
  assert.equal(stepSellingQuantity('1',-1),null);
  assert.equal(stepSellingQuantity('0.001',-1),null);
  assert.equal(stepSellingQuantity('1.1234',1),null);
  assert.equal(stepSellingQuantity('1e3',1),null);
});

test('MUS-02B: missing or mismatched canonical stock snapshot must never render a pack price',()=>{
  const base={
    quantity:'12',unitPriceMinor:1500,sellingUnitId:box.id,sellingUnitCode:'BOX',
    sellingUnitVersion:3,sellingQuantity:'1',sellingFactor:'12',
    baseStockUnits:'12',sellingUnitPriceMinor:'14999'
  };
  assert.equal(receiptUnitDisplay({...base,baseStockUnits:'13'}).valid,false);
  assert.equal(receiptUnitDisplay({quantity:'12',unitPriceMinor:1500,
    sellingUnitLabel:'Box'}).valid,false);
  assert.equal(receiptUnitDisplay(base).valid,true);
});
