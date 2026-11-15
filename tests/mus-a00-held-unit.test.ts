import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHeldCartEditor,assessHeldCartRestore} from '../src/commerce/held-cart-contract.js';
import {buildTrackedDraft} from '../web/order-delivery-api.js';

const shop='11111111-1111-4111-8111-111111111111';
const product='22222222-2222-4222-8222-222222222222';
const unit='33333333-3333-4333-8333-333333333333';
const rowId='44444444-4444-4444-8444-444444444444';
const held={
  rows:[{id:rowId,description:'Soap',quantity:'2',price:'150.00',productId:product,
    sellingUnitId:unit,sellingPriceMode:'RETAIL' as const}],
  customer:{name:'Buyer',phone:'01712345678',address:''},
  discountMode:'NONE' as const,discountValue:'',method:'CASH' as const
};
const catalog={shopId:shop,id:product,active:true,unitCode:'PCS' as const,
  unitPriceMinor:1500,trackStock:true,availableBaseUnits:30};

test('MUS held selected unit survives exact DTO, never interpreted as legacy PCS',()=>{
  const parsed=parseHeldCartEditor(held);
  assert.equal(parsed.rows[0].sellingUnitId,unit);
  assert.equal(parsed.rows[0].sellingPriceMode,'RETAIL');
  const review=assessHeldCartRestore(parsed,shop,[catalog]);
  assert.equal(review.postingAllowed,false);
  assert.equal(review.requiresFreshCheckoutQuote,true);
  assert(review.issues.some(i=>i.code==='CHECKOUT_SERVER_QUOTE_REQUIRED'&&i.rowId===rowId));
  assert(!review.issues.some(i=>i.code==='PRICE_CHANGED'));
});

test('MUS Held Cart rejects arbitrary snapshot, tenant injection, or unlinked unit',()=>{
  assert.throws(()=>parseHeldCartEditor({...held,rows:[{...held.rows[0],baseStockUnits:'24'}]}));
  assert.throws(()=>parseHeldCartEditor({...held,rows:[{...held.rows[0],shopId:shop}]}));
  assert.throws(()=>parseHeldCartEditor({...held,rows:[{...held.rows[0],sellingUnitId:'not-a-uuid'}]}));
  assert(assessHeldCartRestore(parseHeldCartEditor(held),'99999999-9999-4999-8999-999999999999',
    [catalog]).issues.some(i=>i.code==='PRODUCT_UNAVAILABLE'));
});

test('MUS advanced credit draft keeps unit identity and price mode; no client conversion',()=>{
  const draft=buildTrackedDraft({
    customerName:'Buyer',customerPhone:'01712345678',customerAddress:'',
    lines:[{description:'Soap',quantity:'2',unitPriceMinor:13000,productId:product,
      sellingUnitId:unit,sellingPriceMode:'RETAIL',requiresDelivery:true}],
    payment:'NONE',partialMinor:0,method:'CASH',delivery:'TAKE_NOW',
    expectedDate:'',paymentDueDate:'',deliveryNote:'',totalMinor:26000
  },'2026-11-15');
  assert.equal(draft.lines[0].sellingUnitId,unit);
  assert.equal(draft.lines[0].sellingPriceMode,'RETAIL');
  assert(!('sellingFactor' in draft.lines[0]));
  assert.deepEqual(draft.initialPayments,[]);
});
