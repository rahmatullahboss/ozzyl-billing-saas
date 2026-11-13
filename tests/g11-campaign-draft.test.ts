import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  reviewG11CampaignDraft,g11TakaToMinor,g11MinorToTaka,
  type G11CampaignDraftInput
} from '../shared/g11-campaign-draft.js';

const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const base:G11CampaignDraftInput={
  shopId:uuid(1),kind:'SEASONAL',channel:'SMS',
  purpose:'PROMOTIONAL_OFFERS',segment:'repeat',windowDays:30,
  language:'bn',title:'পূজা উৎসব ছাড়',body:'অক্টোবরে নির্বাচিত পণ্যে বিশেষ ছাড়',
  productId:uuid(2),
  startsAt:'2026-11-12T10:00:00+06:00',endsAt:'2026-11-20T23:00:00+06:00',
  estimatedUnitCostMinor:'50',budgetMinor:'100000'
};
const check=(patch:Partial<G11CampaignDraftInput>={})=>
  reviewG11CampaignDraft({...base,...patch});
test('M2: draft is preview-only, approval and message sending forever disabled',()=>{
  const v=check();
  assert.equal(v.previewOnly,true);
  assert.equal(v.sendingEnabled,false);
  assert.equal(v.approvalStatus,'NOT_REQUESTED');
  assert.equal('recipientList' in v,false);
  assert.equal('sender' in v,false);
  assert.equal('messagesDelivered' in v,false);
});
test('M2: offers can be seasonal, birthday, or new product with explicit catalog ID',()=>{
  assert.equal(check({kind:'NEW_ARRIVAL'}).kind,'NEW_ARRIVAL');
  assert.equal(check({kind:'BIRTHDAY',productId:null}).kind,'BIRTHDAY');
  assert.throws(()=>check({kind:'NEW_ARRIVAL',productId:null}),/PRODUCT_REQUIRED/);
  assert.throws(()=>check({productId:'injected other-shop product'}),/PRODUCT_INVALID/);
});
test('M2: WhatsApp may be drafted but never sent without approved credentials',()=>{
  const whatsapp=check({channel:'WHATSAPP'});
  assert.equal(whatsapp.channel,'WHATSAPP');
  assert.equal(whatsapp.previewOnly,true);
  assert.equal(whatsapp.sendingEnabled,false);
  assert.equal(whatsapp.approvalStatus,'NOT_REQUESTED');
  assert.throws(()=>check({channel:'PERSONAL_WHATSAPP' as 'SMS'}),/SCOPE_INVALID/);
  assert.equal(check({channel:'EMAIL'}).channel,'EMAIL');
});
test('M2: scope must be structurally valid and cannot include forged segment',()=>{
  assert.throws(()=>check({shopId:'other-shop'}),/SHOP_INVALID/);
  assert.throws(()=>check({windowDays:365 as 30}),/SCOPE_INVALID/);
  assert.throws(()=>check({segment:'unconsented' as 'repeat'}),/SCOPE_INVALID/);
});
test('M2: audience details never enter draft review output',()=>{
  const v=check();
  for(const forbidden of ['phone','customerId','customers','email','recipient','consent',
    'providerToken','sentCount','deliveryReceipt']){
    assert.equal(forbidden in v,false,forbidden);
  }
});
test('M2: exact BDT↔poisha conversion uses no fractional JS money',()=>{
  for(const [a,b] of [['0','0'],['0.01','1'],['0.99','99'],['1','100'],
    ['1.50','150'],['4000.20','400020']]){
    assert.equal(g11TakaToMinor(a),b);
    assert.equal(g11MinorToTaka(b),a.includes('.')?a.length-a.indexOf('.')===2?a+'0':a:
      a+'.00');
  }
});
test('M2: malformed money and silent free-provider estimate refused',()=>{
  for(const bad of ['-1','1.234','1e3','+1','01','90071992547410.00','']){
    assert.throws(()=>g11TakaToMinor(bad));
  }
  assert.throws(()=>check({estimatedUnitCostMinor:'0'}),/COST_UNKNOWN/);
  assert.throws(()=>check({budgetMinor:'-1'}),/BUDGET_INVALID/);
});
test('M2: budget and estimates stay decimal integer strings',()=>{
  const v=check({estimatedUnitCostMinor:'1',budgetMinor:'9007199254740991'});
  assert.equal(v.budgetMinor,'9007199254740991');
  assert.equal(v.estimatedUnitCostMinor,'1');
});
test('M2: Dhaka timestamp required; invalid calendar date, expiry and year refused',()=>{
  for(const bad of ['2026-11-11T10:00:00Z','2026-02-30T10:00:00+06:00',
    '2026-13-01T10:00:00+06:00','2010-11-12T10:00:00+06:00']){
    assert.throws(()=>check({startsAt:bad}),/WINDOW_INVALID/);
  }
  assert.throws(()=>check({endsAt:base.startsAt}),/WINDOW_INVALID/);
  assert.throws(()=>check({endsAt:'2028-11-13T10:00:00+06:00'}),/WINDOW_INVALID/);
});
test('M2: leap-day validity respected in Bangladesh time',()=>{
  const v=check({startsAt:'2028-02-29T00:00:00+06:00',endsAt:'2028-03-01T00:00:00+06:00'});
  assert.equal(v.startsAt,'2028-02-29T00:00:00+06:00');
  assert.throws(()=>check({startsAt:'2027-02-29T00:00:00+06:00'}),/WINDOW_INVALID/);
});
test('M2: title/body text bounded and control characters refused',()=>{
  assert.throws(()=>check({title:'x'}),/TITLE_INVALID/);
  assert.throws(()=>check({body:'too short'}),/BODY_INVALID/);
  assert.throws(()=>check({title:'A'.repeat(101)}),/TITLE_INVALID/);
  assert.throws(()=>check({body:'B'.repeat(701)}),/BODY_INVALID/);
  assert.throws(()=>check({body:'Valid copy with\u0000 control'}),/BODY_INVALID/);
});
test('M2: trim whitespace without translating merchant authored message',()=>{
  const v=check({title:'  Hello sale  ',body:'   My real campaign message.    ',language:'en'});
  assert.equal(v.title,'Hello sale');
  assert.equal(v.body,'My real campaign message.');
  assert.equal(v.language,'en');
});
