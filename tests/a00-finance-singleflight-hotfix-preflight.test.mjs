import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PINNED_FINANCE_HOTFIX as E,assessFinanceSingleflightHotfix as check}
  from '../scripts/a00-finance-singleflight-hotfix-preflight-readonly.mjs';

const seed=Object.freeze({
  parentSha:E.baseSha,candidateSha:E.candidateSha,changedFiles:E.changedFiles,
  webComponentsMatchMergedMain:true,
  imageId:E.candidateImage,revision:E.candidateSha,
  liveImage:E.liveImage,liveCheckout:E.liveCheckout,
  liveHead:E.baseSha,liveHealth:'healthy',
  candidateBackendHash:E.backendSha256,liveBackendHash:E.backendSha256,
  ledger:{status:'READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS',recorded:60,
    manifest:60,prefix:'PASS',pendingCount:0,pending:[],unknown:[],mismatch:[]},
  backup:{status:'FRESH_DB_MEDIA_RESTORE_MARKER',
    privateMediaJoinedRestoreEvidence:true,mediaObjects:1,
    activeMetadataReferences:1,latestUtc:'2026-11-12T03:25:01.132Z'}
});
const report=(diff={})=>check({...seed,...diff});
test('candidate exact pins match scoped two-file frontend hotfix',()=>{
  assert.equal(E.changedFiles.length,2);
  assert.ok(E.changedFiles.includes('web/retail/CashShifts.tsx'));
  assert.ok(E.changedFiles.includes('web/retail/SupplierPurchases.tsx'));
  assert.equal(report().sourceScopeVerified,true);
  assert.equal(report().candidateImageExact,true);
  assert.equal(report().backendParityVerified,true);
  assert.equal(report().liveMigration60Verified,true);
  assert.equal(report().pairedBackupMarkerFresh,true);
});
test('even perfect synthetic sources do not authorize running production',()=>{
  const v=report();
  assert.equal(v.status,'HOLD_RELEASE_NOT_AUTHORIZED');
  assert.equal(v.productionGo,false);
  assert.equal(v.independentExactCandidateR2RestoreApproved,false);
  assert.equal(v.signedReleaseRollbackWindowApproved,false);
  assert.equal(v.productionChanged,false);
  assert.equal(v.backupObjectsChanged,false);
  assert.ok(v.blockers.includes('EXACT_HOTFIX_SHA_INDEPENDENT_R2_DB_MEDIA_RECOVERY_SIGNOFF_REQUIRED'));
  assert.ok(v.blockers.includes('SIGNED_APP_ONLY_RELEASE_AND_ROLLBACK_WINDOW_REQUIRED'));
});
test('different SHA, parent, changed file or main parity refuses hotfix',()=>{
  for(const change of [
    {parentSha:'a'.repeat(40)},
    {candidateSha:'b'.repeat(40)},
    {changedFiles:[...E.changedFiles,'src/server.ts']},
    {changedFiles:E.changedFiles.slice(0,1)},
    {webComponentsMatchMergedMain:false}
  ]){
    const v=report(change);
    assert.equal(v.sourceScopeVerified,false);
    assert.ok(v.blockers.includes('HOTFIX_SOURCE_PARENT_SCOPE_OR_MAIN_PARITY_INVALID'));
  }
});
test('image ID or source revision drift blocks release',()=>{
  for(const change of [
    {imageId:'sha256:'+'a'.repeat(64)},
    {revision:E.baseSha},
    {imageId:null}
  ]){
    const v=report(change);
    assert.equal(v.candidateImageExact,false);
    assert.ok(v.blockers.includes('CANDIDATE_IMAGE_DIGEST_OR_REVISION_INVALID'));
  }
});
test('changed running Docker checkout, SHA, image or health is fail-closed',()=>{
  for(const change of [
    {liveImage:'sha256:'+'a'.repeat(64)},
    {liveCheckout:'/some/other/release'},
    {liveHead:'a'.repeat(40)},
    {liveHealth:'unhealthy'}
  ]){
    const v=report(change);
    assert.equal(v.runningBaseVerified,false);
    assert.ok(v.blockers.includes('RUNNING_PRODUCTION_BASE_CHANGED_RECHECK'));
  }
});
test('backend compiled byte mismatch blocks source-only release',()=>{
  for(const change of [
    {candidateBackendHash:'a'.repeat(64)},
    {liveBackendHash:'b'.repeat(64)}
  ]){
    const v=report(change);
    assert.equal(v.backendParityVerified,false);
    assert.ok(v.blockers.includes('BACKEND_BUNDLE_PARITY_INVALID'));
  }
});
test('unmatched or incomplete production SQL history never passes schema gate',()=>{
  for(const delta of [
    {manifest:61},{recorded:59},{prefix:'FAIL'},
    {pendingCount:1,pending:['064_missing.sql']},
    {unknown:['999_sql.sql']},{mismatch:[{file:'062_auth.sql'}]},
    {status:'UNAVAILABLE'}
  ]){
    const v=report({ledger:{...seed.ledger,...delta}});
    assert.equal(v.liveMigration60Verified,false);
    assert.ok(v.blockers.includes('LIVE_CANONICAL_060_LEDGER_INVALID'));
  }
});
test('R2 marker alone is not certificate; stale or unpaired marker adds HOLD',()=>{
  for(const backup of [
    {...seed.backup,status:'STALE_OR_NOT_PROVEN'},
    {...seed.backup,privateMediaJoinedRestoreEvidence:false},
    {...seed.backup,mediaObjects:0},
    {...seed.backup,activeMetadataReferences:0},null
  ]){
    const v=report({backup});
    assert.equal(v.pairedBackupMarkerFresh,false);
    assert.ok(v.blockers.includes('PAIRED_ENCRYPTED_DB_MEDIA_BACKUP_MARKER_INVALID'));
  }
});
test('different G11/065 recovery SHA is not silently accepted for this web fix',()=>{
  const v=report();
  assert.equal(v.g11065OtherShaRecoveryDoesNotAuthorizeThisHotfix,true);
  assert.equal(v.independentExactCandidateR2RestoreApproved,false);
  assert.equal(v.financeMerchantPhysicalWitnessApproved,false);
  assert.ok(v.blockers.includes('FINANCE_OWNER_CASH_SETTLEMENT_WITNESS_PENDING'));
});
test('inspection never posts payment, deploys Docker, or changes R2 backups',()=>{
  const v=report();
  assert.equal(v.dockerRestarted,false);
  assert.equal(v.realFundsMoved,false);
  assert.equal(v.productionChanged,false);
  assert.equal(v.backupObjectsChanged,false);
});
