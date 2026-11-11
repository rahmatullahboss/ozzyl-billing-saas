import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewG11CampaignDraft} from '../shared/g11-campaign-draft.js';
import {
  g11SuppressedAudiencePreview,G11PreviewError
} from '../src/g11-campaign-preview-service.js';
const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const draft=reviewG11CampaignDraft({
  shopId:uuid(1),kind:'SEASONAL',channel:'SMS',
  purpose:'PROMOTIONAL_OFFERS',segment:'repeat',windowDays:null,
  language:'bn',title:'উৎসবের অফার',body:'নির্বাচিত পণ্যে বিশেষ ছাড়',
  productId:null,startsAt:'2026-11-13T10:00:00+06:00',
  endsAt:'2026-11-20T10:00:00+06:00',
  estimatedUnitCostMinor:'50',budgetMinor:'50000'
});
const raw={total:'800',customers:[{id:uuid(3),name:'PRIVATE',
  phone:'01800000000',adjusted_billed_minor:'10000'}],
  unlinked_invoices:'0',unlinked_refunds:'0',invalid_posted_credits:'0'};
test('M2 RI-03 snapshot with >50 buyers still displays exact whole-cohort aggregate',()=>{
  const r=g11SuppressedAudiencePreview(draft,raw);
  assert.equal(r.selectedCount,'800');assert.equal(r.eligibleCount,'0');
  assert.equal(r.suppressedCount,'800');assert.equal(r.estimatedCostMinor,'0');
  assert.equal(r.source,'RI03_ONLY_NO_VERIFIED_CONSENT');
  assert.equal(r.killSwitchEngaged,true);
  assert.equal(JSON.stringify(r).includes('01800000000'),false);
  assert.equal(JSON.stringify(r).includes('PRIVATE'),false);
});
test('M2 zero total has no eligibility and no fabricated provider charge',()=>{
  const r=g11SuppressedAudiencePreview(draft,{...raw,total:'0',customers:[]});
  assert.equal(r.eligibleCount,'0');
  assert.equal(r.actualProviderCostMinor,null);
  assert.equal(r.attributedConversionCount,null);
  assert.equal(r.deliveredCount,null);
});
test('M2 incomplete RI-03 coverage fails closed, even if numbers are otherwise valid',()=>{
  for(const k of ['unlinked_invoices','unlinked_refunds','invalid_posted_credits']){
    assert.throws(()=>g11SuppressedAudiencePreview(draft,{...raw,[k]:'1'}),G11PreviewError);
  }
});
test('M2 numeric integrity: forged negative, float, missing or overflow count blocked',()=>{
  for(const value of [-1,'-1','1.2',null,undefined,'9007199254740992','01']){
    assert.throws(()=>g11SuppressedAudiencePreview(draft,{...raw,total:value}));
  }
});
test('M2 aggregate mismatch or malformed RI-03 projected rows denied',()=>{
  for(const rowList of [
    undefined,[],[raw.customers[0],raw.customers[0]]
  ])assert.throws(()=>g11SuppressedAudiencePreview(draft,{...raw,customers:rowList}));
});
test('M2 audience cannot be unlocked through coupon budget or quoted assumed cost',()=>{
  const result=g11SuppressedAudiencePreview({...draft,
    budgetMinor:'9007199254740991',estimatedUnitCostMinor:'9007199254740991'},raw);
  assert.equal(result.eligibleCount,'0');
  assert.equal(result.budgetExceeded,false);
  assert.equal(result.activationAllowed,false);
  assert.equal(result.budgetMinor,'9007199254740991');
});
