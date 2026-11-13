import assert from 'node:assert/strict';
import {test} from 'node:test';
import {G11TestAdapter} from '../shared/g11-campaign-operations.js';
import {G11SyntheticQueue} from '../shared/g11-synthetic-queue.js';
import type {G11AudienceProof} from '../shared/g11-campaign-operations.js';
import type {MarketingConsentView} from '../shared/marketing-consent-contract.js';

const consent:MarketingConsentView={channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
  eligible:true,status:'OPTED_IN',revision:'1',lastChangedAt:'2026-11-13T00:00:00Z',
  lastSource:'VERIFIED_CUSTOMER_ACTION',lastDecision:'OPT_IN',lastActorKind:'VERIFIED_CUSTOMER',
  noticeVersion:'v1',noticeText:'test'};
const proof=(shop='s1'):G11AudienceProof=>({
  shopId:shop,customerShopId:shop,customerActive:true,
  channel:'SMS',channelVerified:true,customerIdentityVerified:true,
  permanentStop:false,consent
});
const job=(n:number,over:Record<string,unknown>={})=>({
  id:'TEST_delivery'+n+'ABCDEFGHI',shopId:'s1',
  campaignId:'TEST_campaign01',customerId:'c'+n,channel:'SMS' as const,
  recipientRef:'TEST_recipient'+n,templateId:'TEST_template1',
  proof:proof(),scheduledStart:'2026-11-13T00:00:00Z',
  scheduledEnd:'2026-11-18T00:00:00Z',
  unitCostMinor:'50',budgetMinor:'100',language:'bn' as const,...over
});
test('Synthetic queue never exists in production mode or without explicit test enable',()=>{
  assert.throws(()=>new G11SyntheticQueue(new G11TestAdapter(true),false),/DISABLED/);
});
test('Queue requires test-only contact and campaign refs',()=>{
  const q=new G11SyntheticQueue(new G11TestAdapter(true),true);
  assert.throws(()=>q.enqueue(job(1,{recipientRef:'01700000000'})),/PROOF_REQUIRED/);
});
test('Can reserve exact poisha for only two jobs under budget 100',()=>{
  const q=new G11SyntheticQueue(new G11TestAdapter(true),true);
  assert.equal(q.enqueue(job(1)).state,'QUEUED');
  assert.equal(q.enqueue(job(2)).state,'QUEUED');
  assert.equal(q.enqueue(job(3)).state,'SUPPRESSED');
});
test('Same request key is idempotent, conflicting job payload rejected',()=>{
  const q=new G11SyntheticQueue(new G11TestAdapter(true),true);
  assert.equal(q.enqueue(job(1)).state,'QUEUED');
  assert.equal(q.enqueue(job(1)).state,'QUEUED');
  assert.throws(()=>q.enqueue(job(1,{customerId:'other'})),/IDEMPOTENCY_CONFLICT/);
});
test('Global kill switch and future schedule block delivery',async()=>{
  const q=new G11SyntheticQueue(new G11TestAdapter(true),true);
  q.enqueue(job(1));
  assert.equal((await q.dispatch(job(1).id,'2026-11-14T00:00:00Z',proof())).state,'NO_ACTION');
  q.enableSyntheticDispatch();
  assert.equal((await q.dispatch(job(1).id,'2026-11-12T00:00:00Z',proof())).state,'NO_ACTION');
});
test('STOP received after queuing always suppresses before test dispatch',async()=>{
  const q=new G11SyntheticQueue(new G11TestAdapter(true),true);
  q.enqueue(job(1));q.stop('s1','c1','SMS');q.enableSyntheticDispatch();
  const result=await q.dispatch(job(1).id,'2026-11-14T00:00:00Z',proof());
  assert.equal(result.state,'SUPPRESSED');assert.equal(result.sends,0);
});
test('Consent revoked after queueing prevents any test provider call',async()=>{
  const q=new G11SyntheticQueue(new G11TestAdapter(true),true);
  q.enqueue(job(1));q.enableSyntheticDispatch();
  const result=await q.dispatch(job(1).id,'2026-11-14T00:00:00Z',{
    ...proof(),consent:{...consent,eligible:false,lastDecision:'REVOKE',status:'REVOKED'}
  });
  assert.equal(result.state,'SUPPRESSED');assert.equal(result.sends,0);
});
test('Parallel duplicate dispatch sends synthetic receipt at most once',async()=>{
  const q=new G11SyntheticQueue(new G11TestAdapter(true),true);
  q.enqueue(job(1));q.enableSyntheticDispatch();
  const results=await Promise.all(Array.from({length:20},()=>
    q.dispatch(job(1).id,'2026-11-14T00:00:00Z',proof())));
  assert.equal(results.every(x=>x.state==='TEST_ACCEPTED'),true);
  assert.equal(results.every(x=>x.sends===1&&x.testOnly),true);
  assert.equal((await q.dispatch(job(1).id,'2026-11-15T00:00:00Z',proof())).state,
    'TEST_ACCEPTED');
});
test('Provider failure never becomes DELIVERED or affects unrelated queue/POS',async()=>{
  const failedKey=job(1).id.slice(5);
  const q=new G11SyntheticQueue(new G11TestAdapter(true,new Set([failedKey])),true);
  q.enqueue(job(1));q.enqueue(job(2));q.enableSyntheticDispatch();
  const a=await q.dispatch(job(1).id,'2026-11-14T00:00:00Z',proof());
  const b=await q.dispatch(job(2).id,'2026-11-14T00:00:00Z',proof());
  assert.equal(a.state,'FAILED');assert.equal(a.sends,0);
  assert.equal(b.state,'TEST_ACCEPTED');assert.equal(b.sends,1);
});
test('Foreign-shop proof cannot queue or dispatch',async()=>{
  const q=new G11SyntheticQueue(new G11TestAdapter(true),true);
  assert.equal(q.enqueue(job(1,{proof:proof('s2')})).state,'SUPPRESSED');
  q.enqueue(job(2));q.enableSyntheticDispatch();
  assert.equal((await q.dispatch(job(2).id,'2026-11-14T00:00:00Z',
    proof('s2'))).state,'SUPPRESSED');
});
