import test from 'node:test';
import assert from 'node:assert/strict';
import {previewConfiguredCommission,type CommissionRule,type CommissionContext} from '../src/dealer/configured-commission-policy.js';

const ctx:CommissionContext={partnerId:'a',groupIds:['g'],planId:'business',event:'FIRST',settledAtMs:1000,eligibleMinor:'149900'};
const rule=(p:Partial<CommissionRule>={}):CommissionRule=>({policyId:'global',version:1,effectiveFromMs:0,terms:{mode:'PERCENT',rateBps:5000},rounding:'HALF_UP',...p});
function amount(r:ReturnType<typeof previewConfiguredCommission>){assert.equal(r.status,'PREVIEW');if(r.status!=='PREVIEW')throw new Error('not preview');return r.commissionMinor;}

test('explicit configured global 50% and separate partner 35%, 12.5%',()=>{
  const policies=[rule(),rule({policyId:'a35',partnerId:'a',terms:{mode:'PERCENT',rateBps:3500}}),rule({policyId:'b125',partnerId:'b',terms:{mode:'PERCENT',rateBps:1250}})];
  assert.equal(amount(previewConfiguredCommission(policies,ctx)),'52465');
  assert.equal(amount(previewConfiguredCommission(policies,{...ctx,partnerId:'b'})),'18738');
  assert.equal(amount(previewConfiguredCommission(policies,{...ctx,partnerId:'c'})),'74950');
});
test('partner plan and event specificity, partner overrides group/plan',()=>{
  const policies=[rule(),rule({policyId:'group',groupId:'g',planId:'business',event:'FIRST',terms:{mode:'PERCENT',rateBps:1000}}),rule({policyId:'partner',partnerId:'a',terms:{mode:'PERCENT',rateBps:2000}}),rule({policyId:'renew',partnerId:'a',planId:'business',event:'RENEWAL',terms:{mode:'PERCENT',rateBps:3000}})];
  assert.equal(amount(previewConfiguredCommission(policies,ctx)),'29980');
  assert.equal(amount(previewConfiguredCommission(policies,{...ctx,event:'RENEWAL'})),'44970');
  assert.equal(amount(previewConfiguredCommission(policies,{...ctx,partnerId:'b'})),'14990');
});
test('disabled, explicit zero and unconfigured are distinct and never fallback',()=>{
  assert.equal(previewConfiguredCommission([],ctx).status,'UNCONFIGURED');
  assert.equal(previewConfiguredCommission([rule(),rule({policyId:'off',partnerId:'a',terms:{mode:'DISABLED'}})],ctx).status,'DISABLED');
  assert.equal(amount(previewConfiguredCommission([rule(),rule({policyId:'zero',partnerId:'a',terms:{mode:'PERCENT',rateBps:0}})],ctx)),'0');
});
test('fixed and combined exact amounts, 100% allowed',()=>{
  assert.equal(amount(previewConfiguredCommission([rule({terms:{mode:'FIXED',fixedMinor:'10000'}})],ctx)),'10000');
  assert.equal(amount(previewConfiguredCommission([rule({terms:{mode:'COMBINED',rateBps:1000,fixedMinor:'10000'}})],ctx)),'24990');
  assert.equal(amount(previewConfiguredCommission([rule({terms:{mode:'PERCENT',rateBps:10000}})],ctx)),'149900');
});
test('rounding is explicit, fractional evidence preserved',()=>{
  const c={...ctx,eligibleMinor:'1'};
  const r=previewConfiguredCommission([rule({rounding:'FLOOR'})],c);
  assert.equal(amount(r),'0');if(r.status==='PREVIEW')assert.equal(r.fractionalPaisaBps,5000);
  assert.equal(amount(previewConfiguredCommission([rule()],c)),'1');
});
test('effective intervals are half-open and snapshot old version',()=>{
  const old=rule({effectiveToMs:1000}),newer=rule({version:2,effectiveFromMs:1000,terms:{mode:'PERCENT',rateBps:2500}});
  const result=previewConfiguredCommission([old,newer],{...ctx,settledAtMs:999});
  assert.equal(amount(result),'74950');if(result.status==='PREVIEW')assert.equal(result.snapshot.version,1);
  assert.equal(amount(previewConfiguredCommission([old,newer],ctx)),'37475');
});
test('overlap and equal specificity fail closed',()=>{
  assert.throws(()=>previewConfiguredCommission([rule(),rule({version:2})],ctx),/AMBIGUOUS/);
  assert.throws(()=>previewConfiguredCommission([rule({groupId:'g'}),rule({planId:'business'})],ctx),/AMBIGUOUS/);
});
test('reject invalid policy, rate, money, and excessive commission',()=>{
  assert.throws(()=>previewConfiguredCommission([rule({terms:{mode:'PERCENT',rateBps:10001}})],ctx),/INVALID_COMMISSION_RATE/);
  assert.throws(()=>previewConfiguredCommission([rule({terms:{mode:'PERCENT',rateBps:12.5}})],ctx),/INVALID_COMMISSION_RATE/);
  assert.throws(()=>previewConfiguredCommission([rule({terms:{mode:'FIXED',fixedMinor:'-1'}})],ctx),/INVALID_COMMISSION_MONEY/);
  assert.throws(()=>previewConfiguredCommission([rule()],{...ctx,eligibleMinor:'1.5'}),/INVALID_COMMISSION_MONEY/);
  assert.throws(()=>previewConfiguredCommission([rule({terms:{mode:'COMBINED',rateBps:10000,fixedMinor:'1'}})],ctx),/EXCEEDS/);
  assert.throws(()=>previewConfiguredCommission([rule({effectiveToMs:0})],ctx),/INVALID_COMMISSION_RULE/);
});
test('no result grants receipt verification, earning or payout',()=>{
  for(const result of [previewConfiguredCommission([],ctx),previewConfiguredCommission([rule()],ctx),previewConfiguredCommission([rule({terms:{mode:'DISABLED'}})],ctx)]){
    assert.equal(result.collectionVerified,false);assert.equal(result.earningPosted,false);assert.equal(result.payoutAuthorized,false);
  }
});
