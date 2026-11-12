import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EXPECTED_HW05,assessHw05Hotfix} from
  '../scripts/a00-issue11-hw05-hotfix-preflight-readonly.mjs';

const scope=[
 'browser-tests/hardware-scanner-diagnostic.spec.ts',
 'docs/pos-next-agents-20261109/31-ISSUE11-HW05-HID-SCANNER-DIAGNOSTIC-20261112-BN.md',
 'web/__qa__/hardware-self-test-harness.tsx',
 'web/i18n.tsx',
 'web/retail/HardwareSelfTest.tsx'
].sort();
const valid=Object.freeze({
 candidateSha:EXPECTED_HW05.candidateSha,parentSha:EXPECTED_HW05.baseSha,
 changedFiles:scope,candidateImage:EXPECTED_HW05.candidateImage,
 candidateRevision:EXPECTED_HW05.candidateSha,
 liveImage:EXPECTED_HW05.observedLiveImage,liveCheckout:EXPECTED_HW05.liveCheckout,
 liveSourceSha:EXPECTED_HW05.baseSha,liveHealth:'healthy',
 candidateBackendSha:EXPECTED_HW05.baselineBackendSha256,
 liveBackendSha:EXPECTED_HW05.baselineBackendSha256,
 ledger:{status:'READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS',recorded:60,manifest:60,
  prefix:'PASS',pendingCount:0,pending:[],unknown:[],mismatch:[]},
 backup:{status:'FRESH_DB_MEDIA_RESTORE_MARKER',
  privateMediaJoinedRestoreEvidence:true,
  mediaObjects:1,activeMetadataReferences:1,
  latestUtc:'2026-11-12T03:25:01.132Z'},
 uatDirectoryExists:false,reviewCheckoutSha:'a'.repeat(40)
});
const assess=override=>assessHw05Hotfix({...valid,...override});
const invalidHas=(report,blocker)=>assert.ok(report.blockers.includes(blocker),blocker);

test('HW05: verified image, exact web-only scope, backend/schema/backup PASS but no GO',()=>{
 const r=assess({});
 assert.equal(r.candidateSourceScopeVerified,true);
 assert.equal(r.candidateImageExact,true);
 assert.equal(r.runningBaseVerified,true);
 assert.equal(r.backendBundleParityVerified,true);
 assert.equal(r.liveSchema060Verified,true);
 assert.equal(r.pairedBackupMarkerFresh,true);
 assert.equal(r.status,'HOLD_RELEASE_NOT_AUTHORIZED');
 assert.equal(r.productionGo,false);
 assert.equal(r.candidateExactShaR2RestoreSigned,false);
 assert.equal(r.signedReleaseWindowApproved,false);
 invalidHas(r,'EXACT_CANDIDATE_SHA_INDEPENDENT_R2_DB_MEDIA_RESTORE_SIGNOFF_MISSING');
});
test('HW05: another source parent, extra SQL or missing UI file blocks exact hotfix',()=>{
 for(const input of [
  {parentSha:'b'.repeat(40)},
  {candidateSha:'c'.repeat(40)},
  {changedFiles:[...scope,'sql/065_g11_coupon_financial_ledger.sql']},
  {changedFiles:scope.filter(x=>!x.includes('HardwareSelfTest.tsx'))}
 ]){
  const r=assess(input);
  assert.equal(r.candidateSourceScopeVerified,false);
  invalidHas(r,'CANDIDATE_SOURCE_SCOPE_OR_PARENT_MISMATCH');
  assert.equal(r.productionGo,false);
 }
});
test('HW05: changed image ID or OCI revision is never accepted',()=>{
 for(const input of [
   {candidateImage:'sha256:'+'b'.repeat(64)},
   {candidateImage:'not-digest'},
   {candidateRevision:'e'.repeat(40)},
   {candidateImage:null}
 ]){
   const r=assess(input);
   assert.equal(r.candidateImageExact,false);
   invalidHas(r,'CANDIDATE_IMAGE_REVISION_OR_DIGEST_MISMATCH');
 }
});
test('HW05: a concurrent runtime deploy or unhealthy app forces fresh review',()=>{
 for(const input of [
  {liveImage:'sha256:'+'b'.repeat(64)},
  {liveCheckout:'/tmp/not-production'},
  {liveSourceSha:'e'.repeat(40)},
  {liveHealth:'unhealthy'}
 ]){
  const r=assess(input);
  assert.equal(r.runningBaseVerified,false);
  invalidHas(r,'RUNNING_IMAGE_OR_CHECKOUT_CHANGED_REVALIDATE');
 }
});
test('HW05: both backend digests must match the baseline artifact',()=>{
 for(const input of [
  {candidateBackendSha:'b'.repeat(64)},
  {liveBackendSha:'c'.repeat(64)},
  {candidateBackendSha:null}
 ]){
  const r=assess(input);
  assert.equal(r.backendBundleParityVerified,false);
  invalidHas(r,'CANDIDATE_BACKEND_BUNDLE_PARITY_FAILED');
 }
});
test('HW05: pending migrations, tampering and invalid ledger hold despite verified image',()=>{
 const options=[
  {manifest:61},{recorded:59},
  {pendingCount:1,pending:['065_g11_coupon_financial_ledger.sql']},
  {mismatch:[{file:'060_fake.sql'}]},
  {unknown:['999_unknown.sql']},
  {prefix:'FAIL'},
  {status:'HOLD_LEDGER_INVALID'}
 ];
 for(const delta of options){
  const r=assess({ledger:{...valid.ledger,...delta}});
  assert.equal(r.liveSchema060Verified,false);
  invalidHas(r,'LIVE_MIGRATION_060_CHECKSUM_GATE_FAILED');
 }
});
test('HW05: stale, DB-only and absent media backups never grant release',()=>{
 for(const delta of [
  {status:'STALE_OR_NOT_PROVEN'},
  {status:'FRESH_DB_ONLY_RESTORE_MARKER'},
  {mediaObjects:0},{activeMetadataReferences:0},
  {privateMediaJoinedRestoreEvidence:false}
 ]){
  const r=assess({backup:{...valid.backup,...delta}});
  assert.equal(r.pairedBackupMarkerFresh,false);
  invalidHas(r,'PAIRED_R2_BACKUP_MARKER_STALE_OR_MISSING');
 }
});
test('HW05: even a present UAT directory is not a signature or hardware witness',()=>{
 const r=assess({uatDirectoryExists:true});
 assert.equal(r.signedMerchantUatDirectoryFound,true);
 assert.equal(r.candidateExactShaR2RestoreSigned,false);
 assert.equal(r.signedReleaseWindowApproved,false);
 assert.equal(r.hardwareWitnessApproved,false);
 assert.equal(r.productionGo,false);
 invalidHas(r,'CURRENT_HW05_MERCHANT_PRINTER_SCANNER_WITNESS_PENDING');
});
test('HW05: preflight source is production-read-only and cannot self-approve',()=>{
 const source=readFileSync(new URL(
  '../scripts/a00-issue11-hw05-hotfix-preflight-readonly.mjs',import.meta.url),'utf8');
 for(const fragment of [
  "'--network','none'","'--read-only'","'--rm'",
  "process.exitCode=2","NODE_ENV==='production'",
  "productionChanged:false","realFundsMoved:false",
  "EXACT_CANDIDATE_SHA_INDEPENDENT_R2_DB_MEDIA_RESTORE_SIGNOFF_MISSING",
  "RELEASE_AND_ROLLBACK_WINDOW_NOT_SIGNED"
 ])assert.ok(source.includes(fragment),'missing safety invariant: '+fragment);
 assert.ok(!source.includes("docker compose up"));
 assert.ok(!source.includes("r2 object put"));
 assert.ok(!source.includes("db:migrate"));
});
