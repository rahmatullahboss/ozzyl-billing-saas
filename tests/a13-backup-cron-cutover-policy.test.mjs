import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planBackupCronSwitch,validateBackupLogSource,SCHEDULED_BACKUP_ROOT,BACKUP_JOB_SUFFIX,WATCHDOG_JOB}
  from '../scripts/a13-backup-cron-cutover-policy.mjs';

const sha='a'.repeat(40);
const root='/data/pos/ozzyl-billing-backup-065-20261114-'+sha.slice(0,7);
const backup='25 3 * * * cd '+SCHEDULED_BACKUP_ROOT+BACKUP_JOB_SUFFIX;
const watchdog=WATCHDOG_JOB;
const unrelated='*/11 * * * * cd /data/other-project && node worker.js';
const cron=['MAILTO=ops@example.invalid','# ozzyl-billing-production-offsite-backup',
  backup,'# OZZYL-BILLING-WATCHDOG-20261105',watchdog,
  unrelated,'# OZZYL-BILLING-UNRELATED','# future preserved'].join('\n')+'\n';
const time='2026-11-14T09-50-00.000Z',date='2026-11-14';
const filename='ozzyl-billing-'+time+'-b1b2b3b4.pgc.gcm';
const marker='OFFSITE BACKUP PASS '+filename+
  ' bytes 665213 R2 download checksum MATCH; PostgreSQL RESTORE PASS; '+
  'MEDIA RESTORE PASS; media objects 1 active metadata references 1';
const v2='G11_PAIRED_R2_BACKUP_V2 '+JSON.stringify({
  dbR2Object:'ozzyl-billing-backups/daily/'+date+'/'+filename,
  dbEncryptedSha256:'c'.repeat(64),
  mediaR2Object:'ozzyl-billing-backups/media/'+date+'/ozzyl-billing-media-2026-11-14T09-52-00.000Z-d1d2d3d4.mb1.gcm',
  mediaEncryptedSha256:'d'.repeat(64),
  mediaCreatedAt:'2026-11-14T09:52:00.000Z',mediaObjects:1,
  mediaMetadataReferences:1,independentDbAndMediaRestorePass:true
});
const source='A13_PAIRED_BACKUP_SOURCE_VERIFIED '+sha+' '+filename;
const now=Date.parse('2026-11-14T09:53:00.000Z');

test('only the single Billing backup job changes; all other cron lines and schedule stay byte-for-byte',()=>{
  const result=planBackupCronSwitch(cron,{toRoot:root});
  assert.equal(result.changed,true);
  assert.ok(result.next.includes(unrelated));
  assert.ok(result.next.includes(watchdog));
  assert.equal(result.next.split('\n').length,cron.split('\n').length);
  assert.equal(result.next.split('\n').filter(x=>x===unrelated).length,1);
  const replay=planBackupCronSwitch(result.next,{toRoot:root});
  assert.equal(replay.changed,false);
  assert.equal(replay.next,result.next);
});
test('duplicate markers/jobs, changed backup executable, wrong root or schedule fail closed',()=>{
  for(const changed of [
    cron.replace(backup,backup+'\n'+backup),
    cron.replace('# ozzyl-billing-production-offsite-backup',
      '# ozzyl-billing-production-offsite-backup\n# ozzyl-billing-production-offsite-backup'),
    cron.replace(watchdog,'10 */2 * * * cd /tmp/evil && node x.js'),
    cron.replace('25 3 * * *','26 3 * * *'),
    cron.replace('scripts/backup-offsite.mjs','scripts/unapproved-backup.mjs')
  ])assert.throws(()=>planBackupCronSwitch(changed,{toRoot:root}));
  assert.throws(()=>planBackupCronSwitch(cron,{toRoot:'/tmp/evil'}));
});
test('successful joined receipt is bound to reviewed source SHA, archive, media and fresh time',()=>{
  const log=marker+'\n'+v2+'\n'+source+'\n';
  const proof=validateBackupLogSource(log,{sourceSha:sha,now});
  assert.equal(proof.mediaObjects,1);
  assert.equal(proof.releaseApproved,false);
  assert.equal(proof.sourceSha,sha);
});
test('wrong source, missing, stale, reordered, or unpaired archive never approves cron',()=>{
  const good=marker+'\n'+v2+'\n'+source+'\n';
  for(const changed of [
    marker+'\n'+v2+'\n',
    marker+'\n'+source+'\n'+v2+'\n',
    v2+'\n'+marker+'\n'+source+'\n',
    marker+'\n'+v2+'\n'+source.replace(sha,'b'.repeat(40))+'\n',
    good+marker+'\n',
    good.replace('media objects 1 active metadata references 1','media objects 0 active metadata references 0')
  ])assert.throws(()=>validateBackupLogSource(changed,{sourceSha:sha,now}));
  assert.throws(()=>validateBackupLogSource(good,{
    sourceSha:sha,now:Date.parse('2026-11-14T10:33:00.000Z')}));
});
