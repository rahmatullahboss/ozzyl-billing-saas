import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
const source=path=>readFileSync(join(root,path),'utf8');

test('source-owned immediate mixed/nonstock restoration uses original authenticated PG18 and clean role guards',()=>{
 const qa=source('scripts/a00-v1-231-g16-immediate-mixed-salvage-qa.mjs');
 for(const fragment of [
  "A00_G16_231_IMMEDIATE_MIXED_SALVAGE_QA",
  "AGENT_A_MIXED_LINE_QA:'YES'",
  "AGENT_A_IMMEDIATE_NONSTOCK_RESTORE_QA:'YES'",
  "A00_IMMEDIATE_DAMAGED_ONLY_QA:'YES'",
  "same invoice line mixed packs, exact disjoint stock and nonstock, replay and later operations",
  "AGENT_A_IMMEDIATE_NONSTOCK_RESTORE_PASS",
  "A00_G16_231_ORIGINAL_IMMEDIATE_MIXED_NONSTOCK_SALVAGE_PASS",
  "AGENT6_G16_230_DISPOSABLE_CLEANUP PASS",
  "productionDatabaseTouched:false"
 ])assert.ok(qa.includes(fragment),'Missing original scoped QA source '+fragment);
 assert.doesNotMatch(qa,/DISABLE TRIGGER|session_replication_role|prod.*migration.*apply/i);
 const original=source('scripts/agent-a-sealed-sales-pg18-qa.ts');
 for(const fragment of [
  "if(process.env.AGENT_A_MIXED_LINE_QA==='YES')",
  "if(recoverImmediate)",
  "recoveredCogsMinor,'100'",
  "netPhysicalCogsMinor,'0'",
  "AGENT_A_IMMEDIATE_NONSTOCK_RESTORE_PASS",
  "assert.equal((await post(endpoint,first)).statusCode,409)",
  "assert.equal(resold.statusCode,201"
 ])assert.ok(original.includes(fragment),'Missing protected original fixture assertion '+fragment);
});

test('new frozen V1 core gate requires the genuine receipt without making release claims',()=>{
 const runner=source('scripts/a00-v1-231-frozen-source-acceptance.mjs');
 const index=runner.indexOf("id:'G16_IMMEDIATE_MIXED_SALVAGE'");
 const boundary=runner.indexOf('\n ],\n security:[',index);
 assert.ok(index>0&&boundary>index);
 const spec=runner.slice(index,boundary);
 for(const fragment of [
  "command:'scripts/a00-v1-231-g16-immediate-mixed-salvage-qa.mjs'",
  "flag:'A00_G16_231_IMMEDIATE_MIXED_SALVAGE_QA'",
  "'A00_G16_231_IMMEDIATE_SALVAGE_SOURCE_RECEIPT_PASS'",
  "'A00_G16_231_ORIGINAL_IMMEDIATE_MIXED_NONSTOCK_SALVAGE_PASS'",
  "'AGENT6_G16_230_DISPOSABLE_CLEANUP PASS'"
 ])assert.ok(spec.includes(fragment),'Missing frozen source marker '+fragment);
 assert.equal((runner.match(/id:'G16_IMMEDIATE_MIXED_SALVAGE'/g)||[]).length,1);
 for(const flag of [
  'finalIndependentAgent5Certified:false',
  'ownerEstateAttestation:false',
  'androidPhysicalMerchantCertified:false',
  'productionDeploymentAuthorized:false'
 ])assert.ok(runner.includes(flag));
});
