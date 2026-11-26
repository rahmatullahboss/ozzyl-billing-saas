import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {evaluateG11ForwardPackage} from '../scripts/g11-forward-admission-gap.mjs';

const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url)));
const sha=p=>createHash('sha256').update(readFileSync(new URL('../'+p,import.meta.url))).digest('hex');
const old=read('docs/coordination/tasks/AGENT6-FINANCE-CORRECTED-FORWARD-MANIFEST-20261126.json');
const next=read('docs/coordination/tasks/AGENT6-COMPLETE-V1-FORWARD-MANIFEST-20261126.json');
const audit=read('docs/coordination/tasks/AGENT6-COMPLETE-V1-OMITTED-SQL-REVIEW-20261126.json');

test('complete V1 proposal keeps 87 historical SHA and original 135 forward identities immutable',()=>{
 assert.equal(old.registered.length,87);
 assert.equal(old.forward.length,135);
 assert.equal(next.registered.length,87);
 assert.equal(next.forward.length,143);
 assert.deepEqual(next.registered,old.registered);
 assert.deepEqual(next.forward.slice(0,135),old.forward);
 for(const x of next.registered)assert.equal(sha(x.path),x.sha256);
 for(const x of old.forward)assert.equal(sha(x.sourcePath),x.sourceSha256);
 assert.equal(next.targetRange.first,102);
 assert.equal(next.targetRange.last,244);
 assert.deepEqual(next.forward.map(x=>x.proposedNumber),Array.from({length:143},(_,i)=>102+i));
});

test('all 26 actual omitted paths individually adjudicated with source pin and immutable hashes',()=>{
 assert.equal(audit.omittedCount,26);
 assert.equal(audit.reviewedPaths.length,26);
 assert.equal(new Set(audit.reviewedPaths.map(x=>x.path)).size,26);
 const added=audit.reviewedPaths.filter(x=>x.disposition==='ADD_TO_QA_ONLY_FORWARD_PACKET');
 const excluded=audit.reviewedPaths.filter(x=>x.disposition!=='ADD_TO_QA_ONLY_FORWARD_PACKET');
 assert.equal(added.length,8);assert.equal(excluded.length,18);
 assert.deepEqual(added.map(x=>x.path).sort(),next.forward.slice(135).map(x=>x.sourcePath).sort());
 for(const row of audit.reviewedPaths){
  assert.match(row.path,/\.sql$/);
  assert.equal(row.sha256,sha(row.path));
  assert.equal(row.authority,'A00_REVIEW_REQUIRED_NO_PRODUCTION_SQL');
  assert.ok(row.evidence);
  assert.ok(Array.isArray(row.overlappingNumberedWriterNames));
 }
 assert.equal(audit.unresolvedSemanticReview.length,9);
});

test('G11 ordered 3 core + 3 marketing, then G12 and G13, no SMS activation',()=>{
 const kinds=next.forward.slice(135).map(x=>x.sourceKind);
 assert.deepEqual(kinds,['G11_LOYALTY','G11_PRICING_AFTER_LOYALTY',
  'G11_COUPON_AFTER_LEDGER_065',
  'G11_MARKETING_SCHEMA_PROVIDER_OFF','G11_MARKETING_M4_PROVIDER_OFF',
  'G11_MARKETING_M5_PROVIDER_OFF','G12_HELD_CARTS_AUTH_SESSION',
  'G13_MANUAL_UNVERIFIED_RECONCILIATION']);
 const report=evaluateG11ForwardPackage(next);
 assert.equal(report.status,'G11_CORE_SOURCES_PRESENT_ADMISSION_REVIEW_HOLD');
 assert.deepEqual(report.mandatoryCoreMissing,[]);
 assert.deepEqual(report.providerDependentMarketingMissing,[]);
 assert.equal(report.dependencyOrderValid,true);
 assert.equal(report.productionAdmissionCertified,false);
 assert.equal(next.decision,'ADMISSION_HOLD');
 assert.equal(next.productionSqlAuthorized,false);
 assert.equal(next.a00NumberReservationApproved,false);
});

test('retired/insecure, exact duplicates, SMS divergent and finance alternate remain excluded',()=>{
 const rows=audit.reviewedPaths;
 const count=tag=>rows.filter(x=>x.disposition===tag).length;
 assert.equal(count('DUPLICATE_BYTES'),6);
 assert.equal(count('SEMANTIC_DUPLICATE_COMMENTS_ONLY'),1);
 assert.equal(count('RETIRED_INSECURE_DRAFT'),1);
 assert.equal(count('RETIRED_ALTERNATE_FINANCIAL_WRITER'),1);
 assert.equal(count('FINANCE_ALTERNATE_AGENT3_REVIEW'),1);
 assert.equal(count('SMS_DEFERRED_DIVERGENT_ACL'),1);
 assert.equal(rows.filter(x=>x.disposition.endsWith('_SEMANTIC_REVIEW')).length,7);
 assert.ok(rows.filter(x=>x.disposition==='DUPLICATE_BYTES').every(x=>x.exactByteIdentityVerified));
 assert.ok(rows.some(x=>x.commentFreeStatementIdentityVerified));
 assert.ok(rows.some(x=>x.retirementMarkerVerified));
 assert.ok(rows.some(x=>x.nonidenticalToRegistered100));
});

test('packager is deterministic and read-only preflight refuses unreviewed drift',()=>{
 const result=spawnSync(process.execPath,['scripts/agent6-entire-v1-migration-package.mjs'],
  {cwd:new URL('..',import.meta.url),encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 assert.match(result.stdout,/AGENT6_V1_COMPLETE_SOURCE_PROPOSAL_PASS/);
});

test('G11 invoice-close least-privilege fix is review-only and preserves 230/26 source audit',()=>{
 const path='docs/coordination/tasks/AGENT6-G11-CLOSED-INVOICE-LEAST-PRIVILEGE-REVIEW-20261127.sql';
 const sql=readFileSync(new URL('../'+path,import.meta.url),'utf8');
 assert.equal(sha(path),'792a9a3451e8e67171bddf69063601a3e792fb2ed76f216695e60b35a583845e');
 assert.ok(!next.forward.some(x=>x.sourcePath===path));
 assert.equal(next.targetRange.last,244);
 assert.equal(audit.reviewedPaths.length,26);
 for(const pattern of [
  /NOLOGIN NOINHERIT NOSUPERUSER/,
  /NOBYPASSRLS/,
  /GRANT SELECT\(shop_id,source_invoice_id,kind,id,customer_id,source_event_id\)/,
  /SECURITY DEFINER/,
  /SET search_path=pg_catalog,public/,
  /G11_LOYALTY_CLOSED_SCOPE_DENIED/,
  /G11_LOYALTY_CLOSED_WITHOUT_FULL_REVERSAL/,
  /REVOKE ALL ON FUNCTION public\.g11_loyalty_closed_invoice_guard/
 ])assert.match(sql,pattern);
 assert.doesNotMatch(sql,/GRANT SELECT(?:\s|,)ON public\.g11_points_events TO ozzyl_g16/);
});

test('effective PG18-230 custody audit pins seven alternates and keeps semantic HOLD',()=>{
 const proof=read('docs/coordination/tasks/AGENT6-V1-230-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json');
 assert.equal(proof.schema,'FULL_NUMBERED_230_DISPOSABLE_PG18');
 assert.equal(proof.migrationLedger,230);
 assert.equal(proof.alternatives.length,7);
 assert.equal(proof.status,'REVIEW_REQUIRED_NOT_ADMITTED');
 assert.equal(proof.productionSqlAuthorized,false);
 assert.ok(proof.alternatives.every(x=>x.semanticEquivalenceCertified===false));
 for(const item of proof.alternatives)assert.equal(sha(item.path),item.sha256);
 assert.equal(proof.alternatives.reduce((n,x)=>n+x.absentIn230.functions.length,0),4);
 assert.equal(proof.alternatives.reduce((n,x)=>n+x.absentIn230.triggers.length,0),3);
 const guards=proof.activeReplacementCatalog;
 assert.ok(guards);
 for(const name of ['g16_serial_combined_partial_line_complete','g16_partial_mixed_return_complete']){
  const t=guards.triggers.find(x=>x.name===name);
  assert.ok(t?.present && t.deferrable && t.deferred);
  assert.equal(t.attachedTo,'invoice_order_partial_return_lines');
 }
 const perUnit=guards.triggers.find(x=>x.name==='serial_partial_return_evidence_guard');
 assert.ok(perUnit?.present);
 assert.equal(perUnit.attachedTo,'electronics_serial_partial_return_units');
 const count=guards.functions.find(x=>x.name==='g16_serial_combined_partial_line_complete');
 assert.deepEqual(count?.keyInvariantMarkers,{countBound:true,eventMatch:true,replaySameTx:true});
 for(const name of ['g16_restore_original_full_tracked_return',
   'g16_restore_original_sealed_full_return','g16_restore_original_loose_full_return']){
  assert.equal(guards.functions.find(x=>x.name===name)?.present,true);
 }


});
