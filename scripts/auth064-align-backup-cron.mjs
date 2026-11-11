/**
 * One-time AUTH064 daily-backup cron cutover.
 * Changes exactly the existing Billing 03:25 UTC backup checkout path.
 * Preserves watchdog, every unrelated crontab entry, secret-file target and log.
 * Requires successful POST-064 encrypted DB+media backup with independent
 * restores BEFORE writing crontab. No application/database role changes.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,realpathSync,lstatSync,appendFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const oldRoot='/data/pos/ozzyl-billing-release-039-20261110';
const newRoot='/data/pos/ozzyl-billing-release-auth064-20261112';
const expectedSha='e795f908943c0265c61003b20d0b810401b6083d';
const suffix=' && mkdir -p logs && chmod 700 logs && PATH=/home/user/.local/bin:/usr/bin:/bin /usr/bin/node --env-file=.env.production scripts/backup-offsite.mjs >> logs/offsite-backup.log 2>&1';
const oldJob='25 3 * * * cd '+oldRoot+suffix;
const newJob='25 3 * * * cd '+newRoot+suffix;
const watchdog='10 */2 * * * cd /data/pos/ozzyl-billing-discount-live-20261106 && umask 077 && BILLING_ALERT_TO=contact@ozzyl.com /usr/bin/node --env-file=.env.production /data/pos/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs >> logs/backup-watchdog.log 2>&1';
const action=process.argv[2]??'--check';
assert.ok(['--check','--apply'].includes(action)&&process.argv.length<=3,
  'unknown cron action');
function run(program,args,input,cwd=process.cwd(),timeout=15000){
  const result=spawnSync(program,args,{cwd,input,encoding:'utf8',timeout,maxBuffer:1024*1024});
  if(result.status!==0||result.error)throw Error('AUTH064_CRON_COMMAND_FAILED_'+program);
  return result.stdout;
}
assert.equal(run('git',['rev-parse','HEAD'],undefined,newRoot).trim(),expectedSha,
  'new release checkout no longer pinned to verified SHA');
assert.equal(realpathSync(oldRoot+'/.env.production'),realpathSync(newRoot+'/.env.production'));
assert.equal(realpathSync(oldRoot+'/logs'),realpathSync(newRoot+'/logs'));
const files=['scripts/backup-offsite.mjs','scripts/pilot-backup.mjs',
  'scripts/backup-media-offsite.mjs'];
for(const filename of files){
  const a=lstatSync(oldRoot+'/'+filename),b=lstatSync(newRoot+'/'+filename);
  assert.ok(a.isFile()&&b.isFile()&&!a.isSymbolicLink()&&!b.isSymbolicLink());
  const digest=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
  assert.equal(digest(oldRoot+'/'+filename),digest(newRoot+'/'+filename),
    'untested backup helper changed unexpectedly');
}
const recovery=readFileSync(newRoot+'/scripts/pilot-restore-check.mjs','utf8');
assert.ok(recovery.includes("ozzyl_auth_session_writer")&&
  recovery.includes("064_membership_row_lock_anchor.sql"),
  'post-064 R2 recovery checker is not present');
function parse(current){
  const lines=current.split('\n');
  assert.equal(lines.filter(x=>x==='# ozzyl-billing-production-offsite-backup').length,1);
  assert.equal(lines.filter(x=>x==='# OZZYL-BILLING-WATCHDOG-20261105').length,1);
  assert.equal(lines.filter(x=>x===watchdog).length,1,'Billing watchdog differs');
  const billing=lines.filter(x=>x.startsWith('25 3 * * * cd /data/pos/ozzyl-billing-'));
  assert.equal(billing.length,1);
  assert.ok([oldJob,newJob].includes(billing[0]),'unexpected Billing backup cron');
  return {already:billing[0]===newJob,next:lines.map(x=>x===oldJob?newJob:x).join('\n')};
}
const existing=run('crontab',['-l']);
const candidate=parse(existing);
if(action==='--check'){
  console.log(JSON.stringify({status:candidate.already?'ALREADY_ALIGNED':'AUTH064_CRON_READY',
    schedule:'03:25 UTC',sourceSha:expectedSha,unchangedWatchdog:true,
    otherCronsPreserved:true,sharedEnvAndLogs:true,productionModified:false}));
  process.exit(0);
}
assert.equal(process.env.AUTH064_OPERATOR_RELEASE,'BACKUP_RESTORE_VERIFIED');
assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
if(candidate.already){
  console.log(JSON.stringify({status:'ALREADY_ALIGNED',changedCron:false}));
  process.exit(0);
}
// Fresh post-migration backup/restore from NEW source BEFORE changing cron.
// Only one expected success line may enter the restricted existing log.
const backup=run(process.execPath,['--env-file=.env.production',
  'scripts/backup-offsite.mjs'],undefined,newRoot,118000).trim();
const match=backup.match(/^OFFSITE BACKUP PASS ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm bytes (\d+) R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+)$/);
assert.ok(match,'post-064 paired R2 backup/restore failed');
assert.ok(Number(match[2])>200);
assert.equal(Number(match[3]),Number(match[4]));
assert.ok(Number(match[3])>=1,'missing private media evidence');
const timestamp=Date.parse(match[1].replace(/T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.'));
assert.ok(Date.now()-timestamp>=0&&Date.now()-timestamp<600000);
assert.equal(run('crontab',['-l']),existing,'concurrent cron modification detected');
// Record only independently verified receipt; preserves restricted log.
appendFileSync(newRoot+'/logs/offsite-backup.log',backup+'\n','utf8');
run('crontab',['-'],candidate.next);
assert.equal(run('crontab',['-l']),candidate.next,'installed cron mismatch');
console.log(JSON.stringify({status:'AUTH064_CRON_SWITCHED',
  schedule:'03:25 UTC',post064DbBackupAndRestore:'PASS',
  post064MediaBackupAndRestore:'PASS',sourceSha:expectedSha,
  otherCronsPreserved:true,watchdogPreserved:true,sharedEnvAndLogs:true,
  appDatabaseMutated:false}));
