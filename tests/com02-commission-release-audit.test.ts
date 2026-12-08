import test from'node:test';
import assert from'node:assert/strict';
import type pg from'pg';
import {listCommissionReleaseAudit}
 from'../src/dealer/commission-release-audit.js';

const receipt='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const allocation='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const shop='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const dealer='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const activation='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const preview='ffffffff-ffff-4fff-8fff-ffffffffffff';
function source(overrides:Record<string,unknown>={}){
 return{
  receipt_id:receipt,allocation_candidate_id:allocation,activation_id:activation,
  shop_id:shop,preview_id:preview,dealer_id:dealer,
  commission_rate_bps:5000,gross_minor:'10001',refunded_minor:'0',
  verified_settled_at:'2026-12-07T04:25:00.000Z',attribution_at_settlement:true,
  ...overrides
 };
}
function tx(rows:Record<string,unknown>[]){
 const queries:Array<{sql:string;params:unknown[]}>= [];
 return{
  queries,db:{
   query:async(sql:string,params:unknown[])=>{
    queries.push({sql,params});return{rows,rowCount:rows.length};
   }
  }as unknown as pg.PoolClient
 };
}
test('empty Finance queue has no payable money and stable paging',async()=>{
 const q=tx([]),result=await listCommissionReleaseAudit(q.db,undefined,20);
 assert.deepEqual(result.items,[]);
 assert.equal(result.eligibleForPosting,0);
 assert.equal(result.certifiedProviderSettlement,false);
 assert.equal(result.earningPosted,false);
 assert.equal(result.payoutAuthorized,false);
 assert.equal(result.hasNext,false);
 assert.equal(q.queries.length,1);
 assert.match(q.queries[0].sql,/SELECT r.id AS receipt_id/);
 assert.doesNotMatch(q.queries[0].sql,/INSERT|UPDATE|DELETE|invoice_payments/i);
});
test('original manually certified gross 50 percent is not a payable until external proof',async()=>{
 const q=tx([source()]),r=await listCommissionReleaseAudit(q.db,undefined,20);
 assert.equal(r.items.length,1);
 const item=r.items[0];
 assert.equal(item.netMinor,'10001');
 assert.equal(item.provisionalCommissionFloorMinor,'5000');
 assert.equal(item.fractionalPaisaBps,5000);
 assert.equal(item.disposition,'BLOCKED_NOT_EARNED');
 assert.deepEqual(item.blockers,[
  'PROVIDER_AUTHENTICATED_SETTLEMENT_MISSING',
  'APPROVED_SNAPSHOT_ROUNDING_AND_POLICY_MISSING'
 ]);
 assert.equal(r.blockingCounts.PROVIDER_AUTHENTICATED_SETTLEMENT_MISSING,1);
 assert.equal(r.eligibleForPosting,0);
 assert.equal(item.earningPosted,false);
 assert.equal(item.payoutAuthorized,false);
});
test('refund, missing approval/activation, invalid attribution and zero net all block release',async()=>{
 const q=tx([source({refunded_minor:'10001',activation_id:null,preview_id:null,
  dealer_id:null,commission_rate_bps:null,attribution_at_settlement:false})]);
 const result=await listCommissionReleaseAudit(q.db,undefined,20);
 const item=result.items[0];
 assert.equal(item.netMinor,'0');
 assert.equal(item.provisionalCommissionFloorMinor,null);
 assert.deepEqual(item.blockers,[
  'PROVIDER_AUTHENTICATED_SETTLEMENT_MISSING',
  'APPROVED_SNAPSHOT_ROUNDING_AND_POLICY_MISSING',
  'ACTIVATED_SUBSCRIPTION_MISSING',
  'SIGNED_ATTRIBUTION_MISSING',
  'SETTLEMENT_ATTRIBUTION_RECHECK_FAILED',
  'REFUND_REVIEW_AND_REVERSAL_REQUIRED',
  'NO_NET_RECEIVED_AFTER_REFUNDS'
 ]);
 assert.equal(item.earningPosted,false);
 assert.equal(result.blockingCounts.NO_NET_RECEIVED_AFTER_REFUNDS,1);
});
test('invalid source amount and over-refunded source fail closed',async()=>{
 for(const bad of [source({gross_minor:'-20'}),source({refunded_minor:'10002'}),
  source({attribution_at_settlement:null}),source({commission_rate_bps:10001})]){
  await assert.rejects(listCommissionReleaseAudit(tx([bad]).db,undefined,20));
 }
});
test('stable receipt UUID pagination remains purely a SELECT with limit+1',async()=>{
 const item1=source({receipt_id:receipt});
 const item2=source({receipt_id:'99999999-9999-4999-8999-999999999999'});
 const q=tx([item1,item2]);
 const result=await listCommissionReleaseAudit(q.db,undefined,1);
 assert.equal(result.items.length,1);
 assert.equal(result.hasNext,true);
 assert.equal(result.nextCursor,receipt);
 assert.deepEqual(q.queries[0].params,[null,2]);
 const zeroRate=await listCommissionReleaseAudit(tx([source({commission_rate_bps:0})]).db,undefined,10);
 assert.equal(zeroRate.items[0].commissionRateBps,0);
 assert.equal(zeroRate.items[0].payoutAuthorized,false);
});
