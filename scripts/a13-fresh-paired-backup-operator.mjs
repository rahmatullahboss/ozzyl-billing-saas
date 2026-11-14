/**
 * A13 narrow, one-time operator wrapper for the EXISTING Billing backup engine.
 * --check: metadata-only, no secrets/backup/R2/DB/cron writes.
 * --execute: explicitly opted-in genuine encrypted DB+private WebP R2 PUT/GET,
 * isolated PostgreSQL18/media restore, and verified receipt to existing log.
 * No application deploy, data migration, scheduler change, archive deletion.
 *
 * node scripts/a13-fresh-paired-backup-operator.mjs --check
 * OZZYL_PAIRED_BACKUP_OPERATOR=APPROVED_ONE_TIME \
 * OZZYL_BACKUP_EXPECTED_SHA=<clean-SHA> \
 * node --env-file=/data/pos/ozzyl-billing-production/.env.production \
 * scripts/a13-fresh-paired-backup-operator.mjs --execute
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile,lstat,realpath,open,mkdir,rmdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {parsePairedReceipts} from './a13-fresh-paired-backup-receipt.mjs';

const ROOT=resolve(process.cwd());
const PROD='/data/pos/ozzyl-billing-production';
const ENV=join(PROD,'.env.production');
const LOG=join(PROD,'logs/offsite-backup.log');
const LOCK=join(PROD,'logs/.paired-backup-operator.lock');
const mode=process.argv[2]??'--check';
assert.ok(['--check','--execute'].includes(mode)&&process.argv.length===3,
  'A13_BACKUP_UNKNOWN_OPERATOR_MODE');

function safeRun(command,args,options={}){
  const result=spawnSync(command,args,{cwd:ROOT,encoding:'utf8',
    timeout:options.timeout??18000,maxBuffer:4*1024*1024,env:options.env??process.env});
  if(result.error||result.status!==0)
    throw Error('A13_BACKUP_OPERATOR_COMMAND_FAILED_'+(options.stage??'CHECK'));
  return (result.stdout??'').trim();
}
function sha(value){return createHash('sha256').update(value).digest('hex');}
function inspect(container,format){
  return safeRun('docker',['inspect','-f',format,container],{stage:'DOCKER_INSPECT'});
}
function liveState(){
  const appName='ozzyl-billing-app-1',dbName='ozzyl-billing-postgres-1';
  const proj='{{ index .Config.Labels "com.docker.compose.project" }}';
  assert.equal(inspect(appName,proj),'ozzyl-billing');
  assert.equal(inspect(dbName,proj),'ozzyl-billing');
  assert.equal(inspect(appName,'{{.State.Health.Status}}'),'healthy');
  assert.equal(inspect(dbName,'{{.State.Health.Status}}'),'healthy');
  const shaImage=inspect(appName,'{{.Image}}');
  const ledger=safeRun('docker',['exec',dbName,'psql','-X','-A','-t',
    '-U','ozzyl_owner','-d','ozzyl_billing','-v','ON_ERROR_STOP=1',
    '-c',"BEGIN READ ONLY; SELECT filename||'|'||checksum FROM schema_migrations ORDER BY filename; ROLLBACK;"],
    {stage:'DB_LEDGER_READONLY'}).split(/\r?\n/).filter(line=>/^[0-9]{3}_[a-z0-9_]+\.sql\|[a-f0-9]{64}$/.test(line));
  // This is deliberately the already-observed live lineage, not a guess.
  assert.equal(ledger.length,62,'A13_BACKUP_LIVE_LEDGER_CHANGED');
  assert.equal(ledger[60]?.split('|')[0],'065_g11_coupon_financial_ledger.sql');
  assert.equal(ledger[61]?.split('|')[0],'080_product_manufacturer_barcode_aliases.sql');
  return {appImage:shaImage,ledgerSha:sha(ledger.join('\n'))};
}
async function fileGuard(){
  const envReal=await realpath(ENV);
  const es=await lstat(envReal);
  assert.ok(es.isFile()&&!es.isSymbolicLink()&&(es.mode&0o077)===0,
    'A13_BACKUP_PROTECTED_ENV_UNSAFE');
  const logReal=await realpath(LOG);
  const ls=await lstat(logReal);
  assert.ok(ls.isFile()&&!ls.isSymbolicLink()&&(ls.mode&0o077)===0&&
    ls.size<4*1024*1024,'A13_BACKUP_RESTRICTED_LOG_UNSAFE');
  const dir=await lstat(join(PROD,'backups/production'));
  assert.ok(dir.isDirectory()&&(dir.mode&0o077)===0,
    'A13_BACKUP_TARGET_DIR_UNSAFE');
  return {logSize:ls.size,envReal};
}

const sourceSha=safeRun('git',['rev-parse','HEAD'],{stage:'GIT_IDENTITY'});
const clean=safeRun('git',['status','--porcelain'],{stage:'SOURCE_STATUS'});
assert.equal(clean,'','A13_BACKUP_SOURCE_NOT_CLEAN');
await fileGuard();
const before=liveState();
if(mode==='--check'){
  const report={status:'A13_BACKUP_OPERATOR_READONLY_READY',sourceSha,
    canonicalDb:'ozzyl_billing',recorded:62,liveAppHealthy:true,dbHealthy:true,
    existingEngine:true,backupExecuted:false,cronChanged:false,
    productionDatabaseChanged:false,releaseAuthorized:false};
  console.log(JSON.stringify(report));
  process.exit(0);
}
assert.equal(process.env.OZZYL_PAIRED_BACKUP_OPERATOR,'APPROVED_ONE_TIME',
  'A13_BACKUP_EXPLICIT_OPERATOR_OPTIN_REQUIRED');
assert.equal(process.env.OZZYL_BACKUP_EXPECTED_SHA,sourceSha,
  'A13_BACKUP_SOURCE_SHA_UNPINNED');
assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
assert.equal(Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64').length,32);
assert.ok(process.env.BILLING_MEDIA_HOST_DIR&&
  (await realpath(process.env.BILLING_MEDIA_HOST_DIR))===process.env.BILLING_MEDIA_HOST_DIR,
  'A13_BACKUP_MEDIA_SOURCE_UNSAFE');
const mediaStat=await lstat(process.env.BILLING_MEDIA_HOST_DIR);
assert.ok(mediaStat.isDirectory()&&(mediaStat.mode&0o077)===0,
  'A13_BACKUP_PRIVATE_MEDIA_PERMISSIONS_UNSAFE');
assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS,
  'A13_BACKUP_NON_CI_REQUIRED');
let locked=false;
try{
  await mkdir(LOCK,{mode:0o700});locked=true;
  // Use identical existing backup engine on reviewed source; no alternate path.
  const env={...process.env,BILLING_ENV_FILE:ENV,
    BILLING_BACKUP_DIR:join(PROD,'backups/production')};
  const result=spawnSync(process.execPath,['scripts/backup-offsite.mjs'],{
    cwd:ROOT,env,encoding:'utf8',timeout:240000,maxBuffer:2*1024*1024});
  if(result.error||result.status!==0)
    throw Error('A13_BACKUP_ENGINE_FAILED_SENSITIVE_DIAGNOSTICS_REDACTED');
  const receipt=parsePairedReceipts(result.stdout??'');
  const after=liveState();
  assert.deepEqual(after,before,'A13_BACKUP_CONCURRENT_LIVE_CHANGE');
  const recent=await readFile(LOG,'utf8');
  assert.ok(!recent.includes(receipt.marker),'A13_BACKUP_DUPLICATE_RECEIPT');
  // Never write a failed/partial receipt or copy private media into the app.
  const fh=await open(LOG,'a');
  const sourceLine='A13_PAIRED_BACKUP_SOURCE_VERIFIED '+sourceSha+' '+receipt.filename;
  try{await fh.writeFile(receipt.marker+'\n'+receipt.pairedLine+'\n'+sourceLine+'\n');await fh.sync();}
  finally{await fh.close();}
  console.log(JSON.stringify({status:'A13_FRESH_ENCRYPTED_DB_PRIVATE_MEDIA_R2_RESTORE_PASS',
    sourceSha,backupUtc:new Date(receipt.time).toISOString(),
    encryptedDatabaseR2DownloadedAndHashed:true,
    independentlyRestoredPostgreSQL18:true,privateMediaRestoredObjects:receipt.objects,
    privateMediaReferenceParity:true,pairedV2Logged:true,
    originalLedgerStill62:true,originalAppImageUnchanged:true,
    productionSchemaChanged:false,cronChanged:false,releaseAuthorized:false}));
}catch(error){
  process.exitCode=2;
  console.log(JSON.stringify({status:'A13_FRESH_PAIRED_BACKUP_HOLD',
    reason:String(error?.message??error).slice(0,120),
    productionSchemaChanged:false,cronChanged:false,
    releaseAuthorized:false}));
}finally{
  if(locked)await rmdir(LOCK).catch(()=>{
    process.exitCode=2;
    console.error('A13_BACKUP_OPERATOR_LOCK_CLEANUP_REQUIRED');
  });
}
