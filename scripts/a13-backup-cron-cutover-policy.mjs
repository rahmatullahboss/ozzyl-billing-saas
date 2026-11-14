/** Pure, fail-closed single-job Billing backup cron switch policy. */
import assert from 'node:assert/strict';
import {parsePairedReceipts} from './a13-fresh-paired-backup-receipt.mjs';

export const SCHEDULED_BACKUP_ROOT='/data/pos/ozzyl-billing-release-auth064-20261112';
export const BACKUP_JOB_SUFFIX=' && mkdir -p logs && chmod 700 logs && PATH=/home/user/.local/bin:/usr/bin:/bin /usr/bin/node --env-file=.env.production scripts/backup-offsite.mjs >> logs/offsite-backup.log 2>&1';
const comment='# ozzyl-billing-production-offsite-backup';
const watchdog='# OZZYL-BILLING-WATCHDOG-20261105';
export const WATCHDOG_JOB='10 */2 * * * cd /data/pos/ozzyl-billing-discount-live-20261106 && umask 077 && BILLING_ALERT_TO=contact@ozzyl.com /usr/bin/node --env-file=.env.production /data/pos/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs >> logs/backup-watchdog.log 2>&1';
const backupJob=root=>'25 3 * * * cd '+root+BACKUP_JOB_SUFFIX;

export function planBackupCronSwitch(existing,{fromRoot=SCHEDULED_BACKUP_ROOT,toRoot}={}){
  assert.equal(typeof existing,'string');
  assert.match(toRoot??'',/^\/data\/pos\/ozzyl-billing-backup-065-20\d{6}-[0-9a-f]{7}$/);
  assert.notEqual(fromRoot,toRoot);
  const lines=existing.split('\n');
  assert.equal(lines.filter(x=>x===comment).length,1,'A13_BACKUP_MARKER_DUPLICATE');
  assert.equal(lines.filter(x=>x===watchdog).length,1,'A13_WATCHDOG_MARKER_DUPLICATE');
  assert.equal(lines.filter(x=>x===WATCHDOG_JOB).length,1,'A13_WATCHDOG_JOB_UNREVIEWED');
  const jobs=lines.filter(x=>x.startsWith('25 3 * * * cd /data/pos/ozzyl-billing-'));
  assert.equal(jobs.length,1,'A13_BACKUP_CRON_COUNT_CHANGED');
  assert.ok([backupJob(fromRoot),backupJob(toRoot)].includes(jobs[0]),
    'A13_BACKUP_CRON_UNREVIEWED_COMMAND');
  const altered=jobs[0]===backupJob(fromRoot);
  const next=lines.map(line=>line===backupJob(fromRoot)?backupJob(toRoot):line).join('\n');
  assert.equal(next.split('\n').length,lines.length);
  assert.equal(lines.filter(x=>x.startsWith('10 */2 * * * ')).join('\n'),
    next.split('\n').filter(x=>x.startsWith('10 */2 * * * ')).join('\n'),
    'A13_BACKUP_WATCHDOG_CHANGED');
  return Object.freeze({next,changed:altered,oldJob:jobs[0],newJob:backupJob(toRoot),
    otherJobsPreserved:true,schedule:'03:25 UTC'});
}

export function validateBackupLogSource(log,{sourceSha,now=Date.now()}={}){
  assert.match(sourceSha??'',/^[a-f0-9]{40}$/);
  assert.equal(typeof log,'string');
  const lines=log.split(/\r?\n/);
  const legacy=lines.filter(l=>l.startsWith('OFFSITE BACKUP PASS '));
  const v2=lines.filter(l=>l.startsWith('G11_PAIRED_R2_BACKUP_V2 '));
  const source=lines.filter(l=>l.startsWith('A13_PAIRED_BACKUP_SOURCE_VERIFIED '));
  assert.ok(legacy.length&&v2.length&&source.length,
    'A13_BACKUP_LOG_INCOMPLETE');
  const receipt=parsePairedReceipts(legacy.at(-1)+'\n'+v2.at(-1),{now});
  assert.equal(source.at(-1),
    'A13_PAIRED_BACKUP_SOURCE_VERIFIED '+sourceSha+' '+receipt.filename,
    'A13_BACKUP_SUCCESS_NOT_BOUND_TO_REVIEWED_SOURCE');
  // Last success and last source assertion must be adjacent: no proxy log
  // ingestion may create a fictitious pair by combining unrelated runs.
  const lastSuccess=lines.lastIndexOf(legacy.at(-1));
  assert.equal(lines[lastSuccess+1],v2.at(-1),'A13_BACKUP_V2_NOT_JOINED');
  assert.equal(lines[lastSuccess+2],source.at(-1),'A13_BACKUP_SOURCE_NOT_JOINED');
  return Object.freeze({sourceSha,backupUtc:new Date(receipt.time).toISOString(),
    mediaObjects:receipt.objects,paired:true,releaseApproved:false});
}
