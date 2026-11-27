import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';

const root=resolve(new URL('..',import.meta.url).pathname);
const source=p=>readFileSync(join(root,p),'utf8');
const alternative='sql/candidates/serial_p0_g16_exact_partial_return_UNNUMBERED.sql';
const expectedCases=[
 'mixed paid undelivered cancellations bind all released serials to the original return',
 'exact repeated partial intact pack and loose return, remaining reservation release, and terminal refund',
 'exact whole reserved pack partial cancellation keeps handed loose sale'
];

test('source-owned 231 exact serial partial fixture includes original dependent lifecycle, without modifying SQL',()=>{
 const qa=source('scripts/a00-v1-231-g16-exact-serial-partial-qa.mjs');
 for(const fragment of [
  "A00_G16_231_EXACT_SERIAL_PARTIAL_QA",
  "scripts/a00-g11-g16-231-review-package.mjs",
  "assert.equal(manifest.forward.length,144)",
  'originalSourceAuthenticatedCases:14',
  'reusedBaselineOriginalCases:11',
  'scopedOriginalAdditionalCases:3',
  'A00_G16_231_ORIGINAL_EXACT_SERIAL_PARTIAL_REPEATED_REFUND_PASS',
  "AGENT6_G16_230_DISPOSABLE_CLEANUP PASS"
 ]) assert.ok(qa.includes(fragment),'Original source adapter/receipt drift: '+fragment);
 for(const name of expectedCases)assert.ok(qa.includes(name),'Required original business case missing: '+name);
 assert.equal((qa.match(/originalSourceAuthenticatedCases:14/g)||[]).length,1);
 const original=source('scripts/agent-a-sealed-sales-pg18-qa.ts');
 for(const guard of [
  "await pass('exact repeated partial intact pack and loose return, remaining reservation release, and terminal refund'",
  "await pass('exact whole reserved pack partial cancellation keeps handed loose sale'",
  "assert.equal(bad.statusCode,409,bad.body)",
  "assert.equal(wrongRelease.statusCode,409,wrongRelease.body)",
  "assert.equal(final.json().status,'REFUNDED')",
  "assert.equal(final.json().cumulativeRefundMinor,400)",
  "assert.deepEqual(audit.rows,[{event_type:'RELEASED',n:2}])",
  "UPDATE electronics_serial_partial_return_units SET action='RELEASED'"
 ])assert.ok(original.includes(guard),'Original assert missing: '+guard);
 assert.doesNotMatch(qa,/DISABLE TRIGGER|session_replication_role|ALTER.*FUNCTION/i);
});

test('old parallel serial partial writer is not installed, catalog replacement remains evidence not automatic equivalence',()=>{
 const manifest=JSON.parse(source('docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json'));
 assert.equal(manifest.registered.length,87);
 assert.equal(manifest.forward.length,144);
 assert.equal(manifest.productionSqlAuthorized,false);
 assert.ok(!manifest.forward.some(f=>f.sourcePath===alternative));
 const audit=JSON.parse(source('docs/coordination/tasks/A00-G16-231-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json'));
 const alternate=audit.alternatives.find(x=>x.path===alternative);
 assert.ok(alternate);
 assert.equal(alternate.semanticEquivalenceCertified,false);
 assert.equal(createHash('sha256').update(readFileSync(join(root,alternative))).digest('hex'),alternate.sha256);
 assert.ok(alternate.absentIn231.functions.includes('g16_serial_partial_line_complete'));
 assert.ok(alternate.absentIn231.triggers.includes('g16_serial_partial_line_complete'));
});

test('full frozen core now requires original exact repeated partial receipts, and no production authorization',()=>{
 const runner=source('scripts/a00-v1-231-frozen-source-acceptance.mjs');
 const start=runner.indexOf("id:'G16_EXACT_SERIAL_REPEATED_PARTIAL'");
 const end=runner.indexOf('\n ],\n security:[',start);
 assert.ok(start>=0&&end>start);
 const section=runner.slice(start,end);
 for(const marker of [
  "command:'scripts/a00-v1-231-g16-exact-serial-partial-qa.mjs'",
  "flag:'A00_G16_231_EXACT_SERIAL_PARTIAL_QA'",
  "'A00_G16_231_ORIGINAL_EXACT_SERIAL_PARTIAL_REPEATED_REFUND_PASS'",
  "'\"originalAuthenticatedCases\":14'",
  "'\"scopedOriginalAdditionalCases\":3'",
  "'AGENT6_G16_230_DISPOSABLE_CLEANUP PASS'"
 ]) assert.ok(section.includes(marker),'Missing frozen mandatory original receipt '+marker);
 for(const notAdmitted of [
  'finalIndependentAgent5Certified:false',
  'ownerEstateAttestation:false',
  'androidPhysicalMerchantCertified:false',
  'productionDeploymentAuthorized:false'
 ])assert.ok(runner.includes(notAdmitted));
});
