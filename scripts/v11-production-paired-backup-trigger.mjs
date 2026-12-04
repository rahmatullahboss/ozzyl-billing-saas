/**
 * Invoke the existing canonical offsite backup once and persist ONLY its
 * independently verified paired DB/media receipt in the normal backup log.
 * This cannot invent markers; requires successful child exit and real R2
 * download, checksum, PostgreSQL restore and media restore output.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {lstatSync,realpathSync,openSync,writeSync,fsyncSync,closeSync,constants,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const scheduled='/data/pos/ozzyl-billing-release-a00-20261114-57645113';
const log='/data/pos/ozzyl-billing-production/logs/offsite-backup.log';
assert.equal(hostname(),'pcare','Backup service host identity required');
assert.equal(process.env.OZZYL_V11_APPROVED_BACKUP,'YES','Explicit backup operation required');
assert.ok(!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES,'No hosted backup writes');
assert.equal(realpathSync(scheduled),scheduled);
assert.equal(realpathSync(log),log);
assert.ok(lstatSync(log).isFile()&&!lstatSync(log).isSymbolicLink(),'Unsafe backup evidence file');
assert.ok(readFileSync(scheduled+'/scripts/pilot-restore-check.mjs','utf8').includes('ozzyl_pos_sms_dispatcher'),
  'Scheduled ACL restore role patch not present');
const args=['--env-file=.env.production','scripts/backup-offsite.mjs'];
const run=spawnSync(process.execPath,args,{
  cwd:scheduled,env:{...process.env,PATH:'/home/user/.local/bin:/usr/bin:/bin'},
  encoding:'utf8',timeout:112000,maxBuffer:2*1024*1024
});
if(run.status!==0||run.error){
  // Do not echo arbitrary stderr; it may include provider data.
  const message=run.stderr??'';
  const safe=/BILLING_BACKUP_[A-Z0-9_]+/.exec(message)?.[0]??'UNCLASSIFIED_BACKUP_FAILURE';
  console.log(JSON.stringify({status:'PAIRED_BACKUP_HOLD',errorCode:safe,
    childExit:run.status,logModified:false,productionDatabaseChanged:false}));
  process.exitCode=1;
}else{
  const lines=run.stdout.split('\n').filter(Boolean);
  const match=lines.find(x=>/^OFFSITE BACKUP PASS ozzyl-billing-/.test(x)&&
    x.includes('R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS;'));
  const paired=lines.find(x=>x.startsWith('G11_PAIRED_R2_BACKUP_V2 '));
  assert.ok(match&&paired,'No verified joined DB/media restore receipt from real backup');
  const parsed=JSON.parse(paired.slice('G11_PAIRED_R2_BACKUP_V2 '.length));
  assert.equal(parsed.independentDbAndMediaRestorePass,true);
  assert.match(parsed.dbEncryptedSha256,/^[a-f0-9]{64}$/);
  assert.match(parsed.mediaEncryptedSha256,/^[a-f0-9]{64}$/);
  assert.ok(parsed.dbR2Object.startsWith('ozzyl-billing-backups/daily/'));
  assert.ok(parsed.mediaR2Object.startsWith('ozzyl-billing-backups/media/'));
  assert.ok(parsed.mediaObjects>=0&&parsed.mediaMetadataReferences>=0);
  const at=Date.parse(parsed.dbBackupAt);
  assert.ok(at<=Date.now()+300000&&at>Date.now()-30*60_000,'Evidence not from current backup run');
  // Append the exact authenticated child receipt: not a synthetic success.
  const fd=openSync(log,constants.O_WRONLY|constants.O_APPEND);
  try{
    writeSync(fd,'\n'+match+'\n'+paired+'\n');
    fsyncSync(fd);
  }finally{closeSync(fd);}
  console.log(JSON.stringify({status:'PAIRED_DB_MEDIA_R2_BACKUP_PASS',
    r2DownloadChecksum:'MATCH',postgresRestore:true,mediaRestore:true,
    archiveBackedByCurrentRun:true,logReceiptPersisted:true,
    archiveDate:parsed.dbBackupAt.slice(0,10),productionDatabaseChanged:false}));
}
