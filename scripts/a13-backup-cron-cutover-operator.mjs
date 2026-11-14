/**
 * A13 protected backup-only cron source cutover. Never deploys the app,
 * changes the database, performs R2 actions or deletes archives.
 *
 * First: execute the existing backup engine through
 *   scripts/a13-fresh-paired-backup-operator.mjs in a clean, approved non-CI
 *   source checkout and obtain a verified paired DB+media restore receipt.
 * Then: this script may switch ONE 03:25 UTC backup cron source path.
 *
 * OZZYL_BACKUP_NEW_RELEASE_ROOT=/data/pos/ozzyl-billing-backup-065-YYYYMMDD-<sha7> \
 * OZZYL_BACKUP_APPROVED_SHA=<exact40sha> \
 * node scripts/a13-backup-cron-cutover-operator.mjs --check
 *
 * --apply additionally requires OZZYL_BACKUP_CRON_OPERATOR=APPROVED_SWITCH
 * and an authorized real non-CI operator; no safety gate override.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {realpath,lstat,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {planBackupCronSwitch,validateBackupLogSource,SCHEDULED_BACKUP_ROOT}
  from './a13-backup-cron-cutover-policy.mjs';

const action=process.argv[2]??'--check';
assert.ok(['--check','--apply'].includes(action)&&process.argv.length===3);
const toRoot=process.env.OZZYL_BACKUP_NEW_RELEASE_ROOT;
const expectedSha=process.env.OZZYL_BACKUP_APPROVED_SHA;
assert.match(toRoot??'',/^\/data\/pos\/ozzyl-billing-backup-065-20\d{6}-[a-f0-9]{7}$/);
assert.match(expectedSha??'',/^[a-f0-9]{40}$/);
assert.equal(toRoot.split('-').at(-1),expectedSha.slice(0,7));
const PROD='/data/pos/ozzyl-billing-production';
function command(tool,args,options={}){
  const response=spawnSync(tool,args,{cwd:options.cwd??process.cwd(),
    encoding:'utf8',timeout:options.timeout??18000,maxBuffer:1024*1024});
  if(response.error||response.status!==0)
    throw Error('A13_CRON_OPERATOR_READONLY_COMMAND_FAILED');
  return response.stdout;
}
const original=command('crontab',['-l']);
const plan=planBackupCronSwitch(original,{toRoot});
let targetFound=false,sourceProved=false,reason=null;
try{
  const [newRoot,oldEnv,newEnv,oldLogs,newLogs,
    oldBackups,newBackups]=await Promise.all([
    realpath(toRoot),
    realpath(join(SCHEDULED_BACKUP_ROOT,'.env.production')),
    realpath(join(toRoot,'.env.production')),
    realpath(join(SCHEDULED_BACKUP_ROOT,'logs')),
    realpath(join(toRoot,'logs')),
    realpath(join(SCHEDULED_BACKUP_ROOT,'backups/production')),
    realpath(join(toRoot,'backups/production'))
  ]);
  assert.equal(newRoot,toRoot,'A13_CRON_TARGET_CHECKOUT_NONCANONICAL');
  assert.equal(oldEnv,newEnv,'A13_CRON_PROTECTED_ENV_CHANGED');
  assert.equal(oldLogs,newLogs,'A13_CRON_BACKUP_LOG_CHANGED');
  assert.equal(oldBackups,newBackups,'A13_CRON_BACKUP_STORAGE_CHANGED');
  assert.equal(oldLogs,join(PROD,'logs'));
  const env=await lstat(newEnv);
  const logs=await lstat(newLogs);
  const backupStorage=await lstat(newBackups);
  assert.ok(env.isFile()&&(env.mode&0o077)===0&&
    logs.isDirectory()&&(logs.mode&0o077)===0&&
    backupStorage.isDirectory()&&(backupStorage.mode&0o077)===0);
  for(const file of ['scripts/backup-offsite.mjs',
    'scripts/pilot-restore-check.mjs','scripts/backup-media-offsite.mjs',
    'scripts/pilot-backup.mjs','scripts/a13-fresh-paired-backup-operator.mjs']){
    const meta=await lstat(join(toRoot,file));
    assert.ok(meta.isFile()&&!meta.isSymbolicLink(),
      'A13_CRON_BACKUP_HELPER_UNTRUSTED');
  }
  assert.equal(command('git',['rev-parse','HEAD'],{cwd:toRoot}).trim(),expectedSha);
  assert.equal(command('git',['status','--porcelain'],{cwd:toRoot}).trim(),'',
    'A13_CRON_RELEASE_CHECKOUT_DIRTY');
  targetFound=true;
  const logPath=join(newLogs,'offsite-backup.log');
  const logMeta=await lstat(logPath);
  assert.ok(logMeta.isFile()&&!logMeta.isSymbolicLink()&&
    (logMeta.mode&0o077)===0&&logMeta.size<4*1024*1024);
  const log=await readFile(logPath,'utf8');
  const receipt=validateBackupLogSource(log,{sourceSha:expectedSha});
  sourceProved=true;
  if(action==='--check'){
    console.log(JSON.stringify({status:'A13_BACKUP_CRON_READY',checkoutSha:expectedSha,
      freshBackupUtc:receipt.backupUtc,pairedMediaObjects:receipt.mediaObjects,
      changed:plan.changed,watchdogPreserved:true,otherJobsPreserved:true,
      productionModified:false,releaseAuthorized:false}));
    process.exit(0);
  }
  assert.equal(process.env.OZZYL_BACKUP_CRON_OPERATOR,'APPROVED_SWITCH');
  assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS,
    'A13_CRON_NON_CI_OPERATOR_REQUIRED');
  // CAS on the entire existing crontab; never overwrite a concurrent edit.
  const latest=command('crontab',['-l']);
  assert.equal(latest,original,'A13_CRON_CONCURRENT_MODIFICATION');
  if(plan.changed){
    const res=spawnSync('crontab',['-'],{input:plan.next,encoding:'utf8',
      timeout:10000,maxBuffer:1024*1024});
    assert.equal(res.status,0,'A13_CRON_WRITE_FAILED');
  }
  assert.equal(command('crontab',['-l']),plan.next,'A13_CRON_POSTCHECK_FAILED');
  console.log(JSON.stringify({status:'A13_BACKUP_ONLY_CRON_SWITCHED',
    checkoutSha:expectedSha,backupOnlyJobChanged:plan.changed,
    schedule:plan.schedule,watchdogPreserved:true,otherJobsPreserved:true,
    appDatabaseUnchanged:true,appContainerUnchanged:true,
    noNewCronAdded:true,releaseAuthorized:false}));
}catch(error){
  process.exitCode=2;
  console.log(JSON.stringify({status:'A13_BACKUP_CRON_HOLD',
    targetCheckoutVerified:targetFound,sourceBackupReceiptVerified:sourceProved,
    reason:String(error?.message??error).slice(0,115),
    changedCron:false,changedDatabase:false,releaseAuthorized:false}));
}
