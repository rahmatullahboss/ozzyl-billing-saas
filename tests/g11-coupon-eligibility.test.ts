import test from 'node:test';
import assert from 'node:assert/strict';
import {
  eligibleG11CouponMinor,G11_ALL_ITEMS_SCOPE,G11CouponScopeError,
  type G11CouponScope,type G11CouponEligibleLine
} from '../shared/g11-coupon-eligibility.js';
import {authoritativeG11EligibleSubtotalTx,readG11CouponScopeTx} from
  '../src/g11-coupon-eligibility-repository.js';
const productA='10000000-0000-4000-8000-000000000001';
const productB='10000000-0000-4000-8000-000000000002';
const categoryA='20000000-0000-4000-8000-000000000001';
const categoryB='20000000-0000-4000-8000-000000000002';
const shopA='30000000-0000-4000-8000-000000000001';
const shopB='30000000-0000-4000-8000-000000000002';
const at='2026-11-15T09:00:00.000Z';
const lines:G11CouponEligibleLine[]=[
  {productId:productA,categoryId:categoryA,lineTotalMinor:'101'},
  {productId:productB,categoryId:categoryB,lineTotalMinor:'999'},
  {productId:null,categoryId:null,lineTotalMinor:'300'}
];
const scope=(overrides:Partial<G11CouponScope>):G11CouponScope=>({
  ...G11_ALL_ITEMS_SCOPE,...overrides
});
const deny=(fn:()=>unknown,code:string)=>
  assert.throws(fn,error=>error instanceof G11CouponScopeError&&error.code===code);
test('G11 targeted coupon: exact integer poisha and unmapped service exclusions',()=>{
  assert.equal(eligibleG11CouponMinor(G11_ALL_ITEMS_SCOPE,lines,at),'1400');
  assert.equal(eligibleG11CouponMinor(scope({mode:'PRODUCT',productIds:[productA]}),lines,at),'101');
  assert.equal(eligibleG11CouponMinor(scope({mode:'CATEGORY',categoryIds:[categoryB]}),lines,at),'999');
  assert.equal(eligibleG11CouponMinor(scope({mode:'PRODUCT_OR_CATEGORY',
    productIds:[productA],categoryIds:[categoryB]}),lines,at),'1100');
  assert.equal(eligibleG11CouponMinor(scope({mode:'PRODUCT',productIds:[productB]}),lines,at),'999');
});
test('G11 seasonal windows: inclusive beginning and exclusive end',()=>{
  const offer=scope({mode:'CATEGORY',categoryIds:[categoryA],seasonCode:'EID_2026',
    seasonStartsAt:'2026-11-15T09:00:00.000Z',seasonEndsAt:'2026-11-16T09:00:00.000Z'});
  assert.equal(eligibleG11CouponMinor(offer,lines,at),'101');
  assert.equal(eligibleG11CouponMinor(offer,lines,'2026-11-15T08:59:59.999Z'),'0');
  assert.equal(eligibleG11CouponMinor(offer,lines,'2026-11-16T09:00:00.000Z'),'0');
});
test('G11 scope rejects unsafe integer, duplicate target, invalid season and category spoof',()=>{
  deny(()=>eligibleG11CouponMinor(scope({mode:'PRODUCT',productIds:[]}),lines,at),'G11_SCOPE_EMPTY');
  deny(()=>eligibleG11CouponMinor(scope({mode:'CATEGORY',categoryIds:[categoryA,categoryA]}),
    lines,at),'G11_SCOPE_INVALID_RULE');
  deny(()=>eligibleG11CouponMinor(scope({seasonCode:'EID_2026'}),lines,at),
    'G11_SCOPE_INVALID_SEASON');
  deny(()=>eligibleG11CouponMinor(scope({mode:'PRODUCT',productIds:[productA]}),
    [{productId:productA,categoryId:null,lineTotalMinor:'9007199254740992'}],at),
    'G11_SCOPE_INVALID_MONEY');
  deny(()=>eligibleG11CouponMinor(G11_ALL_ITEMS_SCOPE,
    [{productId:null,categoryId:null,lineTotalMinor:'-5'}],at),
    'G11_SCOPE_INVALID_MONEY');
});
test('G11 scoped PG quote resolves catalog category only within shop',async()=>{
  const calls:Array<{sql:string;args:unknown[]}>=[],tx={query:async(sql:string,args:unknown[])=>{
    calls.push({sql,args});
    return {rows:[{id:productA,active:true,category_id:categoryA},
      {id:productB,active:true,category_id:categoryB}],rowCount:2};
  }};
  const input=[{productId:productA,lineTotalMinor:'101'},
    {productId:productB,lineTotalMinor:'999'},{productId:null,lineTotalMinor:'300'}];
  const result=await authoritativeG11EligibleSubtotalTx(tx as never,shopA,
    scope({mode:'CATEGORY',categoryIds:[categoryA]}),input,'1400',at);
  assert.equal(result,'101');
  assert.deepEqual(calls[0].args,[shopA,[productA,productB]]);
  assert.match(calls[0].sql,/WHERE shop_id=\$1/);
  await assert.rejects(()=>authoritativeG11EligibleSubtotalTx(tx as never,
    shopB,scope({mode:'CATEGORY',categoryIds:[categoryA]}),input,'1399',at),
    error=>error instanceof G11CouponScopeError&&error.code==='G11_SCOPE_SUBTOTAL_MISMATCH');
});
test('G11 unknown/stale cross-shop product fails CLOSED',async()=>{
  const tx={query:async()=>({rows:[],rowCount:0})};
  await assert.rejects(()=>authoritativeG11EligibleSubtotalTx(tx as never,shopA,
    scope({mode:'PRODUCT',productIds:[productA]}),
    [{productId:productA,lineTotalMinor:'101'}],'101',at),
    error=>error instanceof G11CouponScopeError&&error.code==='G11_SCOPE_PRODUCT_UNAVAILABLE');
});
test('G11 old 065 all-items coupons require no unreserved sidecar',async()=>{
  const before=process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT;
  delete process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT;
  try{
    const tx={query:async()=>{throw new Error('Must not query pending SQL');}};
    assert.deepEqual(await readG11CouponScopeTx(tx as never,shopA,productA),
      G11_ALL_ITEMS_SCOPE);
  }finally{
    if(before===undefined)delete process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT;
    else process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT=before;
  }
});
