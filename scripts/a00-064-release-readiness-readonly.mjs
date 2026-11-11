/**
 * A00 Auth064: READ-ONLY, fail-closed status reader for the 60-entry canonical
 * migration lineage. Not a deployment, migration, approval or R2 restore.
 * The historical 055-only CP89 reader remains immutable for its own scope.
 */
import {spawnSync} from 'node:child_process';
import {lstat,realpath,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {inspect039MerchantUat} from './a00-039-uat-contract.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const uatFile='/data/pos/ozzyl-billing-release-uat/039-signed-uat.json';
const releaseRoot='/data/pos/ozzyl-billing-release-auth064-20261112';
const shaPattern=/^[a-f0-9]{40}$/;
const immutablePins=new Map([
  [0,'001_init.sql'],
  [34,'039_supplier_paid_return_receivables.sql'],
  [35,'040_dealer_control_plane.sql'],
  [49,'054_marketing_consent_events.sql'],
  [50,'055_cogs_evidence_sidecar.sql'],
  [51,'056_dealer_platform_acl_lockdown.sql'],
  [52,'057_dealer_platform_dedicated_role.sql'],
  [53,'058_dealer_verified_identity_lock.sql'],
  [54,'059_marketing_consent_authority_row_locks.sql'],
  [55,'060_marketing_consent_generic_writer_lockdown.sql'],
  [56,'061_auth_session_writer_boundary.sql'],
  [57,'062_auth_identity_control_acl_lockdown.sql'],
  [58,'063_consent_authenticated_writer.sql'],
  [59,'064_membership_row_lock_anchor.sql']
]);

function canonicalManifest(manifest){
  return Array.isArray(manifest)&&manifest.length===60&&
    manifest.every(name=>/^[0-9]{3}_[a-z0-9_]+\.sql$/.test(name))&&
    new Set(manifest.map(name=>name.slice(0,3))).size===60&&
    [...immutablePins].every(([index,name])=>manifest[index]===name);
}

/** Pure synthetic-friendly fail-closed inspection: never authorizes deployment. */
export function assess064Readiness({
  sourceHead,trackedMain,remoteMain,manifest=MIGRATION_FILES,ledger,backup,
  hardware,runtime
}){
  const sourceAligned=shaPattern.test(sourceHead??'')&&
    sourceHead===trackedMain&&sourceHead===remoteMain;
  const canonical=canonicalManifest(manifest);
  const validLedger=canonical&&
    ledger?.status==='READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS'&&
    ledger?.manifest===60&&ledger?.prefix==='PASS'&&
    Array.isArray(ledger.unknown)&&ledger.unknown.length===0&&
    Array.isArray(ledger.mismatch)&&ledger.mismatch.length===0&&
    Array.isArray(ledger.pending);
  const already064=validLedger&&ledger.recorded===60&&
    ledger.pendingCount===0&&ledger.pending.length===0;
  const pre039=validLedger&&ledger.recorded===35&&
    ledger.pendingCount===25&&
    JSON.stringify(ledger.pending)===JSON.stringify(manifest.slice(35));
  const markerFresh=backup?.status==='FRESH_DB_MEDIA_RESTORE_MARKER'&&
    backup?.privateMediaJoinedRestoreEvidence===true&&
    Number.isSafeInteger(backup.mediaObjects)&&backup.mediaObjects>=1&&
    Number.isSafeInteger(backup.activeMetadataReferences)&&backup.activeMetadataReferences>=1;
  const releaseCheckoutObserved=runtime?.status==='READ_ONLY_LIVE_CHECKOUT_OBSERVED'&&
    runtime.healthy===true&&runtime.root===releaseRoot&&
    shaPattern.test(runtime.sourceSha??'');
  const sourceMatchesLiveCheckout=releaseCheckoutObserved&&
    runtime.sourceSha===sourceHead;
  const legacyPhysicalDocsComplete=hardware?.status===
    'EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW'&&hardware.count===14;

  const releaseBlockers=[
    ...(!sourceAligned?['LATEST_MAIN_SHA_NOT_ALIGNED']:[]),
    ...(!canonical?['CURRENT_064_MIGRATION_MANIFEST_INVALID']:[]),
    ...(!validLedger||(!already064&&!pre039)?['LIVE_064_MIGRATION_LEDGER_INVALID_OR_INCOMPLETE']:[]),
    ...(!markerFresh?['FRESH_ENCRYPTED_DB_MEDIA_BACKUP_MARKER_MISSING']:[]),
    ...(!releaseCheckoutObserved?['LIVE_RUNTIME_CHECKOUT_NOT_VERIFIED']:[]),
    ...(!sourceMatchesLiveCheckout?['CURRENT_SOURCE_NOT_PROVEN_RUNNING_LIVE']:[]),
    'LIVE_IMAGE_BUILD_PROVENANCE_NOT_ATTESTED',
    'EXACT_SOURCE_SHA_INDEPENDENT_R2_DB_MEDIA_RESTORE_APPROVAL_REQUIRED',
    'CURRENT_SOURCE_14_CASE_PHYSICAL_MERCHANT_UAT_WITNESS_REQUIRED',
    'SIGNED_RELEASE_AND_ROLLBACK_WINDOW_REQUIRED',
    'DEALER_PROVIDER_FINANCE_ACTIVATION_DISABLED'
  ];
  return {
    status:'HOLD_RELEASE_NOT_AUTHORIZED',sourceHead,trackedMain,remoteMain,
    sourceAligned,manifestCount:manifest?.length??null,
    manifestCanonical064:canonical,liveLedgerCount:ledger?.recorded??null,
    liveLedgerVerified:validLedger&&already064,
    productionSchemaStage:already064?'ALREADY_064':pre039?'PRE_MIGRATION_039':'INVALID_OR_PARTIAL_064',
    pendingMigrations:pre039?manifest.slice(35):[],
    pairedBackupMarkerFresh:markerFresh,lastBackupUtc:backup?.latestUtc??null,
    archiveRestoreAtExactSourceVerified:false,
    runtimeCheckoutSourceSha:releaseCheckoutObserved?runtime.sourceSha:null,
    sourceMatchesLiveCheckout,liveImageBuildProvenanceAttested:false,
    legacy039PhysicalPaperworkComplete:legacyPhysicalDocsComplete,
    currentSourcePhysicalWitnessApproved:false,
    signedReleaseWindowApproved:false,
    dealerFinanceProviderActivationApproved:false,
    releaseBlockers,productionGo:false,productionDataModified:false,
    dockerRestarted:false,realFundsMoved:false,backupObjectModified:false
  };
}

function command(executable,args){
  const result=spawnSync(executable,args,{cwd:root,encoding:'utf8',
    timeout:30000,maxBuffer:1024*1024});
  if(result.error||result.status!==0)throw Error('READ_ONLY_CHECK_UNAVAILABLE');
  return result.stdout.trim();
}
function runJson(script,{tsx=false}={}){
  try{
    const data=command(process.execPath,[...(tsx?['--import','tsx']:[]),script]);
    return JSON.parse(data.split(/\r?\n/).filter(Boolean).at(-1));
  }catch{return {status:'UNAVAILABLE'};}
}
async function legacyUat(){
  try{
    const meta=await lstat(uatFile);
    if(!meta.isFile()||meta.isSymbolicLink()||
      (meta.mode&0o077)!==0||meta.size>100*1024||
      await realpath(uatFile)!==uatFile)throw Error('Unsafe UAT evidence');
    const result=inspect039MerchantUat(JSON.parse(await readFile(uatFile,'utf8')));
    return {status:result.status,count:result.count};
  }catch{return {status:'HOLD_MERCHANT_UAT_NOT_SUPPLIED',count:0};}
}
function runtimeCheckout(){
  try{
    const status=command('docker',['inspect','-f','{{.State.Health.Status}}',
      'ozzyl-billing-app-1']);
    const path=command('docker',['inspect','-f',
      '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}',
      'ozzyl-billing-app-1']);
    if(status!=='healthy'||path!==releaseRoot)return {status:'UNAVAILABLE'};
    const sourceSha=command('git',['-C',releaseRoot,'rev-parse','HEAD']);
    if(!shaPattern.test(sourceSha))return {status:'UNAVAILABLE'};
    // Git checkout identity is not proof of the running Docker image's bytes.
    return {status:'READ_ONLY_LIVE_CHECKOUT_OBSERVED',healthy:true,
      root:releaseRoot,sourceSha};
  }catch{return {status:'UNAVAILABLE'};}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.env.NODE_ENV==='production')throw Error('Refuse production-context execution');
  let sourceHead='',trackedMain='',remoteMain='';
  try{
    sourceHead=command('git',['rev-parse','HEAD']);
    trackedMain=command('git',['rev-parse','origin/main']);
    remoteMain=command('git',['ls-remote','origin','refs/heads/main']).split(/\s+/)[0];
  }catch{/* Source SHA mismatch is fail-closed. */}
  const report=assess064Readiness({
    sourceHead,trackedMain,remoteMain,
    ledger:runJson('scripts/a00-inspect-deployed-ledger-readonly.mjs',{tsx:true}),
    backup:runJson('scripts/a00-audit-backup-freshness-readonly.mjs'),
    hardware:await legacyUat(),runtime:runtimeCheckout()
  });
  console.log(JSON.stringify(report));
  process.exitCode=2; // A read-only status report cannot grant production GO.
}
