import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saasEntitlementInput} from '../src/dealer/saas-entitlement-schema.js';
import {getRefundReviewSnapshot} from '../web/platform-dealers/saas-entitlement-review.js';
import {
 loadEntitlementPrices,loadPostedEntitlements,activateEntitlement
} from '../web/platform-dealers/saas-entitlement-admin-api.js';

const receipt='11111111-1111-4111-8111-111111111111';
const price='22222222-2222-4222-8222-222222222222';
const shop='33333333-3333-4333-8333-333333333333';
const activation='44444444-4444-4444-8444-444444444444';
const input={receiptId:receipt,priceCertificateId:price,
  reason:'Independent verified SaaS price and full receipt reviewed',
  requestKey:'cp70_owner_priced_entitlement_12345'};
const success={activationId:activation,receiptId:receipt,
  priceCertificateId:price,shopId:shop,paidPriceMinor:'12345',
  oldUntil:'2026-11-19T12:00:00Z',newUntil:'2026-11-30T18:00:00Z',
  subscriptionFrom:'2026-11-01',subscriptionTo:'2026-12-01',
  status:'OWNER_APPROVED_SAAS_ENTITLEMENT',subscriptionExtended:true,
  externalProviderApiVerified:false,dealerCommissionPosted:false,
  payoutAuthorized:false};
const reply=(status:number,value:unknown)=>new Response(JSON.stringify(value),
  {status,headers:{'content-type':'application/json'}});
async function mocked<T>(handle:(url:string,init:RequestInit)=>Promise<Response>,
  task:()=>Promise<T>):Promise<T>{
 const old=globalThis.fetch;
 globalThis.fetch=async(url,init)=>handle(String(url),init??{});
 try{return await task();}finally{globalThis.fetch=old;}
}
test('strict entitlement input never accepts amount, Shop, expiry, price or trial override',()=>{
 assert.equal(saasEntitlementInput.parse(input).receiptId,receipt);
 for(const v of [
  {shopId:shop},{paidPriceMinor:'1'},{newUntil:'2050-01-01T00:00:00Z'},
  {subscriptionMode:'ONGOING'},{extendDays:365},{payoutAuthorized:true},
  {refundIgnored:true},{dealerCommissionPosted:true}
 ])assert.equal(saasEntitlementInput.safeParse({...input,...v}).success,false);
});
test('Owner price list exposes exact period and amount, not private reference or earnings',async()=>{
 const row={id:price,receipt_id:receipt,shop_id:shop,price_minor:'12345',
   subscription_from:'2026-11-01',subscription_to:'2026-12-01',
   approved_at:'2026-11-09T10:00:00Z'};
 const page={items:[row],hasNext:false,nextCursor:null,
   ownerApprovedPriceOnly:true,externalProviderApiVerified:false};
 await mocked(async(url,init)=>{
   assert.equal(url,'/api/platform/saas-entitlement-charge-certificates?limit=20');
   assert.equal(init.credentials,'same-origin');return reply(200,page);
 },async()=>assert.equal((await loadEntitlementPrices()).items.length,1));
 for(const v of [
  {...page,externalProviderApiVerified:true},
  {...page,items:[{...row,price_policy_reference:'secret'}]},
  {...page,items:[{...row,price_minor:'0'}]},
  {...page,items:[{...row,subscription_to:'2026-10-01'}]}
 ])await mocked(async()=>reply(200,v),
   async()=>assert.rejects(loadEntitlementPrices(),/যাচাই হয়নি/));
});
test('owner price entitlement activation posts only approved source IDs and exact retry key',async()=>{
 await mocked(async(url,init)=>{
   assert.equal(url,'/api/platform/saas-entitlements');
   assert.equal(init.method,'POST');assert.equal(init.credentials,'same-origin');
   assert.equal(init.cache,'no-store');
   assert.deepEqual(JSON.parse(String(init.body)),input);
   return reply(201,success);
 },async()=>{
   const result=await activateEntitlement(input);
   assert.equal(result.subscriptionExtended,true);
   assert.equal(result.dealerCommissionPosted,false);
 });
});
test('fake provider verified, payout, Dealer earning, wrong expiry and hidden money fields rejected',async()=>{
 for(const v of [
   {...success,subscriptionExtended:false},
   {...success,externalProviderApiVerified:true},
   {...success,dealerCommissionPosted:true},
   {...success,payoutAuthorized:true},
   {...success,paidPriceMinor:'0'},
   {...success,newUntil:'2026-11-01T00:00:00Z'},
   {...success,shopId:receipt.slice(0,-2)},
   {...success,merchantPOSPayment:'secret'}
 ])await mocked(async()=>reply(201,v),
   async()=>assert.rejects(activateEntitlement(input),/যাচাই হয়নি/));
});
test('history flags later refunds for human review without asserting automatic suspension',async()=>{
 const row={id:activation,receipt_id:receipt,price_certificate_id:price,
   shop_id:shop,paid_price_minor:'12345',subscription_from:'2026-11-01',
   subscription_to:'2026-12-01',old_until:'2026-11-19T12:00:00Z',
   new_until:'2026-11-30T18:00:00Z',refunded_minor:'8000',
   review_status:'REFUND_REVIEW_REQUIRED',created_at:'2026-11-09T13:00:00Z'};
 const page={items:[row],hasNext:false,nextCursor:null,
   externalProviderApiVerified:false,dealerCommissionPosted:false,
   payoutAuthorized:false,refundPolicyRequiresSeparateApproval:true};
 await mocked(async(url)=>{
  assert.equal(url,'/api/platform/saas-entitlements?limit=20');
  return reply(200,page);
 },async()=>assert.equal((await loadPostedEntitlements()).items[0].review_status,
   'REFUND_REVIEW_REQUIRED'));
 for(const v of [
  {...page,items:[{...row,review_status:'UNREFUNDED'}]},
  {...page,items:[{...row,refunded_minor:'12346'}]},
  {...page,items:[{...row,merchantPhone:'private'}]},
  {...page,refundPolicyRequiresSeparateApproval:false},
  {...page,dealerCommissionPosted:true}
 ])await mocked(async()=>reply(200,v),
  async()=>assert.rejects(loadPostedEntitlements(),/যাচাই হয়নি/));
});

test('CP71 strict cursor pagination retrieves later approved prices without exposing private data',async()=>{
 const secondId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeef';
 const rows=[
  {id:price,receipt_id:receipt,shop_id:shop,price_minor:'12345',
   subscription_from:'2026-11-01',subscription_to:'2026-12-01',
   approved_at:'2026-11-09T10:00:00Z'},
  {id:secondId,receipt_id:'ffffffff-ffff-4fff-8fff-ffffffffffff',
   shop_id:shop,price_minor:'23456',
   subscription_from:'2026-12-01',subscription_to:'2027-01-01',
   approved_at:'2026-11-09T11:00:00Z'}
 ];
 const calls:string[]=[];
 await mocked(async(url)=>{
  calls.push(url);
  const isSecond=url.includes('cursor='+price);
  return reply(200,{items:[rows[isSecond?1:0]],
   hasNext:!isSecond,nextCursor:isSecond?null:price,
   ownerApprovedPriceOnly:true,externalProviderApiVerified:false});
 },async()=>{
  const first=await loadEntitlementPrices();
  assert.equal(first.nextCursor,price);
  const second=await loadEntitlementPrices(first.nextCursor!);
  assert.equal(second.items[0].price_minor,'23456');
  assert.equal(second.hasNext,false);
 });
 assert.deepEqual(calls,[
  '/api/platform/saas-entitlement-charge-certificates?limit=20',
  '/api/platform/saas-entitlement-charge-certificates?limit=20&cursor='+price
 ]);
 await assert.rejects(loadEntitlementPrices('not-a-valid-uuid'),/যাচাই হয়নি/);
});

test('CP71 history can read later refund review pages with bounded server cursors',async()=>{
 const secondId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaf';
 const first={
  id:activation,receipt_id:receipt,price_certificate_id:price,shop_id:shop,
  paid_price_minor:'12345',subscription_from:'2026-11-01',
  subscription_to:'2026-12-01',old_until:'2026-11-19T12:00:00Z',
  new_until:'2026-11-30T18:00:00Z',refunded_minor:'0',
  review_status:'UNREFUNDED',created_at:'2026-11-09T13:00:00Z'
 };
 const second={...first,id:secondId,refunded_minor:'8000',
  review_status:'REFUND_REVIEW_REQUIRED'};
 await mocked(async(url)=>{
  const isSecond=url.includes('cursor='+activation);
  return reply(200,{items:[isSecond?second:first],hasNext:!isSecond,
    nextCursor:isSecond?null:activation,externalProviderApiVerified:false,
    dealerCommissionPosted:false,payoutAuthorized:false,
    refundPolicyRequiresSeparateApproval:true});
 },async()=>{
  const firstPage=await loadPostedEntitlements();
  assert.equal(firstPage.nextCursor,activation);
  const secondPage=await loadPostedEntitlements(firstPage.nextCursor!);
  assert.equal(secondPage.items[0].id,secondId);
  assert.equal(secondPage.items[0].review_status,'REFUND_REVIEW_REQUIRED');
 });
 await assert.rejects(loadPostedEntitlements('bad-cursor'),/যাচাই হয়নি/);
});

test('CP72 refund-only triage computes exact integer net and never marks dealer payable',()=>{
 const base={
   id:activation,receipt_id:receipt,price_certificate_id:price,
   shop_id:shop,paid_price_minor:'12345',subscription_from:'2026-11-01',
   subscription_to:'2026-12-01',old_until:'2026-11-19T12:00:00Z',
   new_until:'2026-11-30T18:00:00Z',refunded_minor:'8000',
   review_status:'REFUND_REVIEW_REQUIRED' as const,created_at:'2026-11-09T13:00:00Z'
 };
 const clean={...base,id:'55555555-5555-4555-8555-555555555555',
   refunded_minor:'0',review_status:'UNREFUNDED' as const};
 const all=getRefundReviewSnapshot([base,clean,base],false);
 assert.equal(all.loadedCount,2);
 assert.equal(all.reviewCount,1);
 assert.equal(all.refundedMinor,'8000');
 assert.equal(all.remainingMinor,'4345');
 assert.equal(all.rows.length,2);
 const only=getRefundReviewSnapshot([base,clean,base],true);
 assert.deepEqual(only.rows.map(r=>r.id),[activation]);
 assert.equal(Object.hasOwn(only,'dealerCommissionPosted'),false);
 assert.equal(Object.hasOwn(only,'payoutAuthorized'),false);
});
test('CP72 refund review fails closed for over-refund, inconsistent status and corrupt amounts',()=>{
 const row={
   id:activation,receipt_id:receipt,price_certificate_id:price,
   shop_id:shop,paid_price_minor:'12345',subscription_from:'2026-11-01',
   subscription_to:'2026-12-01',old_until:'2026-11-19T12:00:00Z',
   new_until:'2026-11-30T18:00:00Z',refunded_minor:'8000',
   review_status:'REFUND_REVIEW_REQUIRED' as const,created_at:'2026-11-09T13:00:00Z'
 };
 for(const patch of [
   {refunded_minor:'12346'},
   {refunded_minor:'-1'},
   {paid_price_minor:'0'},
   {paid_price_minor:'12.34'},
   {refunded_minor:'0',review_status:'REFUND_REVIEW_REQUIRED' as const},
   {refunded_minor:'8000',review_status:'UNREFUNDED' as const}
 ])assert.throws(()=>getRefundReviewSnapshot([{...row,...patch}],true),
   /Refund review/);
});
