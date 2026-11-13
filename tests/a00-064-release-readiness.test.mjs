import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {assess064Readiness} from '../scripts/a00-064-release-readiness-readonly.mjs';

// A 064 release certificate cannot be retroactively re-approved by future DDL.
const sha='a'.repeat(40);
// Historic Auth064 readiness must use its immutable 60-file prefix even after 065 is registered.
const canonical064=Object.freeze(MIGRATION_FILES.slice(0,60));
const base=Object.freeze({
  sourceHead:sha,trackedMain:sha,remoteMain:sha,
  manifest:canonical064,
  ledger:{
    status:'READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS',
    manifest:60,recorded:60,pendingCount:0,pending:[],
    unknown:[],mismatch:[],prefix:'PASS'
  },
  backup:{
    status:'FRESH_DB_MEDIA_RESTORE_MARKER',privateMediaJoinedRestoreEvidence:true,
    latestUtc:'2026-11-11T22:45:50.814Z',
    mediaObjects:1,activeMetadataReferences:1
  },
  hardware:{status:'HOLD_MERCHANT_UAT_NOT_SUPPLIED',count:0},
  runtime:{status:'READ_ONLY_LIVE_CHECKOUT_OBSERVED',healthy:true,
    root:'/data/pos/ozzyl-billing-release-auth064-20261112',sourceSha:sha}
});
const check=(changed={})=>assess064Readiness({...base,...changed});

test('A00 064: recognizes exact running 60/60 ledger without claiming release GO',()=>{
  const r=check();
  assert.equal(canonical064.length,60);
  assert.equal(MIGRATION_FILES[60],'065_g11_coupon_financial_ledger.sql');
  assert.equal(r.manifestCanonical064,true);
  assert.equal(r.productionSchemaStage,'ALREADY_064');
  assert.equal(r.liveLedgerVerified,true);
  assert.equal(r.sourceMatchesLiveCheckout,true);
  assert.equal(r.pairedBackupMarkerFresh,true);
  assert.deepEqual(r.pendingMigrations,[]);
  assert.equal(r.status,'HOLD_RELEASE_NOT_AUTHORIZED');
  assert.equal(r.productionGo,false);
  assert.equal(r.liveImageBuildProvenanceAttested,false);
  assert.equal(r.archiveRestoreAtExactSourceVerified,false);
  assert.ok(r.releaseBlockers.includes(
    'EXACT_SOURCE_SHA_INDEPENDENT_R2_DB_MEDIA_RESTORE_APPROVAL_REQUIRED'));
  assert.ok(r.releaseBlockers.includes(
    'CURRENT_SOURCE_14_CASE_PHYSICAL_MERCHANT_UAT_WITNESS_REQUIRED'));
});
test('A00 064: current main differs from deployed Auth064 checkout (known live reality)',()=>{
  const r=check({runtime:{...base.runtime,sourceSha:'b'.repeat(40)}});
  assert.equal(r.liveLedgerVerified,true);
  assert.equal(r.sourceMatchesLiveCheckout,false);
  assert.ok(r.releaseBlockers.includes('CURRENT_SOURCE_NOT_PROVEN_RUNNING_LIVE'));
  assert.equal(r.productionGo,false);
});
test('A00 064: remote main changes and stale local refs fail closed',()=>{
  for(const changes of [{sourceHead:'b'.repeat(40)},{remoteMain:'c'.repeat(40)},
    {trackedMain:'d'.repeat(40)}]){
    const r=check(changes);
    assert.equal(r.sourceAligned,false);
    assert.ok(r.releaseBlockers.includes('LATEST_MAIN_SHA_NOT_ALIGNED'));
    assert.equal(r.productionGo,false);
  }
});
test('A00 064: immutable 055 and 056-064 names or numeric lineage cannot drift',()=>{
  for(const manifest of [
    canonical064.slice(0,55),
    [...canonical064.slice(0,59),'064_forged.sql'],
    [...canonical064.slice(0,57),'062_duplicate.sql',...canonical064.slice(58)]
  ]){
    const r=check({manifest});
    assert.equal(r.manifestCanonical064,false);
    assert.ok(r.releaseBlockers.includes('CURRENT_064_MIGRATION_MANIFEST_INVALID'));
    assert.equal(r.productionGo,false);
  }
});
test('A00 064: forged checksum, unknown file, broken prefix and gaps block release',()=>{
  for(const delta of [
    {mismatch:[{file:'039_supplier_paid_return_receivables.sql'}]},
    {unknown:['999_unexpected.sql']},
    {prefix:'FAIL'},
    {recorded:59,pendingCount:0},
    {pendingCount:1,pending:['064_membership_row_lock_anchor.sql']},
    {status:'UNAVAILABLE'}
  ]){
    const r=check({ledger:{...base.ledger,...delta}});
    assert.equal(r.liveLedgerVerified,false);
    assert.ok(r.releaseBlockers.includes('LIVE_064_MIGRATION_LEDGER_INVALID_OR_INCOMPLETE'));
    assert.equal(r.productionGo,false);
  }
});
test('A00 064: exact pending post-039 suffix is observed but never migration authorized',()=>{
  const r=check({ledger:{...base.ledger,recorded:35,pendingCount:25,pending:canonical064.slice(35)}});
  assert.equal(r.productionSchemaStage,'PRE_MIGRATION_039');
  assert.equal(r.liveLedgerVerified,false);
  assert.equal(r.pendingMigrations.length,25);
  assert.equal(r.productionGo,false);
});
test('A00 064: stale, DB-only and zero-media backup reports remain HOLD',()=>{
  for(const backup of [
    {...base.backup,status:'STALE_OR_NOT_PROVEN'},
    {...base.backup,status:'FRESH_DB_ONLY_RESTORE_MARKER'},
    {...base.backup,mediaObjects:0},
    {...base.backup,activeMetadataReferences:0}
  ]){
    const r=check({backup});
    assert.equal(r.pairedBackupMarkerFresh,false);
    assert.ok(r.releaseBlockers.includes('FRESH_ENCRYPTED_DB_MEDIA_BACKUP_MARKER_MISSING'));
  }
});
test('A00 064: old 039 signed paperwork is not current Auth064 hardware witness',()=>{
  const r=check({hardware:{
    status:'EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW',count:14
  }});
  assert.equal(r.legacy039PhysicalPaperworkComplete,true);
  assert.equal(r.currentSourcePhysicalWitnessApproved,false);
  assert.ok(r.releaseBlockers.includes(
    'CURRENT_SOURCE_14_CASE_PHYSICAL_MERCHANT_UAT_WITNESS_REQUIRED'));
  assert.equal(r.productionGo,false);
});
test('A00 064: runtime missing, unhealthy or unexpected checkout never infers source match',()=>{
  for(const runtime of [
    {status:'UNAVAILABLE'},
    {...base.runtime,healthy:false},
    {...base.runtime,root:'/tmp/untrusted'},
    {...base.runtime,sourceSha:'bad-sha'}
  ]){
    const r=check({runtime});
    assert.equal(r.sourceMatchesLiveCheckout,false);
    assert.ok(r.releaseBlockers.includes('LIVE_RUNTIME_CHECKOUT_NOT_VERIFIED'));
  }
});
test('A00 064: even all synthetic evidence never approves real money or deployment',()=>{
  const r=check({hardware:{
    status:'EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW',count:14
  }});
  assert.equal(r.signedReleaseWindowApproved,false);
  assert.equal(r.dealerFinanceProviderActivationApproved,false);
  assert.equal(r.productionGo,false);
  assert.equal(r.productionDataModified,false);
  assert.equal(r.dockerRestarted,false);
  assert.equal(r.realFundsMoved,false);
  assert.equal(r.backupObjectModified,false);
});
