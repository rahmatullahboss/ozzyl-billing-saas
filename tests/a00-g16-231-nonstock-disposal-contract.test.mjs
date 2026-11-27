import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const root=resolve(new URL('..',import.meta.url).pathname);
const bytes=p=>readFileSync(join(root,p));
const source=p=>bytes(p).toString('utf8');
const tracked='scripts/a00-v1-231-g16-nonstock-disposal-qa.mjs';
const immediate='scripts/a00-v1-231-g16-immediate-nonstock-disposal-qa.mjs';

test('original tracked damaged return, salvage rejection and disposal use full 231 actual PG18 source',()=>{
 const qa=source(tracked);
 for(const fragment of [
  "A00_G16_231_NONSTOCK_DISPOSAL_QA",
  "scripts/a00-g11-g16-231-review-package.mjs",
  "AGENT_A_NONSTOCK_SALVAGE_QA:'YES'",
  "'authentic sealed carton, four boxes, and loose GRN'",
  "'original immediate Carton + Box + loose refund restores exact SALE evidence only once'",
  "'whole Carton and Box plus loose supplier return keeps original GRN and AP evidence'",
  "'damaged customer pack exact all-member receipt, nonstock hold and disposal'",
  "A00_G16_231_ORIGINAL_NONSTOCK_DISPOSAL_PASS",
  'originalSourceAuthenticatedCases:14',
  'reusedBaselineOriginalCases:11',
  'scopedOriginalAdditionalCases:3',
  'alternativeSqlApplied:false',
  'productionDatabaseTouched:false'
 ])assert.ok(qa.includes(fragment),'Missing tracked original source/receipt: '+fragment);
 assert.ok(!qa.includes("A00_IMMEDIATE_DAMAGED_PACK_QA:'YES'"),
  'Cumulative standalone immediate refund must not run in the tracked session');
});

test('separate original immediate damaged refund keeps security and asserts salvage inspection',()=>{
 const qa=source(immediate);
 for(const fragment of [
  "A00_G16_231_IMMEDIATE_NONSTOCK_DISPOSAL_QA",
  "AGENT_A_NONSTOCK_SALVAGE_QA:'YES'",
  "A00_IMMEDIATE_DAMAGED_ONLY_QA:'YES'",
  "A00_IMMEDIATE_DAMAGED_PACK_QA:'YES'",
  "'damaged immediate original pack refund keeps sale cost and exact nonstock receipt'",
  "A00_G16_231_ORIGINAL_IMMEDIATE_NONSTOCK_DISPOSAL_PASS",
  'originalSourceAuthenticatedCases:3',
  'reusedBaselineOriginalCases:2',
  'scopedOriginalAdditionalCases:1',
  "sealedFullReturn:false,mixedSealedLooseFullReturn:false,",
  'alternativeSqlApplied:false',
  'productionDatabaseTouched:false'
 ])assert.ok(qa.includes(fragment),'Missing isolated immediate original receipt: '+fragment);
 const src=source('scripts/agent-a-sealed-sales-pg18-qa.ts');
 for(const fragment of [
  "await pass('damaged customer pack exact all-member receipt, nonstock hold and disposal'",
  "await pass('damaged immediate original pack refund keeps sale cost and exact nonstock receipt'",
  "if(process.env.AGENT_A_NONSTOCK_SALVAGE_QA==='YES')await certifySalvageInspection(nonstock,hold)",
  "action:'SALVAGE_REJECT'",
  "action:'DISPOSE'",
  "assert.equal(done.json().moneyChanged,false)",
  "assert.equal((await post(path,payload,randomUUID())).statusCode,409)"
 ])assert.ok(src.includes(fragment),'Missing genuine protected original negative/physical evidence: '+fragment);
 for(const qa of [source(tracked),source(immediate)]){
  for(const forbidden of ['DISABLE TRIGGER','session_replication_role','ALTER FUNCTION','DROP TRIGGER'])
   assert.ok(!qa.includes(forbidden),'Original source guards must remain installed');
 }
});

test('frozen 231 core requires both distinct original disposal case receipts without release permission',()=>{
 const runner=source('scripts/a00-v1-231-frozen-source-acceptance.mjs');
 const start=runner.indexOf("id:'G16_TRACKED_NONSTOCK_DISPOSAL'");
 const next=runner.indexOf('\n ],\n security:[',start);
 assert.ok(start>0&&next>start,'Both must appear inside full core');
 const block=runner.slice(start,next);
 for(const token of [
  "id:'G16_TRACKED_NONSTOCK_DISPOSAL'",
  "command:'scripts/a00-v1-231-g16-nonstock-disposal-qa.mjs'",
  "flag:'A00_G16_231_NONSTOCK_DISPOSAL_QA'",
  "'A00_G16_231_ORIGINAL_NONSTOCK_DISPOSAL_PASS'",
  "'\"originalAuthenticatedCases\":14'",
  "id:'G16_IMMEDIATE_NONSTOCK_DISPOSAL'",
  "command:'scripts/a00-v1-231-g16-immediate-nonstock-disposal-qa.mjs'",
  "flag:'A00_G16_231_IMMEDIATE_NONSTOCK_DISPOSAL_QA'",
  "'A00_G16_231_ORIGINAL_IMMEDIATE_NONSTOCK_DISPOSAL_PASS'",
  "'\"originalAuthenticatedCases\":3'"
 ])assert.ok(block.includes(token),'Missing frozen mandatory receipt '+token);
 for(const deny of [
  'finalIndependentAgent5Certified:false',
  'ownerEstateAttestation:false',
  'androidPhysicalMerchantCertified:false',
  'productionDeploymentAuthorized:false'
 ])assert.ok(runner.includes(deny));
});

test('both original overlapping nonstock SQL alternatives remain excluded and source-pinned',()=>{
 const audit=JSON.parse(source('docs/coordination/tasks/A00-G16-231-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json'));
 const manifest=JSON.parse(source('docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json'));
 assert.equal(manifest.registered.length,87);
 assert.equal(manifest.forward.length,144);
 assert.equal(manifest.productionSqlAuthorized,false);
 for(const path of [
  'sql/candidates/serial_p0_g16_nonstock_disposition_UNNUMBERED.sql',
  'sql/candidates/serial_p0_joint_nonstock_disposition_UNNUMBERED.sql'
 ]){
  const a=audit.alternatives.find(x=>x.path===path);
  assert.ok(a,'Unreviewed candidate '+path);
  assert.equal(a.semanticEquivalenceCertified,false);
  assert.ok(!manifest.forward.some(x=>x.sourcePath===path));
  assert.equal(createHash('sha256').update(bytes(path)).digest('hex'),a.sha256);
  assert.ok(a.declaredFunctions.includes('g16_serial_nonstock_disposition'));
 }
});
