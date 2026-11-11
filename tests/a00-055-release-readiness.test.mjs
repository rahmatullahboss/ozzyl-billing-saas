import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {assess055Readiness} from '../scripts/a00-055-release-readiness-readonly.mjs';

const sha='a'.repeat(40);
const legacyManifest=MIGRATION_FILES.slice(0,51);
const base={
  sourceHead:sha,trackedMain:sha,remoteMain:sha,manifest:legacyManifest,
  ledger:{
    status:'READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS',manifest:51,
    recorded:35,pendingCount:16,pending:legacyManifest.slice(35),
    unknown:[],mismatch:[],prefix:'PASS'
  },
  backup:{
    status:'FRESH_DB_MEDIA_RESTORE_MARKER',privateMediaJoinedRestoreEvidence:true,
    mediaObjects:1,activeMetadataReferences:1,latestUtc:'2026-11-11T08:39:46.541Z'
  },
  hardware:{status:'HOLD_MERCHANT_UAT_NOT_SUPPLIED',count:0}
};
const assess=(changes={})=>assess055Readiness({...base,...changes});
test('CP89: exact 039 source ledger and canonical pending sixteen identified, no release GO',()=>{
  const r=assess();
  assert.equal(r.productionSchemaStage,'PRE_MIGRATION_039');
  assert.equal(r.pendingMigrations.length,16);
  assert.equal(r.pendingMigrations[0],'040_dealer_control_plane.sql');
  assert.equal(r.pendingMigrations.at(-1),'055_cogs_evidence_sidecar.sql');
  assert.equal(r.productionGo,false);
  assert.equal(r.productionDataModified,false);
  assert.equal(r.dockerRestarted,false);
  assert.equal(r.realFundsMoved,false);
  assert.ok(r.releaseBlockers.includes('PHYSICAL_MERCHANT_UAT_14_CASE_EVIDENCE_MISSING'));
});
test('CP89: even complete physical paperwork cannot self-certify independent review',()=>{
  const r=assess({hardware:{status:'EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW',count:14}});
  assert.equal(r.hardwareDocumentComplete,true);
  assert.equal(r.merchantWitnessApproved,false);
  assert.equal(r.productionGo,false);
  assert.ok(r.releaseBlockers.includes('INDEPENDENT_PHYSICAL_WITNESS_REVIEW_REQUIRED'));
});
test('CP89: source SHA must match the tracked main without assuming old regression applies',()=>{
  const r=assess({sourceHead:'b'.repeat(40)});
  assert.equal(r.sourceAligned,false);
  assert.ok(r.releaseBlockers.includes('LATEST_MAIN_NOT_RECONFIRMED'));
});
test('CP89: stale local main ref versus remote GitHub main blocks release',()=>{
  const r=assess({remoteMain:'c'.repeat(40)});
  assert.equal(r.sourceAligned,false);
  assert.ok(r.releaseBlockers.includes('LATEST_MAIN_NOT_RECONFIRMED'));
  assert.equal(r.productionGo,false);
});
test('CP89: changed canonical number or duplicate version is blocked',()=>{
  const modified=[...legacyManifest];
  modified[50]='055_incorrect.sql';
  const r=assess({manifest:modified});
  assert.equal(r.productionSchemaStage,'INVALID_OR_UNVERIFIED');
  assert.ok(r.releaseBlockers.includes('MIGRATION_MANIFEST_NOT_CANONICAL_051_OR_054'));
  assert.equal(r.productionGo,false);
});
test('CP89: unexpected historical ledger, checksum mismatch and broken prefix block',()=>{
  for(const change of [{unknown:['040_fake.sql']},{mismatch:[{file:'039_supplier_paid_return_receivables.sql'}]},{prefix:'FAIL'}]){
    const r=assess({ledger:{...base.ledger,...change}});
    assert.ok(r.releaseBlockers.includes('LIVE_MIGRATION_LEDGER_NOT_EXPECTED_PREFIX'));
    assert.equal(r.productionGo,false);
  }
});
test('CP89: pending list must be the exact manifest suffix, not just a count',()=>{
  const r=assess({ledger:{...base.ledger,pending:[...base.ledger.pending].reverse()}});
  assert.equal(r.productionSchemaStage,'INVALID_OR_UNVERIFIED');
  assert.equal(r.productionGo,false);
});
test('CP89: stale, database-only and zero-media backup markers fail closed',()=>{
  for(const b of [
    {...base.backup,status:'STALE_OR_NOT_PROVEN'},
    {...base.backup,status:'FRESH_DB_ONLY_RESTORE_MARKER'},
    {...base.backup,mediaObjects:0},
    {...base.backup,activeMetadataReferences:0}
  ]){
    const r=assess({backup:b});
    assert.ok(r.releaseBlockers.includes('FRESH_PAIRED_BACKUP_MARKER_MISSING'));
  }
});
test('CP89: already migrated 055 ledger is recognized but not certified as a deployment',()=>{
  const r=assess({ledger:{...base.ledger,recorded:51,pendingCount:0,pending:[]}});
  assert.equal(r.productionSchemaStage,'ALREADY_055');
  assert.equal(r.productionGo,false);
  assert.equal(r.pendingMigrations.length,0);
});
test('CP89: missing/read-unavailable ledger fails closed and reports no production mutations',()=>{
  const r=assess({ledger:{status:'UNAVAILABLE'}});
  assert.equal(r.productionSchemaStage,'INVALID_OR_UNVERIFIED');
  assert.equal(r.productionGo,false);
  assert.equal(r.dockerRestarted,false);
});
test('CP89: even perfect synthetic paperwork cannot authorize payment provider or release',()=>{
  const r=assess({hardware:{status:'EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW',count:14}});
  assert.equal(r.dealerFinanceProviderActivationApproved,false);
  assert.equal(r.signedReleaseWindowApproved,false);
  assert.equal(r.archiveRestoreAtExactSourceVerified,false);
  assert.equal(r.status,'HOLD_RELEASE_NOT_AUTHORIZED');
});

const extendedLedger={
  ...base.ledger,
  manifest:54,
  recorded:35,
  pendingCount:19,
  pending:MIGRATION_FILES.slice(35)
};
const assessExtended=(changes={})=>assess055Readiness({
  ...base,manifest:MIGRATION_FILES,ledger:extendedLedger,...changes
});

test('G11: 054-schema candidate identifies the exact 039-to-058 nineteen-file prefix and always HOLDs',()=>{
  const r=assessExtended();
  assert.equal(r.status,'HOLD_RELEASE_NOT_AUTHORIZED');
  assert.equal(r.productionGo,false);
  assert.equal(r.productionSchemaStage,'PRE_MIGRATION_039');
  assert.equal(r.manifestCount,54);
  assert.equal(r.pendingMigrations.length,19);
  assert.equal(r.pendingMigrations[0],'040_dealer_control_plane.sql');
  assert.deepEqual(r.pendingMigrations.slice(-3),[
    '056_dealer_platform_acl_lockdown.sql',
    '057_dealer_platform_dedicated_role.sql',
    '058_dealer_verified_identity_lock.sql'
  ]);
  assert.equal(r.merchantWitnessApproved,false);
  assert.equal(r.signedReleaseWindowApproved,false);
  assert.equal(r.archiveRestoreAtExactSourceVerified,false);
});

test('G11: fully applied 058 ledger is identifiable but never authorizes release',()=>{
  const r=assessExtended({
    ledger:{...extendedLedger,recorded:54,pendingCount:0,pending:[]},
    hardware:{status:'EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW',count:14}
  });
  assert.equal(r.productionSchemaStage,'ALREADY_058');
  assert.equal(r.productionGo,false);
  assert.equal(r.pendingMigrations.length,0);
  assert.equal(r.hardwareDocumentComplete,true);
  assert.equal(r.merchantWitnessApproved,false);
});

test('G11: partial 055 live ledger against 058 candidate is not a valid release state',()=>{
  const r=assessExtended({
    ledger:{...extendedLedger,recorded:51,pendingCount:3,pending:MIGRATION_FILES.slice(51)}
  });
  assert.equal(r.productionSchemaStage,'INVALID_OR_UNVERIFIED');
  assert.ok(r.releaseBlockers.includes('LIVE_MIGRATION_LEDGER_NOT_EXPECTED_PREFIX'));
  assert.equal(r.productionGo,false);
});

test('G11: unexpected or reordered 056–058 security SQL is rejected',()=>{
  for(const incorrect of [
    [...MIGRATION_FILES.slice(0,53),'058_unsafe_owner_grant.sql'],
    [...MIGRATION_FILES.slice(0,51),...MIGRATION_FILES.slice(51).reverse()],
    [...MIGRATION_FILES.slice(0,53),'056_dealer_platform_acl_lockdown.sql']
  ]){
    const r=assessExtended({manifest:incorrect});
    assert.equal(r.productionSchemaStage,'INVALID_OR_UNVERIFIED');
    assert.ok(r.releaseBlockers.includes('MIGRATION_MANIFEST_NOT_CANONICAL_051_OR_054'));
  }
});

test('G11: 51-ledger with 54-manifest or forged 54-ledger with 51-manifest fail closed',()=>{
  const malformed=[
    assessExtended({ledger:{...base.ledger}}),
    assess({ledger:{...extendedLedger}})
  ];
  for(const r of malformed){
    assert.equal(r.productionSchemaStage,'INVALID_OR_UNVERIFIED');
    assert.equal(r.productionGo,false);
  }
});

test('G11: extra 059 migration cannot silently become approved by this gate',()=>{
  const r=assessExtended({manifest:[...MIGRATION_FILES,'059_unreviewed.sql']});
  assert.ok(r.releaseBlockers.includes('MIGRATION_MANIFEST_NOT_CANONICAL_051_OR_054'));
  assert.equal(r.productionGo,false);
});

test('G11: unverified backup marker or stale branch SHA never self-certifies 054 lineage',()=>{
  for(const r of [
    assessExtended({backup:{...base.backup,privateMediaJoinedRestoreEvidence:false}}),
    assessExtended({sourceHead:'b'.repeat(40)}),
    assessExtended({ledger:{...extendedLedger,pending:[...extendedLedger.pending].reverse()}})
  ])assert.equal(r.productionGo,false);
  assert.ok(assessExtended({backup:{...base.backup,mediaObjects:0}})
    .releaseBlockers.includes('FRESH_PAIRED_BACKUP_MARKER_MISSING'));
});
