import test from 'node:test';
import assert from 'node:assert/strict';
import {assessRestaurantMerchantUat,requiredCountFields}
 from '../scripts/qa/rest09j-merchant-gate-core.mjs';
const snapshot=()=>Object.assign(Object.fromEntries(requiredCountFields.map(x=>[x,1])),{
 schemaMigrations:336,shops:8,appHealthy:true,apiReady:true,
 backupPaired:true,g16RuntimeEnabled:true
});

test('current Production absence of G16 release and merchant setup is HOLD',()=>{
 const s=snapshot();Object.assign(s,{
  g16RuntimeEnabled:false,enabledRestaurantShops:0,g16ActiveShops:0,
  publishedRecipes:0,saleableLocations:0,glChartAccounts:0,restaurantTickets:0,
  financeEvents:0,enabledPreparedShops:0,enabledRefundShops:0
 });
 const r=assessRestaurantMerchantUat(s);
 assert.equal(r.status,'REST09_MERCHANT_UAT_HOLD');
 assert.ok(r.blockers.includes('G16_RUNTIME_RELEASE_DISABLED'));
 assert.ok(r.blockers.includes('NO_OWNER_ENABLED_RESTAURANT_SHOP'));
 assert.ok(r.blockers.includes('NO_G16_ACTIVE_SHOP'));
 assert.ok(r.blockers.includes('NO_CANONICAL_GL_CHART'));
 assert.equal(r.merchantUatComplete,false);
 assert.equal(r.financialPostingTriggered,false);
});

test('all positive aggregate counts NEVER certify merchant-operated financial UAT',()=>{
 const r=assessRestaurantMerchantUat(snapshot());
 assert.equal(r.status,'REST09_MERCHANT_UAT_EVIDENCE_REVIEW_REQUIRED');
 assert.equal(r.blockers.length,0);
 assert.equal(r.merchantUatComplete,false);
 assert.equal(r.automaticMerchantActivation,false);
 assert.equal(r.aggregatePresenceIsNotProof,true);
});

test('unhealthy app or expired paired backup independently block release',()=>{
 const a=snapshot();a.appHealthy=false;a.backupPaired=false;
 const r=assessRestaurantMerchantUat(a);
 assert.ok(r.blockers.includes('PRODUCTION_APP_NOT_HEALTHY'));
 assert.ok(r.blockers.includes('PAIRED_BACKUP_RESTORE_EVIDENCE_NOT_FRESH'));
 assert.equal(r.status,'REST09_MERCHANT_UAT_HOLD');
});

test('insufficient canonical schema or unavailable API blocks release',()=>{
 const a=snapshot();a.schemaMigrations=334;a.apiReady=false;
 const r=assessRestaurantMerchantUat(a);
 assert.ok(r.blockers.includes('REST09_SCHEMA_NOT_APPLIED'));
 assert.ok(r.blockers.includes('PRODUCTION_API_NOT_READY'));
});

test('missing, negative, NaN, string or fractional DB counts fail closed',()=>{
 for(const value of [undefined,null,-1,NaN,1.1,'10',Infinity]){
  const s=snapshot();s.publishedRecipes=value;
  assert.throws(()=>assessRestaurantMerchantUat(s),/MERCHANT_AUDIT_COUNT_UNTRUSTED/);
 }
 assert.throws(()=>assessRestaurantMerchantUat(null),/SNAPSHOT_MISSING/);
});

test('missing boolean flags and synthetic positive string flags fail closed',()=>{
 for(const value of [undefined,'true',null,1]){
  const s=snapshot();s.g16RuntimeEnabled=value;
  assert.throws(()=>assessRestaurantMerchantUat(s),/MERCHANT_AUDIT_FLAG_UNTRUSTED/);
 }
});
