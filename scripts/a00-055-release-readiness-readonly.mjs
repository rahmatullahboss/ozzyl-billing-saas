/** A00 CP89 + G11: read-only 040–055 or 040–058 release decision reader.
 * Read-only: reuses the canonical ledger, backup-marker and merchant-UAT checks.
 * This is NEVER a production approval, migration runner, physical witness or deployer.
 *
 * Run from a local QA checkout:
 *   node --import tsx scripts/a00-055-release-readiness-readonly.mjs
 */
import {spawnSync} from 'node:child_process';
import {lstat,realpath,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {inspect039MerchantUat} from './a00-039-uat-contract.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const evidenceRoot='/data/pos/ozzyl-billing-release-uat';
const evidenceFile=evidenceRoot+'/039-signed-uat.json';

/** Pure, fail-closed coordinator gate. A completed form is NEVER independent signoff. */
export function assess055Readiness({
  sourceHead,trackedMain,remoteMain,manifest=MIGRATION_FILES,ledger,backup,hardware
}){
  // Original CP89 051 migration lineage remains immutable. The reviewed
  // G11 security addendum is exactly 056–058, never an arbitrary suffix.
  // Both source shapes remain observation-only: neither can grant release GO.
  const securitySuffix=[
    '056_dealer_platform_acl_lockdown.sql',
    '057_dealer_platform_dedicated_role.sql',
    '058_dealer_verified_identity_lock.sql'
  ];
  const validLength=Array.isArray(manifest)&&
    (manifest.length===51||manifest.length===54);
  const canonical=validLength&&
    manifest[34]==='039_supplier_paid_return_receivables.sql'&&
    manifest[35]==='040_dealer_control_plane.sql'&&
    manifest[49]==='054_marketing_consent_events.sql'&&
    manifest[50]==='055_cogs_evidence_sidecar.sql'&&
    (manifest.length===51||
      JSON.stringify(manifest.slice(51))===JSON.stringify(securitySuffix))&&
    manifest.every(x=>typeof x==='string'&&/^\\d{3}_[a-z0-9_]+\\.sql$/.test(x))&&
    new Set(manifest.map(x=>x.slice(0,3))).size===manifest.length;
  const ledgerValid=canonical&&ledger?.status==='READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS'&&
    ledger?.manifest===manifest.length&&ledger?.unknown?.length===0&&
    ledger?.mismatch?.length===0&&ledger?.prefix==='PASS';
  const preMigration=ledgerValid&&ledger.recorded===35&&
    ledger.pendingCount===manifest.length-35&&
    JSON.stringify(ledger.pending)===JSON.stringify(manifest.slice(35));
  const postMigration=ledgerValid&&ledger.recorded===manifest.length&&
    ledger.pendingCount===0&&Array.isArray(ledger.pending)&&
    ledger.pending.length===0;
  const markerFresh=backup?.status==='FRESH_DB_MEDIA_RESTORE_MARKER'&&
    backup.privateMediaJoinedRestoreEvidence===true&&
    Number.isSafeInteger(backup.mediaObjects)&&backup.mediaObjects>=1&&
    Number.isSafeInteger(backup.activeMetadataReferences)&&
    backup.activeMetadataReferences>=1;
  const docsComplete=hardware?.status==='EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW'&&
    hardware.count===14;
  const sourceAligned=/^[a-f0-9]{40}$/.test(sourceHead??'')&&
    sourceHead===trackedMain&&sourceHead===remoteMain;
  // These are NOT inferred from a backup log, JSON form, source tests, or a git merge.
  const independentDbMediaRestoreCertified=false;
  const witnessedHardwareIndependentlyApproved=false;
  const signedReleaseAndRollbackWindowApproved=false;
  const providerAndDealerFinanceActivationApproved=false;
  const releaseBlockers=[
    ...(!sourceAligned?['LATEST_MAIN_NOT_RECONFIRMED']:[]),
    ...(!canonical?['MIGRATION_MANIFEST_NOT_CANONICAL_051_OR_054']:[]),
    ...(!ledgerValid||(!preMigration&&!postMigration)?['LIVE_MIGRATION_LEDGER_NOT_EXPECTED_PREFIX']:[]),
    ...(!markerFresh?['FRESH_PAIRED_BACKUP_MARKER_MISSING']:[]),
    'EXACT_SHA_INDEPENDENT_DB_MEDIA_RESTORE_REVIEW_REQUIRED',
    ...(!docsComplete?['PHYSICAL_MERCHANT_UAT_14_CASE_EVIDENCE_MISSING']:[]),
    'INDEPENDENT_PHYSICAL_WITNESS_REVIEW_REQUIRED',
    'SIGNED_RELEASE_ROLLBACK_WINDOW_REQUIRED',
    'DEALER_PROVIDER_FINANCE_ACTIVATION_DISABLED'
  ];
  return {
    status:'HOLD_RELEASE_NOT_AUTHORIZED',
    sourceHead,trackedMain,remoteMain,
    sourceAligned,
    productionSchemaStage:preMigration?'PRE_MIGRATION_039':postMigration?\n      (manifest.length===54?'ALREADY_058':'ALREADY_055'):'INVALID_OR_UNVERIFIED',
    manifestCount:manifest?.length??null,
    liveLedgerCount:ledger?.recorded??null,
    pendingMigrations:preMigration?manifest.slice(35):[],
    lastBackupUtc:backup?.latestUtc??null,
    pairedBackupMarkerFresh:markerFresh,
    archiveRestoreAtExactSourceVerified:independentDbMediaRestoreCertified,
    hardwareEvidence:hardware?.status??'HOLD_MERCHANT_UAT_NOT_SUPPLIED',
    hardwareDocumentComplete:docsComplete,
    merchantWitnessApproved:witnessedHardwareIndependentlyApproved,
    signedReleaseWindowApproved:signedReleaseAndRollbackWindowApproved,
    dealerFinanceProviderActivationApproved:providerAndDealerFinanceActivationApproved,
    releaseBlockers,productionGo:false,productionDataModified:false,
    dockerRestarted:false,realFundsMoved:false
  };
}

function command(executable,args){
  const r=spawnSync(executable,args,{cwd:root,encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
  if(r.error||r.status!==0)throw Error('LOCAL_READ_ONLY_CHECK_UNAVAILABLE');
  return r.stdout.trim();
}
function runJson(path,{tsx=false}={}){
  try{
    const raw=command(process.execPath,[...(tsx?['--import','tsx']:[]),path]);
    return JSON.parse(raw.split(/\r?\n/).filter(Boolean).at(-1));
  }catch{return {status:'UNAVAILABLE'};}
}
async function readHardwareEvidence(){
  try{
    const s=await lstat(evidenceFile);
    if(!s.isFile()||s.isSymbolicLink()||s.size>100*1024||
      (s.mode&0o077)!==0||await realpath(evidenceFile)!==evidenceFile)
      return {status:'HOLD_UNSAFE_HARDWARE_EVIDENCE'};
    const result=inspect039MerchantUat(JSON.parse(await readFile(evidenceFile,'utf8')));
    return {status:result.status,count:result.count};
  }catch{return {status:'HOLD_MERCHANT_UAT_NOT_SUPPLIED'};}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.env.NODE_ENV==='production')throw Error('Refuse production context');
  let sourceHead='',trackedMain='',remoteMain='';
  try{
    sourceHead=command('git',['rev-parse','HEAD']);
    trackedMain=command('git',['rev-parse','origin/main']);
    remoteMain=command('git',['ls-remote','origin','refs/heads/main']).split(/\s+/)[0];
  }catch{/* fail-closed source identity */}
  const [hardware]=await Promise.all([readHardwareEvidence()]);
  const result=assess055Readiness({
    sourceHead,trackedMain,remoteMain,
    ledger:runJson('scripts/a00-inspect-deployed-ledger-readonly.mjs',{tsx:true}),
    backup:runJson('scripts/a00-audit-backup-freshness-readonly.mjs'),
    hardware
  });
  console.log(JSON.stringify(result));
  process.exitCode=2;
}
