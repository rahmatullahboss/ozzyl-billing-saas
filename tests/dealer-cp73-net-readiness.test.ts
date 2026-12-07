import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listNetCommissionReadiness} from '../src/dealer/net-commission-readiness-repository.js';
import {loadNetCommissionReadiness} from '../web/platform-dealers/net-commission-readiness-api.js';
import type {ControlTx} from '../src/dealer/dealer-repository.js';

const receipt='11111111-1111-4111-8111-111111111111';
const allocation='22222222-2222-4222-8222-222222222222';
const shop='33333333-3333-4333-8333-333333333333';
const dealer='44444444-4444-4444-8444-444444444444';
const preview='55555555-5555-4555-8555-555555555555';
const activation='66666666-6666-4666-8666-666666666666';
const row={
 receipt_id:receipt,allocation_candidate_id:allocation,
 activation_id:activation,shop_id:shop,preview_id:preview,dealer_id:dealer,
 gross_minor:'12345',refunded_minor:'8000',
 verified_settled_at:new Date('2026-11-09T12:00:00.000Z'),
 attribution_at_settlement:true,commission_rate_bps:5000
};
const reply=(status:number,x:unknown)=>new Response(JSON.stringify(x),{status,headers:{'content-type':'application/json'}});
async function withFetch<T>(fn:(url:string,init:RequestInit)=>Promise<Response>,task:()=>Promise<T>){
 const original=globalThis.fetch;
 globalThis.fetch=async(u,init)=>fn(String(u),init??{});
 try{return await task();}finally{globalThis.fetch=original;}
}
function fakeTx(rows:Record<string,unknown>[],observe?:(sql:string,params:unknown[])=>void){
 return {query:async(sql:string,params:unknown[])=>{
   observe?.(sql,params);
   return {rows,rowCount:rows.length};
 }} as unknown as ControlTx;
}
const expectedRow={
 receiptId:receipt,allocationCandidateId:allocation,activationId:activation,
 shopId:shop,previewId:preview,dealerId:dealer,
 grossMinor:'12345',refundedMinor:'8000',netMinor:'4345',
 provisionalHalfFloorMinor:'2172',fractionalPaisaBps:5000,
 commissionRateBps:5000,provisionalCommissionFloorMinor:'2172',commissionFractionalBps:5000,
 settledAt:'2026-11-09T12:00:00.000Z',
 attributionAtSettlementMatches:true,refundReviewRequired:true,
 sourceStatus:'OWNER_REVIEWED_STATEMENT_ONLY',
 externalProviderApiVerified:false,earningPosted:false,payoutAuthorized:false
};
const page={items:[expectedRow],hasNext:false,nextCursor:null,
 sourceStatus:'OWNER_REVIEWED_STATEMENT_ONLY',
 externalProviderApiVerified:false,earningPosted:false,payoutAuthorized:false,
 roundingPolicyApproved:false,refundDecisionApproved:false};

test('CP73 SQL reads CP68 posted receipt, CP69 refund and CP66 attribution at SETTLEMENT time only',async()=>{
 let seen=0;
 const result=await listNetCommissionReadiness(fakeTx([row],(sql,params)=>{
   seen++;
   assert.match(sql,/SELECT r\.id AS receipt_id/);
   assert.match(sql,/saas_manual_collection_receipts/);
   assert.match(sql,/saas_manual_receipt_refunds/);
   assert.match(sql,/saas_subscription_entitlement_activations/);
   assert.match(sql,/dealer_commission_eligibility_previews/);
   assert.match(sql,/x\.effective_from<=r\.verified_settled_at/);
   assert.match(sql,/c\.term_start<=r\.verified_settled_at/);
   assert.match(sql,/g\.effective_from<=r\.verified_settled_at/);
   assert.doesNotMatch(sql,/INSERT |UPDATE |DELETE |MERGE /i);
   assert.doesNotMatch(sql,/invoice_payments|refund_records|merchant_pos/i);
   assert.deepEqual(params,[null,21]);
 }),undefined,20);
 assert.equal(seen,1);
 assert.deepEqual(result.items,[expectedRow]);
 assert.equal(result.earningPosted,false);
 assert.equal(result.payoutAuthorized,false);
 assert.equal(result.externalProviderApiVerified,false);
 assert.equal(result.roundingPolicyApproved,false);
});
test('CP73 does not silently promote invalid attribution, missing preview or refund to earnings',async()=>{
 for(const patch of [
  {attribution_at_settlement:false},
  {preview_id:null,dealer_id:null,attribution_at_settlement:false},
  {activation_id:null,attribution_at_settlement:false},
  {refunded_minor:'12345'},
  {refunded_minor:'0'}
 ]){
  const result=await listNetCommissionReadiness(fakeTx([{...row,...patch}]),undefined,20);
  assert.equal(result.items[0].earningPosted,false);
  assert.equal(result.items[0].payoutAuthorized,false);
  if(patch.attribution_at_settlement===false)
    assert.equal(result.items[0].attributionAtSettlementMatches,false);
  assert.equal(result.items[0].netMinor,
    (12345n-BigInt(patch.refunded_minor??'8000')).toString());
 }
});
test('CP73 SQL refuses bad or over-refunded source and non-boolean attribution',async()=>{
 for(const patch of [
  {gross_minor:'0'},{gross_minor:'12.34'},{refunded_minor:'12346'},
  {refunded_minor:'-4'},{refunded_minor:'abc'},
  {attribution_at_settlement:null}
 ])await assert.rejects(listNetCommissionReadiness(
   fakeTx([{...row,...patch}]),undefined,20),/CP73_/);
});
test('CP73 client is GET-only, cursor-bound, exact-money validated and clearly non-payable',async()=>{
 await withFetch(async(url,init)=>{
   assert.equal(url,'/api/platform/dealer-net-commission-readiness?limit=20');
   assert.equal(init.method,'GET');assert.equal(init.credentials,'same-origin');
   assert.equal(init.cache,'no-store');
   assert.equal(init.body,undefined);
   return reply(200,page);
 },async()=>assert.deepEqual(await loadNetCommissionReadiness(),page));
 await assert.rejects(loadNetCommissionReadiness('wrong-cursor'),/CP73 net source/);
 for(const variant of [
   {...page,externalProviderApiVerified:true},
   {...page,earningPosted:true},
   {...page,payoutAuthorized:true},
   {...page,roundingPolicyApproved:true},
   {...page,refundDecisionApproved:true},
   {...page,items:[{...expectedRow,netMinor:'4346'}]},
   {...page,items:[{...expectedRow,fractionalPaisaBps:0}]},
   {...page,items:[{...expectedRow,attributionAtSettlementMatches:'true'}]},
   {...page,items:[{...expectedRow,providerToken:'private'}]},
   {...page,items:[{...expectedRow,sourceStatus:'SETTLEMENT_VERIFIED'}]}
 ])await withFetch(async()=>reply(200,variant),
   async()=>assert.rejects(loadNetCommissionReadiness(),/CP73 net source/));
});

test('net readiness uses signed contract 35% rate and never fabricates payout',async()=>{
 const custom={...row,commission_rate_bps:3500};
 const result=await listNetCommissionReadiness(fakeTx([custom]),undefined,20);
 assert.equal(result.items[0].commissionRateBps,3500);
 assert.equal(result.items[0].provisionalCommissionFloorMinor,'1520');
 assert.equal(result.items[0].commissionFractionalBps,7500);
 assert.equal(result.items[0].provisionalHalfFloorMinor,'2172');
 assert.equal(result.earningPosted,false);
 assert.equal(result.payoutAuthorized,false);
 const client={...page,items:[{...expectedRow,
  commissionRateBps:3500,provisionalCommissionFloorMinor:'1520',commissionFractionalBps:7500}]};
 await withFetch(async()=>reply(200,client),async()=>assert.equal((await loadNetCommissionReadiness()).items[0].commissionRateBps,3500));
 await withFetch(async()=>reply(200,{...client,items:[{...client.items[0],commissionFractionalBps:0}]}),
  async()=>assert.rejects(loadNetCommissionReadiness(),/CP73 net source/));
});

test('CP73 unknown or disabled GET never calls a POST and never returns an earning',async()=>{
 await withFetch(async(url,init)=>{
   assert.equal(init.method,'GET');
   return reply(503,{error:'GATE_DISABLED'});
 },async()=>assert.rejects(loadNetCommissionReadiness(),/disabled/));
});
