import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHmac} from 'node:crypto';
import {
  assessG11Recipient,remainingG11Budget,isG11Due,isG11Stop,
  verifyG11Webhook,G11TestAdapter,G11DisabledProviderAdapter,
  summarizeG11DeliveryEvidence,campaignPoisha
} from '../shared/g11-campaign-operations.js';
import type {MarketingConsentView} from '../shared/marketing-consent-contract.js';

const goodConsent:MarketingConsentView={
  channel:'SMS',purpose:'PROMOTIONAL_OFFERS',eligible:true,status:'OPTED_IN',
  revision:'1',lastChangedAt:'2026-11-13T04:00:00Z',
  lastSource:'VERIFIED_CUSTOMER_ACTION',lastDecision:'OPT_IN',
  lastActorKind:'VERIFIED_CUSTOMER',noticeVersion:'v1',noticeText:'test'
};
const evidence=()=>({
  shopId:'shop-a',customerShopId:'shop-a',customerActive:true,
  channel:'SMS' as const,channelVerified:true,customerIdentityVerified:true,
  permanentStop:false,consent:goodConsent
});
test('verified customer and channel event can be eligible without revealing a phone',()=>{
  assert.deepEqual(assessG11Recipient(evidence()),{allowed:true,reason:null});
});
test('cross-shop recipient is never eligible',()=>{
  assert.equal(assessG11Recipient({...evidence(),customerShopId:'shop-b'}).reason,'SHOP_MISMATCH');
});
test('historical customer phone alone cannot grant marketing permission',()=>{
  assert.equal(assessG11Recipient({...evidence(),consent:null}).reason,'MISSING_CONSENT');
  assert.equal(assessG11Recipient({...evidence(),channelVerified:false}).reason,'UNVERIFIED_CHANNEL');
  assert.equal(assessG11Recipient({...evidence(),customerIdentityVerified:false}).reason,'UNVERIFIED_CUSTOMER');
});
test('owner-recorded consent is not self-verified opt-in',()=>{
  assert.equal(assessG11Recipient({...evidence(),consent:{...goodConsent,
    lastActorKind:'SHOP_OWNER',lastSource:'OWNER_RECORDED_AFFIRMATION'}}).allowed,false);
});
test('STOP, revoke and archived customers suppress regardless of other evidence',()=>{
  assert.equal(assessG11Recipient({...evidence(),permanentStop:true}).reason,'STOP');
  assert.equal(assessG11Recipient({...evidence(),customerActive:false}).reason,'CUSTOMER_INACTIVE');
  assert.equal(assessG11Recipient({...evidence(),consent:{...goodConsent,eligible:false,
    status:'REVOKED',lastDecision:'REVOKE'}}).reason,'MISSING_CONSENT');
});
test('wrong channel consent cannot authorize WhatsApp',()=>{
  assert.equal(assessG11Recipient({...evidence(),channel:'WHATSAPP'}).reason,'MISSING_CONSENT');
});
test('exact poisha budget cap and kill switch',()=>{
  assert.deepEqual(remainingG11Budget({
    budgetMinor:'100',reservedMinor:'40',spentMinor:'30',
    nextUnitCostMinor:'30',killSwitch:false
  }),{canReserve:true,remainingMinor:'30',reason:null});
  assert.equal(remainingG11Budget({budgetMinor:'100',reservedMinor:'40',spentMinor:'30',
    nextUnitCostMinor:'31',killSwitch:false}).reason,'BUDGET_EXCEEDED');
  assert.equal(remainingG11Budget({budgetMinor:'100',reservedMinor:'0',spentMinor:'0',
    nextUnitCostMinor:'1',killSwitch:true}).reason,'GLOBAL_KILL_SWITCH');
});
test('rejects floats/negative/overflow, unverified zero-cost quote and corrupt reservations',()=>{
  for(const raw of ['1.1','-1','9007199254740992','01'])assert.throws(()=>campaignPoisha(raw));
  assert.throws(()=>remainingG11Budget({budgetMinor:'5',reservedMinor:'4',spentMinor:'2',
    nextUnitCostMinor:'1',killSwitch:false}),/BUDGET_INTEGRITY/);
  assert.throws(()=>remainingG11Budget({budgetMinor:'5',reservedMinor:'0',spentMinor:'0',
    nextUnitCostMinor:'0',killSwitch:false}),/PROVIDER_COST_UNVERIFIED/);
});
test('schedule respects start inclusive, end exclusive',()=>{
  assert.equal(isG11Due('2026-11-14T10:00:00Z','2026-11-15T10:00:00Z',
    '2026-11-14T10:00:00Z'),true);
  assert.equal(isG11Due('2026-11-14T10:00:00Z','2026-11-15T10:00:00Z',
    '2026-11-15T10:00:00Z'),false);
  assert.throws(()=>isG11Due('bad','bad','bad'),/SCHEDULE_INVALID/);
});
test('STOP parser accepts whole-word commands, not ordinary shopping text',()=>{
  for(const v of ['STOP',' stop ','Unsubscribe','CANCEL','বন্ধ'])assert.equal(isG11Stop(v),true);
  for(const v of ['please STOP SALE','STOP SALE','stopper','hello'])assert.equal(isG11Stop(v),false);
});
test('HMAC webhook verifies raw body, secret, timestamp freshness and anti-tamper',()=>{
  const body=Buffer.from('{"event":"delivered"}'),secret='k'.repeat(48);
  const signature='sha256='+createHmac('sha256',secret).update('1000').update('.').update(body).digest('hex');
  const valid={body,secret,signature,timestampSeconds:1000,nowSeconds:1100};
  assert.equal(verifyG11Webhook(valid),true);
  assert.equal(verifyG11Webhook({...valid,body:Buffer.from('hacked')}),false);
  assert.equal(verifyG11Webhook({...valid,nowSeconds:2000}),false);
  assert.equal(verifyG11Webhook({...valid,signature:'sha256='+('0'.repeat(64))}),false);
  assert.equal(verifyG11Webhook({...valid,secret:'short'}),false);
});
test('test adapter idempotent and only synthetic references accepted',async()=>{
  const a=new G11TestAdapter(true);
  const request={channel:'SMS' as const,deliveryKey:'syntheticDeliveryK1',
    verifiedRecipientRef:'TEST_customer1',approvedTemplateId:'TEST_offer1',locale:'bn' as const};
  const one=await a.send(request);
  assert.equal(one.status,'ACCEPTED_TEST');
  assert.equal(one.adapter,'TEST');
  assert.deepEqual(one,await a.send(request));
  await assert.rejects(a.send({...request,verifiedRecipientRef:'real-phone'}),/TEST_ONLY/);
  await assert.rejects(new G11TestAdapter(false).send(request),/TEST_ADAPTER_DISABLED/);
});
test('provider simulation failures never claim delivery',async()=>{
  const k='syntheticDeliveryK2';
  const a=new G11TestAdapter(true,new Set([k]));
  await assert.rejects(a.send({deliveryKey:k,channel:'WHATSAPP',
    verifiedRecipientRef:'TEST_customer2',approvedTemplateId:'TEST_template2',locale:'en'}),
    /SIMULATED_PROVIDER_FAILURE/);
  await assert.rejects(new G11DisabledProviderAdapter('SMS').send({
    deliveryKey:k,channel:'SMS',verifiedRecipientRef:'TEST_customer2',
    approvedTemplateId:'TEST_template2',locale:'en'}),/PROVIDER_CREDENTIALS_OR_APPROVAL_MISSING/);
});
test('delivery analytics distinguishes attempted, delivered, failed and actual cost',()=>{
  const ev=(id:string,job:string,type:'ATTEMPTED'|'DELIVERED'|'FAILED',costMinor='0')=>({
    id,campaignId:'c',deliveryId:job,type,providerEventId:null,
    costMinor,timestamp:'2026-11-13T04:00:00Z'
  });
  const stats=summarizeG11DeliveryEvidence([
    ev('1','a','ATTEMPTED'),ev('2','a','DELIVERED','25'),
    ev('3','b','ATTEMPTED'),ev('4','b','FAILED','5')
  ]);
  assert.deepEqual(stats,{attempted:2,delivered:1,failed:1,bounced:0,
    suppressed:0,actualProviderCostMinor:'30'});
  assert.throws(()=>summarizeG11DeliveryEvidence([
    ev('2','a','DELIVERED'),ev('3','a','FAILED')]),/DUPLICATE_DELIVERY_TERMINAL/);
});
