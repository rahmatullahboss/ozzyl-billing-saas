import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
const bytes=p=>readFileSync(join(root,p));
const src=p=>bytes(p).toString('utf8');

test('original authenticated full-231 tracked mixed paid return and nonstock OPEN salvage source is required',()=>{
 const adapter=src('scripts/a00-v1-231-g16-tracked-mixed-nonstock-qa.mjs');
 for(const marker of [
  "A00_G16_231_TRACKED_MIXED_NONSTOCK_QA",
  "scripts/a00-g11-g16-231-review-package.mjs",
  "AGENT_A_TRACKED_MIXED_PACK_QA:'YES'",
  "AGENT_A_TRACKED_MIXED_PAID_QA:'YES'",
  "AGENT_A_TRACKED_NONSTOCK_RESTORE_QA:'YES'",
  "AGENT_A_NONSTOCK_PACK_OPEN_QA:'YES'",
  "AGENT_A_NONSTOCK_PACK_OPEN_PASS",
  "AGENT_A_TRACKED_NONSTOCK_RESTORE_PASS",
  "A00_G16_231_TRACKED_MIXED_NONSTOCK_SOURCE_RECEIPT_PASS",
  "A00_G16_231_ORIGINAL_TRACKED_MIXED_NONSTOCK_PASS",
  "originalSourceAuthenticatedCases:3",
  "alternativeSqlApplied:false",
  "productionDatabaseTouched:false"
 ])assert.ok(adapter.includes(marker),'Original adapter lost a required flag/receipt: '+marker);
 assert.doesNotMatch(adapter,/DISABLE TRIGGER|session_replication_role|DROP TRIGGER/);
 const original=src('scripts/agent-a-sealed-sales-pg18-qa.ts');
 for(const marker of [
  "tracked same-line mixed whole packs and remaining reservation cancellation",
  "assert.deepEqual(finance.rows",
  "assert.equal(proof.rows[0].cost,200",
  "AGENT_A_NONSTOCK_PACK_OPEN_PASS",
  "AGENT_A_TRACKED_NONSTOCK_RESTORE_PASS",
  "assert.equal(pair[0].json().recoveredCogsMinor,'100')",
  "assert.equal((await post(ep,recovery)).statusCode,409)",
  "assert.equal((await post(packEndpoint+'/open',open)).statusCode,409)"
 ])assert.ok(original.includes(marker),'Original tracked physical/COGS proof is missing: '+marker);
});

test('original overlapping joint-partial nonstock sidecar is excluded from numbered 231 and not declared equivalent',()=>{
 const file='sql/candidates/serial_p0_joint_partial_nonstock_UNNUMBERED.sql';
 const audit=JSON.parse(src('docs/coordination/tasks/A00-G16-231-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json'));
 const manifest=JSON.parse(src('docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json'));
 const alt=audit.alternatives.find(x=>x.path===file);
 assert.ok(alt,'Missing original candidate audit');
 assert.equal(alt.semanticEquivalenceCertified,false);
 assert.equal(createHash('sha256').update(bytes(file)).digest('hex'),alt.sha256);
 assert.ok(alt.absentIn231.functions.includes('g16_joint_serial_partial_complete'));
 assert.ok(alt.absentIn231.triggers.includes('g16_joint_serial_partial_complete'));
 assert.equal(manifest.registered.length,87);
 assert.equal(manifest.forward.length,144);
 assert.equal(manifest.productionSqlAuthorized,false);
 assert.ok(!manifest.forward.some(x=>x.sourcePath===file));
});

test('historical transition is an explicit isolated predecessor routine replay, not direct cost mutation or positive salvage',()=>{
 const adapter=src('scripts/a00-v1-231-g16-tracked-mixed-nonstock-qa.mjs');
 const frozen=src('scripts/a00-v1-231-frozen-source-acceptance.mjs');
 const predecessor='sql/candidates/agent_c_g16_supplier_return_wac_UNNUMBERED.sql';
 assert.equal(createHash('sha256').update(bytes(predecessor)).digest('hex'),'543b53f296a7021f22fb98c503712c8b90a368b2b150ea0eefcc57befd84823d');
 for(const marker of ['A00_G16_231_HISTORICAL_COST_TRANSITION_QA','A00_G16_231_IMMEDIATE_REFUND_COST_SUCCESSOR_QA',
  'pg_get_functiondef','oldInstalled.oid,canonical.oid','oldInstalled.owner,canonical.owner','oldInstalled.acl,canonical.acl',
  'tx.query(canonical.definition)','assert.deepEqual(await currentRoutine(),canonical)',
  'legacyCost.rows[0].cost_minor,null','legacyCost.rows[0].unknown_after>0',
  'AGENT_A_TRACKED_NONSTOCK_UNKNOWN_COST_PASS','originalUnknownCostSalvageRollback:historicalTransition',
  'originalTrackedPaidPartialRefundAndSalvageCOGS:!historicalTransition'])assert.ok(adapter.includes(marker),marker);
 assert.doesNotMatch(adapter,/UPDATE (?:public\.)?cogs_product_valuations|DELETE FROM (?:public\.)?cogs_stock_events|DISABLE TRIGGER|session_replication_role/i);
 for(const marker of ['G16_IMMEDIATE_REFUND_COST_SUCCESSOR','G16_HISTORICAL_SALVAGE_COST_TRANSITION','A00_G16_231_HISTORICAL_TRANSITION_ROLLBACK_PASS'])assert.ok(frozen.includes(marker),marker);
});

test('full frozen core requires real source receipts with no production admission',()=>{
 const frozen=src('scripts/a00-v1-231-frozen-source-acceptance.mjs');
 const index=frozen.indexOf("id:'G16_TRACKED_PAID_MIXED_NONSTOCK_OPEN_RESTORE'");
 const end=frozen.indexOf('\n ],\n security:[',index);
 assert.ok(index>0&&end>index);
 const block=frozen.slice(index,end);
 for(const required of [
  "command:'scripts/a00-v1-231-g16-tracked-mixed-nonstock-qa.mjs'",
  "flag:'A00_G16_231_TRACKED_MIXED_NONSTOCK_QA'",
  "'A00_G16_231_TRACKED_MIXED_NONSTOCK_SOURCE_RECEIPT_PASS'",
  "'A00_G16_231_ORIGINAL_TRACKED_MIXED_NONSTOCK_PASS'",
  "'\"originalAuthenticatedCases\":3'",
  "'\"genuineTrackedPackOpenIdempotency\":true'"
 ])assert.ok(block.includes(required),'Required frozen source receipt missing: '+required);
 for(const deny of ['finalIndependentAgent5Certified:false','ownerEstateAttestation:false','androidPhysicalMerchantCertified:false','productionDeploymentAuthorized:false'])assert.ok(frozen.includes(deny));
});
