import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {
  validateSmartScanDefinition,addSmartScanQuantity,SMART_SCAN_CODE,type SmartScanCartLine
} from '../shared/smart-pack-contract.js';
import {normalizeProductBarcode,KeyboardBarcodeCollector} from '../web/retail/barcode-capture.js';
import {labelSymbol,labelFit,defaultLabelOptions,printJobHtml} from '../src/labels.js';

const a='11111111-1111-4111-8111-111111111111';
const b='22222222-2222-4222-8222-222222222222';
const one={productId:a,suggestedBaseUnits:'12'};
const two={productId:b,suggestedBaseUnits:'1'};
const item={id:a,name:'Baby Socks',active:true,unitCode:'PCS' as const,unitPriceMinor:5500,
  trackStock:true,availablePieces:12,barcodeCode:'O123456'};
const empty:SmartScanCartLine[]=[{id:'empty',description:'',quantity:'1',price:'0'}];

test('Single pack uses one concrete SKU and exact base-unit count',()=>{
  const x=validateSmartScanDefinition({kind:'SINGLE_PACK',label:'  Socks Box  ',items:[one]});
  assert.equal(x.label,'Socks Box');
  assert.equal(x.items[0].suggestedBaseUnits,'12');
  assert.throws(()=>validateSmartScanDefinition({...x,items:[one,two]}),/MEMBER_COUNT/);
});
test('Mixed and shelf group allow only unique, bounded explicit member list',()=>{
  assert.equal(validateSmartScanDefinition({kind:'MIXED_BOX',label:'Mixed Box',items:[one,two]}).items.length,2);
  assert.throws(()=>validateSmartScanDefinition({kind:'MIXED_BOX',label:'Mixed Box',items:[one]}),/MEMBER_COUNT/);
  assert.throws(()=>validateSmartScanDefinition({kind:'SHELF_BIN',label:'Shelf',items:[one,{...one}]}),/DUPLICATE_PRODUCT/);
  assert.throws(()=>validateSmartScanDefinition({kind:'SINGLE_PACK',label:'Socks',items:[{...one,suggestedBaseUnits:'0'}]}),/QUANTITY_INVALID/);
  assert.throws(()=>validateSmartScanDefinition({kind:'SINGLE_PACK',label:'Socks',items:[{...one,suggestedBaseUnits:'1000000001'}]}),/QUANTITY_INVALID/);
});
test('Group code has no tenant or product identity and never collides with O-prefix product codes',()=>{
  assert.ok(SMART_SCAN_CODE.test('B0123456789ABCDEF'));
  assert.equal(SMART_SCAN_CODE.test('O123456'),false);
  assert.equal(normalizeProductBarcode('  b0123456789abcdef '),'B0123456789ABCDEF');
  assert.equal(normalizeProductBarcode('O123456'),'O123456');
  assert.equal(normalizeProductBarcode('B01'),null);
  assert.equal(normalizeProductBarcode('https://bad.example'),null);
});
test('USB keyboard collector accepts B-prefixed group and preserves normal product scanner',()=>{
  const collector=new KeyboardBarcodeCollector();
  for(const [index,key] of [...'B0123456789ABCDEF'].entries())assert.equal(collector.feed(key,index*15),null);
  assert.equal(collector.feed('Enter',200),'B0123456789ABCDEF');
  for(const [index,key] of [...'O123456'].entries())assert.equal(collector.feed(key,300+index*15),null);
  assert.equal(collector.feed('Enter',415),'O123456');
});
test('Smart QR label retains existing printer symbol and required white quiet zones',()=>{
  const code='B0123456789ABCDEF';
  const product={...item,sku:'SMART-PACK-QA',stockOnHand:12,barcodeCode:code};
  const opts={...defaultLabelOptions,kind:'QR' as const,widthMm:50,heightMm:50,
    showPrice:false,showTitle:true,showSku:false};
  const symbol=labelSymbol(code,'QR',203);
  assert.equal(symbol.quietZoneModules,4);
  assert.ok(labelFit(product,opts).fits);
  assert.match(printJobHtml([{product,copies:1}],opts),/B0123456789ABCDEF/);
  // A 38 mm sticker width can support a properly sized QR when height permits.
  const sticker={...opts,widthMm:38,heightMm:38};
  assert.ok(labelFit(product,sticker).fits);
  assert.match(printJobHtml([{product,copies:1}],sticker),/B0123456789ABCDEF/);
  // Never shrink the symbol into a short 38x25 roll sticker.
  const tooShort={...opts,widthMm:38,heightMm:25};
  assert.equal(labelFit(product,tooShort).fits,false);
  assert.throws(()=>printJobHtml([{product,copies:1}],tooShort));
});

test('Scanning one box can sell two pieces without creating twelve SKU records or consuming stock before checkout',()=>{
  const result=addSmartScanQuantity(empty,item,2,()=> 'new');
  assert.equal(result.length,1);
  assert.equal(result[0].productId,a);
  assert.equal(result[0].quantity,'2');
  assert.equal(result[0].price,'55.00');
  assert.equal(item.availablePieces,12);
  const plus=addSmartScanQuantity(result,item,10,()=> 'new');
  assert.equal(plus[0].quantity,'12');
  assert.throws(()=>addSmartScanQuantity(plus,item,1,()=> 'new'),/STOCK_INSUFFICIENT/);
});
test('Measured units use existing canonical base unit conversion without float arithmetic',()=>{
  const kg={...item,unitCode:'KG' as const,availablePieces:25_000,unitPriceMinor:4500};
  const result=addSmartScanQuantity(empty,kg,500,()=> 'new');
  assert.equal(result[0].quantity,'0.5');
  assert.equal(addSmartScanQuantity(result,kg,250,()=> 'new')[0].quantity,'0.75');
});
test('Reject stale product, altered existing sale price and invalid or unknown available stock',()=>{
  assert.throws(()=>addSmartScanQuantity(empty,{...item,active:false},1,()=> 'new'),/UNAVAILABLE/);
  assert.throws(()=>addSmartScanQuantity(
    [{id:'one',productId:a,description:'Baby Socks',quantity:'1',price:'10.00'}],
    item,1,()=> 'new'),/PRICE_REVIEW_REQUIRED/);
  assert.throws(()=>addSmartScanQuantity(empty,{...item,availablePieces:undefined},1,()=> 'new'),/STOCK_INSUFFICIENT/);
  assert.throws(()=>addSmartScanQuantity(empty,item,1.5,()=> 'new'),/UNAVAILABLE/);
});
