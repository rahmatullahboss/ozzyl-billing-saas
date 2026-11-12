/**
 * A00 — finance Cash Shift / Supplier Return single-flight source preflight.
 * READ-ONLY: never deploy, migrate, restore R2, approve payments, or change
 * production image. Always exits 2 when executed as a CLI.
 */
import {spawnSync} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const PINNED_FINANCE_HOTFIX=Object.freeze({
  baseSha:'8da2013d5b49895d9f3682a0248b01c1f0703b01',
  candidateSha:'27f9d44ff6490d10e07feaf4505e6f39a86ecc31',
  candidateTag:'ozzyl-billing:qa-g11owner-finance-singleflight-27f9d44',
  candidateImage:'sha256:b2c4ee315bb8fe8bb07bd5842a5e91333d31906b86b8a882c2031c3afff394c1',
  liveImage:'sha256:7c5b873ca299c3840cddddce500431115944bb692bcf2412151bd9fb5fed961c',
  liveCheckout:'/data/pos/ozzyl-billing-release-g11owner-20261112',
  backendSha256:'e952905f6bb8097ac40e45b6000528f55790d69e16837549755f8ff3b3234a44',
  changedFiles:['web/retail/CashShifts.tsx','web/retail/SupplierPurchases.tsx']
});
const sha64=/^[a-f0-9]{64}$/;
function run(program,args,{cwd=root}={}){
  const x=spawnSync(program,args,{cwd,encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024});
  if(x.error||x.status!==0)throw Error('READONLY_PROBE_UNAVAILABLE');
  return x.stdout.trim();
}
function attempt(fn){try{return fn();}catch{return null;}}
function asHash(v){
  const h=typeof v==='string'?v.split(/\s+/)[0]:null;
  return h&&sha64.test(h)?h:null;
}
function jsonResult(v){
  if(typeof v!=='string')return null;
  try{return JSON.parse(v.split(/\r?\n/).filter(Boolean).at(-1));}
  catch{return null;}
}
export function assessFinanceSingleflightHotfix(p){
  const e=PINNED_FINANCE_HOTFIX;
  const files=[...(p.changedFiles??[])].sort();
  const scope= p.parentSha===e.baseSha &&
    p.candidateSha===e.candidateSha &&
    JSON.stringify(files)===JSON.stringify([...e.changedFiles].sort()) &&
    p.webComponentsMatchMergedMain===true;
  const imageExact=p.imageId===e.candidateImage &&
    p.revision===e.candidateSha;
  const currentLive=p.liveImage===e.liveImage &&
    p.liveCheckout===e.liveCheckout &&
    p.liveHead===e.baseSha &&
    p.liveHealth==='healthy';
  const backendParity=p.candidateBackendHash===e.backendSha256 &&
    p.liveBackendHash===e.backendSha256;
  const d=p.ledger;
  const ledgerValid=d?.status==='READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS' &&
    d.manifest===60&&d.recorded===60&&d.prefix==='PASS'&&d.pendingCount===0&&
    Array.isArray(d.pending)&&d.pending.length===0&&
    Array.isArray(d.unknown)&&d.unknown.length===0&&
    Array.isArray(d.mismatch)&&d.mismatch.length===0;
  const b=p.backup;
  const pairedMarker=b?.status==='FRESH_DB_MEDIA_RESTORE_MARKER'&&
    b.privateMediaJoinedRestoreEvidence===true&&
    Number.isSafeInteger(b.mediaObjects)&&b.mediaObjects>0&&
    Number.isSafeInteger(b.activeMetadataReferences)&&
    b.activeMetadataReferences>0;
  const blockers=[
    ...(!scope?['HOTFIX_SOURCE_PARENT_SCOPE_OR_MAIN_PARITY_INVALID']:[]),
    ...(!imageExact?['CANDIDATE_IMAGE_DIGEST_OR_REVISION_INVALID']:[]),
    ...(!currentLive?['RUNNING_PRODUCTION_BASE_CHANGED_RECHECK']:[]),
    ...(!backendParity?['BACKEND_BUNDLE_PARITY_INVALID']:[]),
    ...(!ledgerValid?['LIVE_CANONICAL_060_LEDGER_INVALID']:[]),
    ...(!pairedMarker?['PAIRED_ENCRYPTED_DB_MEDIA_BACKUP_MARKER_INVALID']:[]),
    'EXACT_HOTFIX_SHA_INDEPENDENT_R2_DB_MEDIA_RECOVERY_SIGNOFF_REQUIRED',
    'SIGNED_APP_ONLY_RELEASE_AND_ROLLBACK_WINDOW_REQUIRED',
    'FINANCE_OWNER_CASH_SETTLEMENT_WITNESS_PENDING',
    'PRODUCTION_DEPLOYMENT_NOT_AUTHORIZED'
  ];
  return {
    status:'HOLD_RELEASE_NOT_AUTHORIZED',candidateSha:e.candidateSha,
    baseSha:e.baseSha,sourceScopeVerified:scope,candidateImageExact:imageExact,
    runningBaseVerified:currentLive,backendParityVerified:backendParity,
    liveMigration60Verified:ledgerValid,pairedBackupMarkerFresh:pairedMarker,
    backupMarkerUtc:b?.latestUtc??null,
    g11065OtherShaRecoveryDoesNotAuthorizeThisHotfix:true,
    independentExactCandidateR2RestoreApproved:false,
    signedReleaseRollbackWindowApproved:false,
    financeMerchantPhysicalWitnessApproved:false,
    productionGo:false,productionChanged:false,
    dockerRestarted:false,realFundsMoved:false,backupObjectsChanged:false,
    blockers
  };
}
function observe(){
  const e=PINNED_FINANCE_HOTFIX;
  const changedFiles=attempt(()=>run('git',['diff','--name-only',e.baseSha,e.candidateSha])
    .split(/\r?\n/).filter(Boolean));
  const parentSha=attempt(()=>run('git',['rev-parse',e.candidateSha+'^']));
  const webComponentsMatchMergedMain=attempt(()=>run('git',['diff','--quiet',
    e.candidateSha,'origin/main','--',...e.changedFiles]))=== '';// git diff --quiet emits no output
  const imageId=attempt(()=>run('docker',['image','inspect',e.candidateTag,
    '--format','{{.Id}}']));
  const revision=attempt(()=>run('docker',['image','inspect',e.candidateTag,
    '--format','{{index .Config.Labels "org.opencontainers.image.revision"}}']));
  const liveImage=attempt(()=>run('docker',['inspect','ozzyl-billing-app-1',
    '--format','{{.Image}}']));
  const liveHealth=attempt(()=>run('docker',['inspect','ozzyl-billing-app-1',
    '--format','{{.State.Health.Status}}']));
  const liveCheckout=attempt(()=>run('docker',['inspect','ozzyl-billing-app-1',
    '--format','{{index .Config.Labels "com.docker.compose.project.working_dir"}}']));
  const liveHead=liveCheckout===e.liveCheckout?
    attempt(()=>run('git',['-C',liveCheckout,'rev-parse','HEAD'])):null;
  const candidateBackendHash=asHash(attempt(()=>run('docker',[
    'run','--rm','--network','none','--read-only','--entrypoint','sha256sum',
    e.candidateTag,'/app/dist/server/server.js'])));
  const liveBackendHash=asHash(attempt(()=>run('docker',[
    'exec','ozzyl-billing-app-1','sha256sum','/app/dist/server/server.js'])));
  const ledger=jsonResult(attempt(()=>run(process.execPath,['--import','tsx',
    'scripts/a00-inspect-deployed-ledger-readonly.mjs'])));
  const backup=jsonResult(attempt(()=>run(process.execPath,[
    'scripts/a00-audit-backup-freshness-readonly.mjs'])));
  return {parentSha,candidateSha:e.candidateSha,changedFiles,
    webComponentsMatchMergedMain,imageId,revision,liveImage,liveHealth,
    liveCheckout,liveHead,candidateBackendHash,liveBackendHash,ledger,backup};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.env.NODE_ENV==='production')throw Error('RUN_FROM_NONPROD_QA_ONLY');
  const report=assessFinanceSingleflightHotfix(observe());
  console.log(JSON.stringify(report));
  process.exitCode=2;
}
