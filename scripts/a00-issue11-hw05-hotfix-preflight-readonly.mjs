/**
 * A00 / Issue #11 HW05: scoped web-only release candidate preflight.
 *
 * This is READ-ONLY with respect to production. The only container it may run
 * is an ephemeral --rm --network none --read-only candidate image to hash one
 * static compiled backend file. No database writes, migrations, deploys, R2
 * operations, financial actions, approvals or background work.
 *
 * Not a deployment authorization: always fail-closed with exit code 2.
 */
import {spawnSync} from 'node:child_process';
import {lstat} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const EXPECTED_HW05=Object.freeze({
  candidateSha:'33e47e0b2b80e6e769c1738569e2840a0394d72f',
  baseSha:'df4f2ae26f8b743da01e421365a6b513a23cbb54',
  candidateTag:'ozzyl-billing:qa-issue11-hw05-33e47e0',
  candidateImage:'sha256:9f77fa2f79792281b1479328d0d2d49fdc4f9081f0af40b111940099c276e490',
  observedLiveImage:'sha256:6915c04a21a3cb30ad103c860b197a9d25cb959cb8ba12d83b677be82dc4e89a',
  liveCheckout:'/data/pos/ozzyl-billing-release-g11coupon-20261112',
  baselineBackendSha256:'3040d167ed1feaa3fb62dc09ecc6f5f229884fba1603034dcfefdf1d18460c0e'
});
const SCOPE=[
  'browser-tests/hardware-scanner-diagnostic.spec.ts',
  'docs/pos-next-agents-20261109/31-ISSUE11-HW05-HID-SCANNER-DIAGNOSTIC-20261112-BN.md',
  'web/__qa__/hardware-self-test-harness.tsx',
  'web/i18n.tsx',
  'web/retail/HardwareSelfTest.tsx'
].sort();
const HEX64=/^[a-f0-9]{64}$/;
const IMAGE=/^sha256:[a-f0-9]{64}$/;
function safeRun(executable,args,cwd=root){
  const r=spawnSync(executable,args,{cwd,encoding:'utf8',maxBuffer:2*1024*1024,timeout:30000});
  if(r.error||r.status!==0)throw Error('READ_ONLY_PROBE_UNAVAILABLE');
  return r.stdout.trim();
}
function attempt(fn){try{return fn();}catch{return null;}}
function backendHash(line){
  const value=typeof line==='string'?line.split(/\s+/)[0]:null;
  return typeof value==='string'&&HEX64.test(value)?value:null;
}
function parsedJson(line){
  try{return JSON.parse((line??'').split(/\r?\n/).filter(Boolean).at(-1));}
  catch{return null;}
}
const unique=(xs)=>[...new Set(xs)];

/** Pure, synthetic-testable; never asserts that a real merchant or R2 restore signed off. */
export function assessHw05Hotfix(o){
  const scopeMatches=o.parentSha===EXPECTED_HW05.baseSha&&
    o.candidateSha===EXPECTED_HW05.candidateSha&&
    JSON.stringify([...(o.changedFiles??[])].sort())===JSON.stringify(SCOPE);
  const candidateImageExact=o.candidateImage===EXPECTED_HW05.candidateImage&&
    o.candidateRevision===EXPECTED_HW05.candidateSha&&
    IMAGE.test(o.candidateImage??'');
  const liveSourceObserved=o.liveImage===EXPECTED_HW05.observedLiveImage&&
    o.liveCheckout===EXPECTED_HW05.liveCheckout&&
    o.liveSourceSha===EXPECTED_HW05.baseSha&&o.liveHealth==='healthy';
  const backendParity=o.candidateBackendSha===EXPECTED_HW05.baselineBackendSha256&&
    o.liveBackendSha===EXPECTED_HW05.baselineBackendSha256;
  const schemaCompatible=o.ledger?.status==='READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS'&&
    o.ledger?.manifest===60&&o.ledger?.recorded===60&&
    o.ledger?.prefix==='PASS'&&o.ledger?.pendingCount===0&&
    Array.isArray(o.ledger.pending)&&o.ledger.pending.length===0&&
    Array.isArray(o.ledger.unknown)&&o.ledger.unknown.length===0&&
    Array.isArray(o.ledger.mismatch)&&o.ledger.mismatch.length===0;
  const backupMarkerFresh=o.backup?.status==='FRESH_DB_MEDIA_RESTORE_MARKER'&&
    o.backup?.privateMediaJoinedRestoreEvidence===true&&
    Number.isSafeInteger(o.backup?.mediaObjects)&&o.backup.mediaObjects>0&&
    Number.isSafeInteger(o.backup?.activeMetadataReferences)&&
    o.backup.activeMetadataReferences>0;
  const blockers=unique([
    ...(!scopeMatches?['CANDIDATE_SOURCE_SCOPE_OR_PARENT_MISMATCH']:[]),
    ...(!candidateImageExact?['CANDIDATE_IMAGE_REVISION_OR_DIGEST_MISMATCH']:[]),
    ...(!liveSourceObserved?['RUNNING_IMAGE_OR_CHECKOUT_CHANGED_REVALIDATE']:[]),
    ...(!backendParity?['CANDIDATE_BACKEND_BUNDLE_PARITY_FAILED']:[]),
    ...(!schemaCompatible?['LIVE_MIGRATION_060_CHECKSUM_GATE_FAILED']:[]),
    ...(!backupMarkerFresh?['PAIRED_R2_BACKUP_MARKER_STALE_OR_MISSING']:[]),
    ...(!o.uatDirectoryExists?['SIGNED_MERCHANT_UAT_DIRECTORY_NOT_PRESENT']:[]),
    'EXACT_CANDIDATE_SHA_INDEPENDENT_R2_DB_MEDIA_RESTORE_SIGNOFF_MISSING',
    'RELEASE_AND_ROLLBACK_WINDOW_NOT_SIGNED',
    'CURRENT_HW05_MERCHANT_PRINTER_SCANNER_WITNESS_PENDING',
    'LIVE_IMAGE_PROMOTION_NOT_AUTHORIZED'
  ]);
  return {
    status:'HOLD_RELEASE_NOT_AUTHORIZED',candidateSha:EXPECTED_HW05.candidateSha,
    baseSha:EXPECTED_HW05.baseSha,reviewCheckoutSha:o.reviewCheckoutSha??null,
    candidateImageId:o.candidateImage??null,liveImageId:o.liveImage??null,
    candidateSourceScopeVerified:scopeMatches,candidateImageExact,
    runningBaseVerified:liveSourceObserved,backendBundleParityVerified:backendParity,
    liveSchema060Verified:schemaCompatible,pairedBackupMarkerFresh:backupMarkerFresh,
    backupMarkerUtc:o.backup?.latestUtc??null,
    signedMerchantUatDirectoryFound:!!o.uatDirectoryExists,
    candidateExactShaR2RestoreSigned:false,signedReleaseWindowApproved:false,
    hardwareWitnessApproved:false,productionGo:false,productionChanged:false,
    dockerRestarted:false,realFundsMoved:false,blockers
  };
}

async function probe(){
  const parentSha=attempt(()=>safeRun('git',['rev-parse',EXPECTED_HW05.candidateSha+'^']));
  const changedFiles=attempt(()=>safeRun('git',['diff','--name-only',
    EXPECTED_HW05.baseSha,EXPECTED_HW05.candidateSha]).split('\n').filter(Boolean));
  const candidateImage=attempt(()=>safeRun('docker',['image','inspect',
    EXPECTED_HW05.candidateTag,'--format','{{.Id}}']));
  const candidateRevision=attempt(()=>safeRun('docker',['image','inspect',
    EXPECTED_HW05.candidateTag,'--format',
    '{{index .Config.Labels "org.opencontainers.image.revision"}}']));
  const liveImage=attempt(()=>safeRun('docker',['inspect','ozzyl-billing-app-1',
    '--format','{{.Image}}']));
  const liveCheckout=attempt(()=>safeRun('docker',['inspect','ozzyl-billing-app-1',
    '--format','{{index .Config.Labels "com.docker.compose.project.working_dir"}}']));
  const liveHealth=attempt(()=>safeRun('docker',['inspect','ozzyl-billing-app-1',
    '--format','{{.State.Health.Status}}']));
  const liveSourceSha=liveCheckout===EXPECTED_HW05.liveCheckout?
    attempt(()=>safeRun('git',['rev-parse','HEAD'],liveCheckout)):null;
  const candidateBackendSha=backendHash(attempt(()=>safeRun('docker',[
    'run','--rm','--network','none','--read-only','--entrypoint','sha256sum',
    EXPECTED_HW05.candidateTag,'/app/dist/server/server.js'
  ])));
  const liveBackendSha=backendHash(attempt(()=>safeRun('docker',[
    'exec','ozzyl-billing-app-1','sha256sum','/app/dist/server/server.js'
  ])));
  // Use the isolated QA checkout's installed tsx. The running release checkout
  // deliberately lacks dev/test dependencies and must never be modified here.
  const ledger=liveCheckout===EXPECTED_HW05.liveCheckout?
    parsedJson(attempt(()=>safeRun(process.execPath,['--import','tsx',
      'scripts/a00-inspect-deployed-ledger-readonly.mjs'],root))):null;
  const backup=liveCheckout===EXPECTED_HW05.liveCheckout?
    parsedJson(attempt(()=>safeRun(process.execPath,[
      'scripts/a00-audit-backup-freshness-readonly.mjs'],liveCheckout))):null;
  let uatDirectoryExists=false;
  try{
    const stat=await lstat('/data/pos/ozzyl-billing-release-uat');
    uatDirectoryExists=stat.isDirectory()&&!stat.isSymbolicLink();
  }catch{ /* Missing evidence never becomes PASS */ }
  return {candidateSha:EXPECTED_HW05.candidateSha,parentSha,changedFiles,
    candidateImage,candidateRevision,liveImage,liveCheckout,liveHealth,
    liveSourceSha,candidateBackendSha,liveBackendSha,ledger,backup,
    uatDirectoryExists,reviewCheckoutSha:attempt(()=>safeRun('git',['rev-parse','HEAD']))};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.env.NODE_ENV==='production')throw Error('Do not run from production runtime');
  const output=assessHw05Hotfix(await probe());
  console.log(JSON.stringify(output));
  process.exitCode=2; // Inspection can never grant deployment authorization.
}
