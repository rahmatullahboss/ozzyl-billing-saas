import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';

const root=resolve(new URL('..',import.meta.url).pathname);
const bytes=p=>readFileSync(join(root,p));
const source=p=>bytes(p).toString('utf8');

test('source-owned original pharmacy GRN vs shop WAC runs with 231 and independent verified operator',()=>{
 const qa=source('scripts/a00-v1-231-pharmacy-original-cost-qa.mjs');
 for(const x of [
  "A00_G16_231_PHARMACY_ORIGINAL_COST_QA",
  "scripts/a00-g11-g16-231-review-package.mjs",
  "scripts/a00-g16-pharmacy-location-http-qa.ts",
  "assert.equal(manifest.forward.length,144)",
  "A00_PHARMACY_MANUFACTURER_QA:'YES'",
  "AGENT_C_PHARMACY_COST_QA:'YES'",
  "Original independent QA verifier setup changed",
  "assert.equal(check.rows[0].ledger,231)",
  "PHARMACY_LOCATION_SUMMARY",
  "A00_G16_231_PHARMACY_ORIGINAL_GRN_VS_WAC_PASS",
  "A00_G16_231_PHARMACY_COGS_ORIGINAL_SOURCE_COMPLETE_PASS",
  "AGENT6_G16_230_DISPOSABLE_CLEANUP PASS"
 ])assert.ok(qa.includes(x),'Source adapter drift: '+x);
 assert.ok(!qa.includes("AGENT_C_PHARMACY_DISPOSAL_QA:'YES'"),'Must not invoke old alternate SQL stage');
 assert.ok(!qa.includes("AGENT_C_PHARMACY_LOSS_QA:'YES'"),'Must not invoke old alternate SQL stage');
 assert.doesNotMatch(qa,/DISABLE TRIGGER|session_replication_role|DROP TRIGGER/);
 const original=source('scripts/a00-g16-pharmacy-location-http-qa.ts');
 for(const token of [
  "assert.equal(cost.postedWacMinor,'543')",
  "assert.deepEqual(cost.acquisition,{numeratorMinor:'500'",
  "assert.equal(cashierDenied.statusCode,403",
  "PHARMACY_GRN_COST_SOURCE_IMMUTABLE",
  "PHARMACY_GRN_MANUFACTURER_IMMUTABLE",
  "assert.equal(replay.statusCode,200"
 ])assert.ok(original.includes(token),'Missing original immutable pharmacy assertion: '+token);
 const setup="if(process.env.AGENT_C_PHARMACY_DISPOSAL_QA==='YES'){\n      const verifier=randomUUID();";
 assert.ok(original.includes(setup),'Independent verifier fixture must come from original source');
});

test('old joint pharmacy salvage cost SQL remains excluded and cannot be silently promoted by QA',()=>{
 const old='sql/candidates/agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql';
 const manifest=JSON.parse(source('docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json'));
 const audit=JSON.parse(source('docs/coordination/tasks/A00-G16-231-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json'));
 assert.equal(manifest.registered.length,87);
 assert.equal(manifest.forward.length,144);
 assert.equal(manifest.decision,'ADMISSION_HOLD');
 assert.equal(manifest.productionSqlAuthorized,false);
 assert.ok(!manifest.forward.some(x=>x.sourcePath===old));
 const a=audit.alternatives.find(x=>x.path===old);
 assert.ok(a);
 assert.equal(a.semanticEquivalenceCertified,false);
 assert.equal(createHash('sha256').update(bytes(old)).digest('hex'),a.sha256);
 assert.ok(a.declaredFunctions.includes('cogs_record_stock_movement'));
});

test('frozen 231 core requires actual original pharmacy cost proof, release gate remains fail-closed',()=>{
 const frozen=source('scripts/a00-v1-231-frozen-source-acceptance.mjs');
 const start=frozen.indexOf("id:'G16_PHARMACY_ORIGINAL_COST_FEFO'");
 const end=frozen.indexOf('\n ],\n security:[',start);
 assert.ok(start>0&&end>start);
 const proof=frozen.slice(start,end);
 for(const token of [
  "command:'scripts/a00-v1-231-pharmacy-original-cost-qa.mjs'",
  "flag:'A00_G16_231_PHARMACY_ORIGINAL_COST_QA'",
  "'A00_G16_231_PHARMACY_ORIGINAL_GRN_VS_WAC_PASS'",
  "'A00_G16_231_PHARMACY_COGS_ORIGINAL_SOURCE_COMPLETE_PASS'",
  "'\"originalAuthenticatedCases\":8'",
  "'\"sourceOwnedOriginalLotCostMinor\":500'",
  "'\"postedWacMinor\":543'"
 ])assert.ok(proof.includes(token),'Missing pharmacy frozen source contract: '+token);
 for(const deny of [
  'finalIndependentAgent5Certified:false',
  'ownerEstateAttestation:false',
  'androidPhysicalMerchantCertified:false',
  'productionDeploymentAuthorized:false'
 ])assert.ok(frozen.includes(deny));
});
