import {test} from 'node:test';
import assert from 'node:assert/strict';
import {previewG11CampaignDraft, type CampaignPreviewInput} from '../shared/g11-campaign-preview.js';
import type {MarketingConsentView} from '../shared/marketing-consent-contract.js';

const customer = (id: string, active = true) => ({
  id, name: 'PRIVATE', active, segment: 'oneTime' as const,
  qualifiedInvoiceCount: '1', firstPurchaseAt: null, lastPurchaseAt: null,
  adjustedBilledMinor: '1000', averageBilledMinor: '1000',
  windowInvoiceCount: '1', windowAdjustedBilledMinor: '1000', rank: '1'
});
const consent: MarketingConsentView = {
  channel: 'SMS', purpose: 'PROMOTIONAL_OFFERS', eligible: true, status: 'OPTED_IN',
  revision: '1', lastChangedAt: '2026-11-11T12:00:00Z',
  lastSource: 'VERIFIED_CUSTOMER_ACTION', lastDecision: 'OPT_IN',
  lastActorKind: 'VERIFIED_CUSTOMER', noticeVersion: 'v1', noticeText: 'accepted'
};
const base: CampaignPreviewInput = {
  shopId: 'shop-A', ownerAuthorized: true, channel: 'SMS', purpose: 'PROMOTIONAL_OFFERS',
  intelligence: {
    segment: 'oneTime', windowDays: null, segmentBasis: 'ALL_TIME_POSTED_ONLY',
    windowBasis: 'DHAKA_SALE_DATE_AS_OF_CURRENT_CREDIT', page: 1, limit: 100,
    total: '2', customers: [customer('A'), customer('B')],
    coverage: {unlinkedInvoiceCount: '0', unlinkedRefundEventCount: '0',
      invalidPostedCreditInvoiceCount: '0', complete: true, note: null}
  },
  recipients: [
    {shopId:'shop-A',customerId:'A', customerActive:true,channelAddressVerified:true,consent},
    {shopId:'shop-A',customerId:'B', customerActive:true,channelAddressVerified:false,consent}
  ],
  estimatedUnitCostMinor:'99', budgetMinor:'100', killSwitchEngaged:true
};
const preview = (partial:Partial<CampaignPreviewInput> = {}) =>
  previewG11CampaignDraft({...base,...partial});
test('M2 only aggregate counts; sending and real cost always OFF/unknown', () => {
  const got = preview();
  assert.equal(got.eligibleCount,'1');
  assert.equal(got.suppressedCount,'1');
  assert.equal(got.estimatedCostMinor,'99');
  assert.equal(got.previewOnly,true);
  assert.equal(got.activationAllowed,false);
  assert.equal(got.sendingEnabled,false);
  assert.equal(got.deliveredCount,null);
  assert.equal(got.actualProviderCostMinor,null);
  assert.equal(got.attributedConversionCount,null);
  assert.equal(JSON.stringify(got).includes('PRIVATE'),false);
  assert.equal(JSON.stringify(got).includes('shop-A'),false);
});
test('cashier cannot generate audience preview', () => {
  assert.throws(()=>preview({ownerAuthorized:false}),/OWNER_REQUIRED/);
});
test('incomplete RI-03 coverage or paginated source cannot misrepresent full audience', () => {
  assert.throws(()=>preview({intelligence:{...base.intelligence,page:2}}),/NOT_COMPLETE/);
  assert.throws(()=>preview({intelligence:{...base.intelligence,total:'3'}}),/NOT_COMPLETE/);
  assert.throws(()=>preview({intelligence:{...base.intelligence,coverage:{...base.intelligence.coverage,complete:false}}}),/NOT_COMPLETE/);
});
test('historical phone or owner-recorded opt-in is never verified messaging permission', () => {
  const ownerRecord = {...consent,lastSource:'OWNER_RECORDED_AFFIRMATION' as const,
    lastActorKind:'SHOP_OWNER' as const};
  const got = preview({recipients:base.recipients.map(r=>({...r,consent:ownerRecord}))});
  assert.equal(got.eligibleCount,'0');
});
test('revocation and stale/unknown consent fail closed', () => {
  const revoked = {...consent,eligible:false,status:'REVOKED' as const,
    lastDecision:'REVOKE' as const};
  assert.equal(preview({recipients:base.recipients.map(r=>({...r,consent:revoked}))}).eligibleCount,'0');
});
test('foreign-shop recipient is suppressed, not exported', () => {
  const got=preview({recipients:base.recipients.map(r=>({...r,shopId:'shop-B'}))});
  assert.equal(got.eligibleCount,'0');
});
test('unverified contact and archived customer are suppressed', () => {
  const rows = base.intelligence.customers.map(c=>({...c,active:false}));
  const got=preview({intelligence:{...base.intelligence, customers:rows}});
  assert.equal(got.eligibleCount,'0');
});
test('duplicate and missing recipient evidence fail closed', () => {
  assert.throws(()=>preview({recipients:[base.recipients[0],base.recipients[0]]}),/EVIDENCE_INVALID/);
  assert.throws(()=>preview({recipients:[base.recipients[0]]}),/EVIDENCE_INCOMPLETE/);
});
test('budget is exact poisha and never enables sending', () => {
  const got = preview({estimatedUnitCostMinor:'101',budgetMinor:'100',killSwitchEngaged:false});
  assert.equal(got.estimatedCostMinor,'101');
  assert.equal(got.budgetExceeded,true);
  assert.equal(got.activationAllowed,false);
});
test('malformed/floating/overflow cost cannot enter a campaign preview', () => {
  for(const v of ['-1','1.5','1e4','9007199254740992'])
    assert.throws(()=>preview({estimatedUnitCostMinor:v}),RangeError);
});
