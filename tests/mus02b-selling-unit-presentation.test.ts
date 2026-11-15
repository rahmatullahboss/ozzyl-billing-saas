import test from 'node:test';
import assert from 'node:assert/strict';
import {formatBDT} from '../src/money.js';
import {mergeNativeScanSelection} from '../web/retail/native-scanner-cart.js';
import type {ShopProduct} from '../web/StoreTools.js';
import {
  activeSellingUnits,availableInSellingUnit,receiptUnitDisplay,selectedSellingUnit,
  sellingCartKey,sellingUnitPriceHint,labelProductForSellingUnit,type SellingUnitView
} from '../web/commerce/selling-unit-presentation.js';

const piece:SellingUnitView={
  id:'piece-v1',code:'PCS',label:'Piece',baseUnitsPerSellingUnit:'1',
  retailPriceMinor:1500,barcodeCode:'OZ-PCS',isDefault:true,active:true
};
const box:SellingUnitView={
  id:'box-v3',code:'BOX',label:'Box',baseUnitsPerSellingUnit:'12',
  retailPriceMinor:14999,wholesalePriceMinor:12999,wholesaleMinQuantity:'5',
  wholesaleAuthorized:false,barcodeCode:'OZ-BOX',active:true
};
const carton:SellingUnitView={
  id:'carton-v1',code:'CARTON',label:'Carton',baseUnitsPerSellingUnit:'120',
  retailPriceMinor:140000,active:true
};
const product={id:'p1',sku:'SOAP',trackStock:true,stockOnHand:125,availablePieces:125,
  unitCode:'PCS' as const,sellingUnits:[piece,box,carton]};

test('MUS-02B: distinct barcodes on one product remain distinct selling-unit cart identities',()=>{
  assert.equal(activeSellingUnits(product).length,3);
  assert.equal(selectedSellingUnit(product)?.id,piece.id);
  assert.equal(selectedSellingUnit(product,box.id)?.barcodeCode,'OZ-BOX');
  assert.notEqual(sellingCartKey(product.id,piece.id),sellingCartKey(product.id,box.id));
  assert.notEqual(sellingCartKey(product.id,box.id),sellingCartKey(product.id,box.id,'WHOLESALE'));
});

test('MUS-02B: availability is integer-base-derived, never independent box stock',()=>{
  assert.equal(availableInSellingUnit(125,box),'10 + 5 base');
  assert.equal(availableInSellingUnit(125,carton),'1 + 5 base');
  assert.equal(availableInSellingUnit(0,box),'0');
  assert.equal(availableInSellingUnit(125,{...box,baseUnitsPerSellingUnit:'0'}),null);
  assert.equal(sellingUnitPriceHint(box),formatBDT(14999)+' / Box');
});

test('MUS-02B: invalid or inactive unit metadata is not offered',()=>{
  const offered=activeSellingUnits({...product,sellingUnits:[
    piece,{...box,active:false},{...carton,baseUnitsPerSellingUnit:'1.5'},
    {...carton,retailPriceMinor:Infinity}
  ]});
  assert.deepEqual(offered.map(unit=>unit.id),['piece-v1']);
  assert.equal(selectedSellingUnit(product,'unknown'),undefined);
  assert.equal(box.wholesaleAuthorized,false);
});

test('MUS-02B: old posted invoices retain exactly the previous legacy formatting',()=>{
  const oldPiece=receiptUnitDisplay({quantity:'2',unitPriceMinor:1500});
  assert.deepEqual(oldPiece,{quantity:'2',price:formatBDT(1500),conversion:'',newSnapshot:false,valid:true});
  const oldWeight=receiptUnitDisplay({quantity:'0.125',unitCode:'KG',unitPriceMinor:20000});
  assert.equal(oldWeight.quantity,'125 গ্রাম');
  assert.equal(oldWeight.price,formatBDT(20000)+' / কেজি');
});

test('MUS-02B: new receipt reprints original Box price, never a divided piece price',()=>{
  const original=receiptUnitDisplay({
    quantity:'12',unitCode:'PCS',unitPriceMinor:1500,
    sellingUnitId:'box-v3',sellingUnitCode:'BOX',sellingUnitLabel:'Box',
    sellingQuantity:'1',sellingFactor:'12',sellingUnitPriceMinor:14999
  });
  assert.deepEqual(original,{
    quantity:'1 Box',price:formatBDT(14999)+' / Box',
    conversion:'1 Box = 12 base',newSnapshot:true,valid:true
  });
  assert.notEqual(original.price,formatBDT(1500*12));
});

test('MUS-02B: partial snapshots fail visibly rather than printing fictional piece pricing',()=>{
  const missingPrice=receiptUnitDisplay({
    quantity:'12',unitCode:'PCS',unitPriceMinor:1500,
    sellingUnitId:'box-v3',sellingQuantity:'1',sellingUnitCode:'BOX',
    sellingFactor:'12'
  });
  assert.equal(missingPrice.valid,false);
  assert.equal(missingPrice.price,'—');
  assert.equal(missingPrice.quantity,'Unit snapshot unavailable');
  assert.equal(receiptUnitDisplay({...box,quantity:'1',unitPriceMinor:14999,
    sellingUnitId:'box-v3',sellingQuantity:'0.0001',sellingFactor:'12'}).valid,false);
});

test('MUS-02B: selected packaging label keeps its own scannable barcode and historical retail price',()=>{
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
  },{...box,barcodeCode:null}),/barcode/i);
});

test('MUS-02B: authenticated native unit scan keeps Piece and Box as distinct cart rows',()=>{
  const scanned={...product,name:'Soap',active:true,unitPriceMinor:1500,barcodeCode:'OZ-PCS'} as ShopProduct;
  const quote={sellingUnitId:box.id,sellingUnitPriceMinor:14999,
    baseUnitsPerSellingUnit:'12',tier:'RETAIL' as const,authorized:true as const};
  const first=mergeNativeScanSelection([],[
    {selection:{barcode:'OZ-PCS',steps:2},product:scanned},
    {selection:{barcode:'OZ-BOX',steps:1},product:scanned,sellingUnitQuote:quote}
  ],()=>crypto.randomUUID());
  assert.equal(first.length,2);
  assert.equal(first[0].quantity,'2');
  assert.equal(first[1].quantity,'1');
  assert.equal(first[1].sellingUnitId,'box-v3');
  assert.equal(first[1].price,'149.99');
  const same=mergeNativeScanSelection(first,[
    {selection:{barcode:'OZ-BOX',steps:2},product:scanned,sellingUnitQuote:quote}
  ],()=>crypto.randomUUID());
  assert.equal(same.length,2);
  assert.equal(same[1].quantity,'3');
  assert.equal(same[0].quantity,'2');
});

test('MUS-02B: simultaneous unit scans cannot exceed shared physical stock',()=>{
  const scanned={...product,name:'Soap',active:true,unitPriceMinor:1500,
    barcodeCode:'OZ-PCS',availablePieces:12} as ShopProduct;
  const quote={sellingUnitId:box.id,sellingUnitPriceMinor:14999,
    baseUnitsPerSellingUnit:'12',tier:'RETAIL' as const,authorized:true as const};
  const original=[{id:'old',description:'',quantity:'1',price:'0'}];
  assert.throws(()=>mergeNativeScanSelection(original,[
    {selection:{barcode:'OZ-PCS',steps:1},product:scanned},
    {selection:{barcode:'OZ-BOX',steps:1},product:scanned,sellingUnitQuote:quote}
  ],()=>crypto.randomUUID()),/স্টক/);
  assert.deepEqual(original,[{id:'old',description:'',quantity:'1',price:'0'}]);
});

test('MUS-02B: forged or mismatched unit quote cannot select a different barcode',()=>{
  const scanned={...product,name:'Soap',active:true,unitPriceMinor:1500,barcodeCode:'OZ-PCS'} as ShopProduct;
  assert.throws(()=>mergeNativeScanSelection([],[
    {selection:{barcode:'OZ-PCS',steps:1},product:scanned,sellingUnitQuote:{
      sellingUnitId:box.id,sellingUnitPriceMinor:14999,baseUnitsPerSellingUnit:'12',
      tier:'RETAIL',authorized:true
    }}
  ],()=>crypto.randomUUID()),/barcode/i);
});
