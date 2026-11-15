/**
 * Authorized non-CI operator only: verify fresh encrypted DB+private-media R2
 * backup and independent CP88 restore BEFORE switching the one 03:25 cron.
 * Does not deploy app, migrate live DB, rewrite media, reset PITR or bypass ACL.
 * Run ONLY from a separately reviewed clean /data/pos/ozzyl-billing-release-a00-
 * YYYYMMDD-<8hex> checkout whose git HEAD == A13_G20_EXPECTED_SHA:
 *
 *   node --env-file=.env.production scripts/a13-g20-backup-operator-cutover.mjs --check
 *   A13_G20_OPERATOR_APPROVED=BACKUP_RESTORE_VERIFIED \
 *     A13_G20_EXPECTED_SHA=<40hex> node --env-file=.env.production \
 *     scripts/a13-g20-backup-operator-cutover.mjs --apply
 *
 * A00's CI testing checkout cannot perform --apply. Never unset CI to run it.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {appendFileSync,lstatSync,realpathSync,readFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {
  G20_OLD_ROOT,planG20BackupCron,parseG20PairedBackup,
  assertG20IndependentRestore
} from './a13-g20-backup-cutover-policy.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const action=process.argv[2]??'--check';
assert.ok(['--check','--apply'].includes(action)&&process.argv.length<=3,
  'G20_OPERATOR_ACTION_UNKNOWN');
const applied=action==='--apply';
// Fail before even reading protected operator config or crontab in CI.
if(applied)assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS,
  'G20_NON_CI_AUTHORIZED_OPERATOR_REQUIRED');
function run(program,args,{cwd=root,input,env=process.env,timeout=20000}={}){
  const result=spawnSync(program,args,{
    cwd,input,env,encoding:'utf8',timeout,maxBuffer:2*1024*1024
  });
  if(result.error||result.status!==0)
    throw Error('G20_OPERATOR_STEP_FAILED_'+program.replace(/[^a-z0-9]/gi,'_')+
      '_EXIT_'+String(result.status??'PROCESS_ERROR'));
  return result.stdout;
}
function sha(path){
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}
function privateFile(path){
  const target=realpathSync(path),stat=lstatSync(target);
  assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&
    (stat.mode&0o077)===0,'G20_PRIVATE_OPERATOR_FILE_UNSAFE');
  return target;
}
function sameProductionLink(name){
  const old=realpathSync(join(G20_OLD_ROOT,name));
  const current=realpathSync(join(root,name));
  assert.equal(current,old,'G20_OPERATOR_ENV_LOG_TARGET_CHANGED');
  return current;
}
function readOnlyLiveCheck(){
  assert.equal(run('docker',['inspect','--format','{{.State.Health.Status}}',
    'ozzyl-billing-app-1']).trim(),'healthy','G20_BILLING_APP_UNHEALTHY');
  const ledger=run('docker',['exec','ozzyl-billing-postgres-1','psql',
    '-X','-U','ozzyl_owner','-d','ozzyl_billing','-Atqc',
    'SELECT count(*)::text||\'|\'||max(filename) FROM public.schema_migrations;']).trim();
  assert.equal(ledger,'62|080_product_manufacturer_barcode_aliases.sql',
    'G20_LIVE_SCHEMA_CHANGED_SINCE_080_REVIEW');
}
const checkedSha=run('git',['rev-parse','HEAD']).trim();
assert.match(checkedSha,/^[a-f0-9]{40}$/);
assert.equal(run('git',['status','--porcelain']).trim(),'',
  'G20_OPERATOR_CHECKOUT_NOT_CLEAN');
const cron=run('crontab',['-l']);
const plan=planG20BackupCron(cron,root);
const envTarget=sameProductionLink('.env.production');
const logDirectory=sameProductionLink('logs');
// The scheduled job uses a relative backup destination. Moving only its
// checkout path must never silently move the encrypted archive directory.
const archiveDirectory=sameProductionLink('backups/production');
const envReal=privateFile(envTarget);
const logReal=privateFile(join(logDirectory,'offsite-backup.log'));
const logStat=lstatSync(logDirectory);
assert.ok(logStat.isDirectory()&&(logStat.mode&0o077)===0,
  'G20_RESTRICTED_BACKUP_LOG_DIRECTORY_UNSAFE');
const archiveStat=lstatSync(archiveDirectory);
assert.ok(archiveStat.isDirectory()&&(archiveStat.mode&0o077)===0,
  'G20_BACKUP_ARCHIVE_DIRECTORY_UNSAFE');
assert.ok(envReal.startsWith('/data/pos/ozzyl-billing-')&&
  logReal.startsWith('/data/pos/ozzyl-billing-'),
  'G20_OPERATOR_PATHS_UNEXPECTED');
for(const filename of [
 'scripts/backup-offsite.mjs','scripts/pilot-restore-check.mjs',
 'scripts/pilot-backup.mjs','scripts/backup-media-offsite.mjs',
 'scripts/cp88-r2-joined-media-restore-qa.mjs',
 'scripts/verify-production-copy-preflight.mjs'
]){
 const path=join(root,filename),stat=lstatSync(path);
 assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>200,
   'G20_OPERATOR_REQUIRED_SOURCE_MISSING');
}
const restoreSource=readFileSync(join(root,'scripts/pilot-restore-check.mjs'),'utf8');
const backupSource=readFileSync(join(root,'scripts/backup-offsite.mjs'),'utf8');
assert.ok(restoreSource.includes("'ozzyl_coupon_writer'")&&
 restoreSource.includes("'--exit-on-error'")&&!restoreSource.includes("'--no-acl'"),
 'G20_COUPON_065_RESTORE_PRIVILEGE_REGRESSION');
assert.ok(backupSource.includes('G11_PAIRED_R2_BACKUP_V2')&&
 backupSource.includes('mediaMetadataReconciled')&&
 backupSource.includes('MEDIA RESTORE PASS'),
 'G20_PAIRED_R2_BACKUP_CONTRACT_REGRESSION');
readOnlyLiveCheck();
if(!applied){
 console.log(JSON.stringify({status:plan.changed?'G20_OPERATOR_BACKUP_CUTOVER_READY':
   'G20_OPERATOR_ALREADY_ALIGNED',sourceSha:checkedSha,schedule:plan.schedule,
   preservedWatchdog:true,sharedProtectedEnvAndLog:true,
   mediaBackupSourceSha256:sha(join(root,'scripts/backup-media-offsite.mjs')),
   productionDatabaseChanged:false,cronChanged:false}));
}else{
 assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS,
   'G20_NON_CI_AUTHORIZED_OPERATOR_REQUIRED');
 assert.equal(process.env.A13_G20_OPERATOR_APPROVED,'BACKUP_RESTORE_VERIFIED',
   'G20_EXPLICIT_BACKUP_OPERATOR_APPROVAL_REQUIRED');
 assert.equal(process.env.A13_G20_EXPECTED_SHA,checkedSha,
   'G20_EXACT_REVIEWED_SOURCE_SHA_REQUIRED');
 assert.equal(checkedSha.slice(0,8),root.slice(-8),
   'G20_RELEASE_DIRECTORY_MUST_PIN_COMMIT');
 assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing',
   'G20_PRODUCTION_PROJECT_GUARD');
 assert.ok(!!process.env.BILLING_MEDIA_HOST_DIR,
   'G20_PROTECTED_PRIVATE_MEDIA_PATH_REQUIRED');
 assert.ok(plan.changed,'G20_CRON_ALREADY_UPDATED_OR_UNKNOWN');
 // Existing verified backup workflow: R2 PUT/GET + authenticated AES-GCM +
 // disposable PG18 and full private WebP disk-byte re-restore.
 const backup=run(process.execPath,['scripts/backup-offsite.mjs'],{
   env:{...process.env,BILLING_ENV_FILE:envReal},timeout:300000
 });
 const pair=parseG20PairedBackup(backup);
 // Record the authentic successful *paired* receipt in shared restricted log.
 // CP88 consumes this exact log marker and independently reads both R2 objects.
 appendFileSync(logReal,pair.logLines,{flag:'a',encoding:'utf8',mode:0o600});
 const verified=run(process.execPath,['scripts/cp88-r2-joined-media-restore-qa.mjs'],{
   env:{...process.env,NODE_ENV:'test',CP88_R2_QA_READONLY:'YES',
     CP88_EXPECTED_SHA:checkedSha},timeout:300000
 });
 let proof;try{proof=JSON.parse(verified.trim().split(/\r?\n/).at(-1));}
 catch{throw Error('G20_INDEPENDENT_CP88_RECEIPT_INVALID');}
 assertG20IndependentRestore(proof,checkedSha,pair);
 readOnlyLiveCheck();
 assert.equal(run('crontab',['-l']),cron,'G20_CONCURRENT_CRON_EDIT_DETECTED');
 // The only production write after independent recovery: one reviewed cron line.
 run('crontab',['-'],{input:plan.content});
 assert.equal(run('crontab',['-l']),plan.content,'G20_CRON_POST_APPLY_MISMATCH');
 console.log(JSON.stringify({status:'G20_PAIRED_BACKUP_AND_CRON_CUTOVER_PASS',
   sourceSha:checkedSha,schedule:plan.schedule,
   freshArchiveUtc:pair.archiveUtc,mediaObjects:pair.mediaObjects,
   independentR2DbAndMediaRestore:true,preexistingLiveHistory:62,
   restoredCandidateLedger:73,cronChanged:true,unrelatedCronPreserved:true,
   appRestarted:false,productionDatabaseChanged:false,
   productionMediaModified:false,productionGO:false}));
}
