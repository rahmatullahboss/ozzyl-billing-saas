import test from 'node:test';
import assert from 'node:assert/strict';
import {
  couponLinesFromCanonicalCheckout,CouponCanonicalMoneyError
} from '../src/commerce/mus-g11-coupon-canonical-lines.js';

const piece='11111111-1111-4111-8111-111111111111';
const box='22222222-2222-4222-8222-222222222222';
const carton='33333333-3333-4333-8333-333333333333';
const strip='44444444-4444-4444-8444-444444444444';
const kilo='55555555-5555-4555-8555-555555555555';

test('MUS-G11 coupon prices Piece/Box/Carton/Strip/KG at exact canonical minor amounts',()=>{
  const resolved=[piece,box,carton,strip,kilo].map(productId=>({productId}));
  const priced=[{lineTotalMinor:125},{lineTotalMinor:2500},
    {lineTotalMinor:12000},{lineTotalMinor:499},{lineTotalMinor:3300}];
  const result=couponLinesFromCanonicalCheckout(resolved,priced,18424);
  assert.deepEqual(result,[
    {productId:piece,lineTotalMinor:'125'},
    {productId:box,lineTotalMinor:'2500'},
    {productId:carton,lineTotalMinor:'12000'},
    {productId:strip,lineTotalMinor:'499'},
    {productId:kilo,lineTotalMinor:'3300'}
  ]);
  assert.equal(result.reduce((sum,x)=>sum+BigInt(x.lineTotalMinor),0n),18424n);
});

test('MUS-G11 expanded mixed bundles use real canonical components, not buyer placeholders',()=>{
  // Browser supplied one bundle placeholder. A00 expandMixedBundleCheckoutTx
  // has verified recipe, component identity, version, stock and price.
  const effective=[{productId:box},{productId:strip},{productId:piece}];
  const priced=[{lineTotalMinor:7500},{lineTotalMinor:4000},{lineTotalMinor:150}];
  const result=couponLinesFromCanonicalCheckout(effective,priced,11650);
  assert.deepEqual(result.map(x=>x.productId),[box,strip,piece]);
  assert.equal(result.reduce((s,x)=>s+BigInt(x.lineTotalMinor),0n),11650n);
});

test('MUS-G11 strict coupling fails closed against missing, reordered or forged money evidence',()=>{
  const check=(lines:ReadonlyArray<{productId?:string|null}>,
    money:ReadonlyArray<{lineTotalMinor:number}>,subtotal:number)=>
    couponLinesFromCanonicalCheckout(lines,money,subtotal);
  assert.throws(()=>check([{productId:box}],[{lineTotalMinor:100}],101),
    (e:unknown)=>e instanceof CouponCanonicalMoneyError&&e.code==='G11_CANONICAL_COUPON_TOTAL_MISMATCH');
  assert.throws(()=>check([{productId:box},{productId:strip}],[{lineTotalMinor:100}],100),
    /G11_CANONICAL_COUPON_LINES_INVALID/);
  assert.throws(()=>check([{productId:'not-product-uuid'}],[{lineTotalMinor:100}],100),
    /G11_CANONICAL_COUPON_LINE_INVALID/);
  assert.throws(()=>check([{productId:null}],[{lineTotalMinor:0.5}],0),
    /G11_CANONICAL_COUPON_LINE_INVALID/);
  assert.throws(()=>check([{productId:null}],[{lineTotalMinor:-1}],0),
    /G11_CANONICAL_COUPON_LINE_INVALID/);
  assert.throws(()=>check([{productId:null}],[{lineTotalMinor:Number.MAX_SAFE_INTEGER}],Number.MAX_SAFE_INTEGER+1),
    /G11_CANONICAL_COUPON_LINES_INVALID/);
});

test('MUS-G11 multiple same-product components preserve exact per-row amounts',()=>{
  const result=couponLinesFromCanonicalCheckout(
    [{productId:piece},{productId:piece},{productId:null}],
    [{lineTotalMinor:250},{lineTotalMinor:350},{lineTotalMinor:40}],640);
  assert.deepEqual(result.map(x=>x.lineTotalMinor),['250','350','40']);
});
