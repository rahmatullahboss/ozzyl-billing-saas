import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {evaluateG11ForwardPackage,verifyPinnedG11Sources,
  G11_MANDATORY_SOURCES,G11_PROVIDER_DEPENDENT_SOURCES} from '../scripts/g11-forward-admission-gap.mjs';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const current=JSON.parse(readFileSync(resolve(root,'docs/coordination/tasks/AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json'),'utf8'));
test('actual 221 source proposal has original 065 but no G11 core follow-on admission',()=>{
  assert.equal(current.registered.length,87);
  assert.equal(current.forward.length,134);
  const report=evaluateG11ForwardPackage(current);
  assert.equal(report.status,'G11_CORE_FORWARD_ADMISSION_GAP_HOLD');
  assert.equal(report.existingCouponLedger065,true);
  assert.deepEqual(report.mandatoryCoreMissing,G11_MANDATORY_SOURCES.map(x=>x.path));
  assert.deepEqual(report.providerDependentMarketingMissing,
    G11_PROVIDER_DEPENDENT_SOURCES.map(x=>x.path));
  assert.equal(report.productionAdmissionCertified,false);
  assert.equal(report.sourceProposal.approved,false);
  assert.equal(report.sourceProposal.productionSqlAuthorized,false);
});
test('pin the six reviewed but unregistered source files without changing historical SQL',()=>{
  assert.equal(verifyPinnedG11Sources(root),true);
});
test('CLI is a release-blocking read-only gate; no false migration PASS',()=>{
  const run=spawnSync(process.execPath,['scripts/g11-forward-admission-gap.mjs'],
    {cwd:root,encoding:'utf8'});
  assert.equal(run.status,2);
  const report=JSON.parse(run.stdout);
  assert.equal(report.status,'G11_CORE_SOURCES_PRESENT_ADMISSION_REVIEW_HOLD');
  assert.equal(report.sourceProposal.total,230);
  assert.deepEqual(report.mandatoryCoreMissing,[]);
  assert.deepEqual(report.providerDependentMarketingMissing,[]);
  assert.equal(report.productionAdmissionCertified,false);
});
test('finance-only 222 proposal still reports the three missing G11 core sources',()=>{
  const run=spawnSync(process.execPath,['scripts/g11-forward-admission-gap.mjs',
    '--manifest=docs/coordination/tasks/AGENT6-FINANCE-CORRECTED-FORWARD-MANIFEST-20261126.json'],{cwd:root,encoding:'utf8'});
  assert.equal(run.status,2);
  const report=JSON.parse(run.stdout);
  assert.equal(report.status,'G11_CORE_FORWARD_ADMISSION_GAP_HOLD');
  assert.equal(report.sourceProposal.total,222);
  assert.deepEqual(report.mandatoryCoreMissing,G11_MANDATORY_SOURCES.map(x=>x.path));
  assert.equal(report.productionAdmissionCertified,false);
});
test('historical proposal may be audited explicitly and remains on HOLD',()=>{
  const run=spawnSync(process.execPath,['scripts/g11-forward-admission-gap.mjs',
    '--manifest=docs/coordination/tasks/AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json'],{cwd:root,encoding:'utf8'});
  assert.equal(run.status,2);
  const report=JSON.parse(run.stdout);
  assert.equal(report.sourceProposal.total,221);
  assert.equal(report.productionAdmissionCertified,false);
});
test('wrong G11 forward order is blocked even when all candidates appear',()=>{
  const copy=structuredClone(current);
  for(const source of G11_MANDATORY_SOURCES.toReversed()){
    copy.forward.push({sourcePath:source.path});
  }
  const result=evaluateG11ForwardPackage(copy);
  assert.equal(result.mandatoryCoreMissing.length,0);
  assert.equal(result.dependencyOrderValid,false);
  assert.equal(result.status,'G11_CORE_FORWARD_ADMISSION_GAP_HOLD');
});
test('synthetic correctly ordered source list remains owner admission HOLD',()=>{
  const copy=structuredClone(current);
  for(const source of G11_MANDATORY_SOURCES){
    copy.forward.push({sourcePath:source.path});
  }
  const report=evaluateG11ForwardPackage(copy);
  assert.equal(report.mandatoryCoreMissing.length,0);
  assert.equal(report.dependencyOrderValid,true);
  assert.equal(report.status,'G11_CORE_SOURCES_PRESENT_ADMISSION_REVIEW_HOLD');
  assert.equal(report.productionAdmissionCertified,false);
});
test('missing 065 or duplicate forward identity fails closed',()=>{
  const missing=structuredClone(current);
  missing.registered=missing.registered.filter(x=>x.filename!=='065_g11_coupon_financial_ledger.sql');
  assert.equal(evaluateG11ForwardPackage(missing).existingCouponLedger065,false);
  const duplicate=structuredClone(current);
  duplicate.forward.push({...duplicate.forward[0]});
  assert.throws(()=>evaluateG11ForwardPackage(duplicate),/IDENTITY_DUPLICATE/);
});
