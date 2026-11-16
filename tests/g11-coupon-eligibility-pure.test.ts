import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 eligibleG11CouponMinor,G11_ALL_ITEMS_SCOPE,G11CouponScopeError,
 type G11CouponScope,type G11CouponEligibleLine
} from '../shared/g11-coupon-eligibility.js';
const pa='10000000-0000-4000-8000-000000000001';
const pb='10000000-0000-4000-8000-000000000002';
const ca='20000000-0000-4000-8000-000000000001';
const cb='20000000-0000-4000-8000-000000000002';
const at='2026-11-16T09:00:00.000Z';
const lines:G11CouponEligibleLine[]=[
 {productId:pa,categoryId:ca,lineTotalMinor:'101'},
 {productId:pb,categoryId:cb,lineTotalMinor:'999'},
 {productId:null,categoryId:null,lineTotalMinor:'300'}
];
const scope=(overrides:Partial<G11CouponScope>):G11CouponScope=>({...G11_ALL_ITEMS_SCOPE,...overrides});
const code=(fn:()=>unknown,expected:string)=>
 assert.throws(fn,error=>error instanceof G11CouponScopeError&&error.code===expected);

test('all lines and product/category targeted totals keep integer poisha',()=>{
 assert.equal(eligibleG11CouponMinor(G11_ALL_ITEMS_SCOPE,lines,at),'1400');
 assert.equal(eligibleG11CouponMinor(scope({mode:'PRODUCT',productIds:[pa]}),lines,at),'101');
 assert.equal(eligibleG11CouponMinor(scope({mode:'CATEGORY',categoryIds:[cb]}),lines,at),'999');
});

test('product OR category counts each matching invoice line exactly once',()=>{
 assert.equal(eligibleG11CouponMinor(scope({
  mode:'PRODUCT_OR_CATEGORY',productIds:[pa],categoryIds:[ca,cb]
 }),lines,at),'1100');
});

test('season starts inclusive and expires exclusive in UTC',()=>{
 const seasonal=scope({
  seasonCode:'EID_26',seasonStartsAt:'2026-11-16T09:00:00Z',
  seasonEndsAt:'2026-11-17T09:00:00Z'
 });
 assert.equal(eligibleG11CouponMinor(seasonal,lines,'2026-11-16T08:59:59Z'),'0');
 assert.equal(eligibleG11CouponMinor(seasonal,lines,'2026-11-16T09:00:00Z'),'1400');
 assert.equal(eligibleG11CouponMinor(seasonal,lines,'2026-11-17T09:00:00Z'),'0');
});

test('invalid target rules and malformed season fail closed',()=>{
 code(()=>eligibleG11CouponMinor(scope({mode:'PRODUCT',productIds:[]}),lines,at),'G11_SCOPE_EMPTY');
 code(()=>eligibleG11CouponMinor(scope({mode:'ALL',productIds:[pa]}),lines,at),'G11_SCOPE_INVALID_RULE');
 code(()=>eligibleG11CouponMinor(scope({mode:'PRODUCT',productIds:[pa,pa]}),lines,at),'G11_SCOPE_INVALID_RULE');
 code(()=>eligibleG11CouponMinor(scope({
  seasonCode:'EID',seasonStartsAt:'2026-11-17T09:00:00Z',
  seasonEndsAt:'2026-11-16T09:00:00Z'
 }),lines,at),'G11_SCOPE_INVALID_SEASON');
});

test('invalid money, overflow, forged identity and unbounded line count reject',()=>{
 code(()=>eligibleG11CouponMinor(G11_ALL_ITEMS_SCOPE,[
  {productId:pa,categoryId:ca,lineTotalMinor:'1.25'}],at),'G11_SCOPE_INVALID_MONEY');
 code(()=>eligibleG11CouponMinor(G11_ALL_ITEMS_SCOPE,[
  {productId:pa,categoryId:ca,lineTotalMinor:String(Number.MAX_SAFE_INTEGER)},
  {productId:pb,categoryId:cb,lineTotalMinor:'1'}
 ],at),'G11_SCOPE_INVALID_MONEY');
 code(()=>eligibleG11CouponMinor(G11_ALL_ITEMS_SCOPE,[
  {productId:'forged',categoryId:ca,lineTotalMinor:'1'}],at),'G11_SCOPE_INVALID_LINE');
 code(()=>eligibleG11CouponMinor(G11_ALL_ITEMS_SCOPE,Array.from({length:81},()=>lines[0]),at),'G11_SCOPE_INVALID_RULE');
});
