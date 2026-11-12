import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assessHeldCartRestore,parseHeldCartEditor,type AuthoritativeDraftProduct} from '../src/commerce/held-cart-contract.js';

const shopA=randomUUID(),shopB=randomUUID(),productId=randomUUID(),rowId=randomUUID();
const editor=()=>({
  rows:[{id:rowId,description:'Test item',quantity:'1',price:'100.00',productId}],
  customer:{name:'',phone:'',address:''},
  discountMode:'NONE' as const,discountValue:'',method:'CASH' as const
});
const product=(overrides:Partial<AuthoritativeDraftProduct>={}):AuthoritativeDraftProduct=>({
  shopId:shopA,id:productId,active:true,unitCode:'PCS',unitPriceMinor:10000,
  trackStock:true,availableBaseUnits:10,...overrides
});
const codes=(draft:ReturnType<typeof editor>,catalog:AuthoritativeDraftProduct[]=[])=>
  assessHeldCartRestore(parseHeldCartEditor(draft),shopA,catalog).issues.map(x=>x.code);

test('G12 strict durable editor payload accepts existing Hold fields; no posting is allowed',()=>{
  const parsed=parseHeldCartEditor(editor());
  assert.equal(parsed.rows[0].description,'Test item');
  const assessment=assessHeldCartRestore(parsed,shopA,[product()]);
  assert.equal(assessment.postingAllowed,false);
  assert.equal(assessment.requiresFreshCheckoutQuote,true);
  assert.deepEqual(assessment.issues,[{code:'CHECKOUT_SERVER_QUOTE_REQUIRED'}]);
});

test('G12 forbids injected paid/sale/reservation/customer financial state',()=>{
  for(const field of ['paidMinor','invoiceId','reservationId','deliveredQuantity','status','payments']){
    assert.throws(()=>parseHeldCartEditor({...editor(),[field]:field==='paidMinor'?100:true}));
  }
  assert.throws(()=>parseHeldCartEditor({...editor(),rows:[{...editor().rows[0],lineTotalMinor:10000}]}));
  assert.throws(()=>parseHeldCartEditor({...editor(),customer:{...editor().customer,creditMinor:1000}}));
});

test('G12 rejects duplicated or empty rows, huge note and extra status field',()=>{
  assert.throws(()=>parseHeldCartEditor({...editor(),rows:[editor().rows[0],editor().rows[0]]}));
  assert.throws(()=>parseHeldCartEditor({...editor(),rows:[{...editor().rows[0],description:'',productId:undefined}]}));
  assert.throws(()=>parseHeldCartEditor({...editor(),rows:[]}));
  assert.throws(()=>parseHeldCartEditor({...editor(),rows:[{...editor().rows[0],description:'x'.repeat(201)}]}));
  assert.throws(()=>parseHeldCartEditor({...editor(),discountMode:'NONE',discountValue:'500'}));
});

test('G12 revalidates price change and inactive product; never trusts draft price',()=>{
  assert.ok(codes(editor(),[product({unitPriceMinor:12000})]).includes('PRICE_CHANGED'));
  assert.ok(codes(editor(),[product({active:false})]).includes('PRODUCT_INACTIVE'));
});

test('G12 wrong-shop product ID does not leak source shop metadata',()=>{
  const assessment=assessHeldCartRestore(parseHeldCartEditor(editor()),shopA,[product({shopId:shopB})]);
  assert.ok(assessment.issues.some(x=>x.code==='PRODUCT_UNAVAILABLE'&&!('productId' in x)));
});

test('G12 aggregates same-product quantity before checking last tracked unit',()=>{
  const d=editor();
  d.rows.push({...d.rows[0],id:randomUUID(),quantity:'1'});
  const result=assessHeldCartRestore(parseHeldCartEditor(d),shopA,[product({availableBaseUnits:1})]);
  const shortages=result.issues.filter(x=>x.code==='STOCK_SHORTAGE');
  assert.equal(shortages.length,1);
  assert.equal(shortages[0].productId,productId);
  assert.equal(result.postingAllowed,false);
});

test('G12 fractional PCS, invalid price, zero stock and negative stock are not accepted as ready',()=>{
  const d=editor();d.rows[0].quantity='0.5';d.rows[0].price='';
  const result=assessHeldCartRestore(parseHeldCartEditor(d),shopA,[product({availableBaseUnits:0})]);
  assert.ok(result.issues.some(x=>x.code==='QUANTITY_INVALID'));
  const price=assessHeldCartRestore(parseHeldCartEditor({...editor(),rows:[{...editor().rows[0],price:''}]}),shopA,[product()]);
  assert.ok(price.issues.some(x=>x.code==='PRICE_REVALIDATION'));
  assert.ok(codes(editor(),[product({availableBaseUnits:0})]).includes('STOCK_SHORTAGE'));
  assert.ok(codes(editor(),[product({availableBaseUnits:-1})]).includes('STOCK_SHORTAGE'));
});

test('G12 measured unit uses canonical existing conversion, never guessing PCS',()=>{
  const d=editor();d.rows[0].quantity='0.5';
  const okay=assessHeldCartRestore(parseHeldCartEditor(d),shopA,[product({unitCode:'KG',availableBaseUnits:500})]);
  assert.ok(!okay.issues.some(x=>x.code==='STOCK_SHORTAGE'||x.code==='QUANTITY_INVALID'));
  const tooMany=assessHeldCartRestore(parseHeldCartEditor(d),shopA,[product({unitCode:'KG',availableBaseUnits:499})]);
  assert.ok(tooMany.issues.some(x=>x.code==='STOCK_SHORTAGE'));
});

test('G12 unsaved partial editor is valid draft, but manual line requires explicit review',()=>{
  const d={...editor(),rows:[{id:rowId,description:'Custom item',quantity:'1',price:''}]};
  const result=assessHeldCartRestore(parseHeldCartEditor(d),shopA,[]);
  assert.ok(result.issues.some(x=>x.code==='MANUAL_LINE_REVIEW'));
  assert.equal(result.postingAllowed,false);
});

test('G12 resume always demands customer and server-authenticated quote recheck',()=>{
  const d=editor();d.customer={name:'Local user',phone:'01700000000',address:''};
  const result=assessHeldCartRestore(parseHeldCartEditor(d),shopA,[product()]);
  assert.ok(result.issues.some(x=>x.code==='CUSTOMER_RECHECK'));
  assert.ok(result.issues.some(x=>x.code==='CHECKOUT_SERVER_QUOTE_REQUIRED'));
});
