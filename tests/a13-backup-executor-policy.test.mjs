import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 extractScheduledBackupRoot,inspectBackupExecutorLineage,safeBackupFailureCategory
} from '../scripts/a13-backup-executor-policy.mjs';

const cron='25 3 * * * cd /data/pos/ozzyl-billing-release-auth064-20261112 && /usr/bin/node --env-file=.env.production scripts/backup-offsite.mjs >> logs/offsite-backup.log 2>&1';
const sourceRestore=String.raw`const role='ozzyl_coupon_writer';run(['exec','-i',name,'pg_restore','--no-owner','--exit-on-error']); /* Verified tenant and ACL restore post-condition must remain authoritative for all candidate migrations */`;
const legacyRestore=sourceRestore.replace("'ozzyl_coupon_writer'","'ozzyl_auth_session_writer'");
const sourceBackup=String.raw`run('wrangler',['r2','object','put',remote]);run('wrangler',['r2','object','get',remote]);if(mediaMetadataReconciled)console.log('G11_PAIRED_R2_BACKUP_V2 MEDIA RESTORE PASS')`;
const legacyBackup=sourceBackup.replace('G11_PAIRED_R2_BACKUP_V2','LEGACY_DB_ONLY');
test('A13 detects the exact live cron checkout and refuses duplicate/unknown schedules',()=>{
 assert.equal(extractScheduledBackupRoot(cron),
   '/data/pos/ozzyl-billing-release-auth064-20261112');
 assert.throws(()=>extractScheduledBackupRoot(cron+'\n'+cron),/MISSING_OR_AMBIGUOUS/);
 assert.throws(()=>extractScheduledBackupRoot(cron.replace('25 3','0 4')),
   /UNEXPECTED_SCHEDULE/);
 assert.throws(()=>extractScheduledBackupRoot(cron.replace('cd /data/pos/','cd /tmp/')),
   /UNEXPECTED_SCHEDULE/);
});
test('A13 detects missing coupon-065 restore role plus missing paired-media receipt',()=>{
 const x=inspectBackupExecutorLineage({
   scheduledBackupSource:legacyBackup,scheduledRestoreSource:legacyRestore,
   candidateBackupSource:sourceBackup,candidateRestoreSource:sourceRestore
 });
 assert.equal(x.hasConfirmedSourceLevelMigrationIncompatibility,true);
 assert.equal(x.missing065RestoreRole,true);
 assert.equal(x.missingJoinedDbMediaReceipt,true);
 assert.equal(x.sourceDrift,true);
 assert.equal(x.archiveRestoredInThisCheck,false);
});
test('A13 accepts reviewed source parity without pretending to certify a restore',()=>{
 const x=inspectBackupExecutorLineage({
  scheduledBackupSource:sourceBackup,scheduledRestoreSource:sourceRestore,
  candidateBackupSource:sourceBackup,candidateRestoreSource:sourceRestore
 });
 assert.equal(x.sourceDrift,false);
 assert.equal(x.hasConfirmedSourceLevelMigrationIncompatibility,false);
 assert.equal(x.archiveRestoredInThisCheck,false);
});
test('A13 never weakens ACL/restore or joined-media candidate requirements',()=>{
 assert.throws(()=>inspectBackupExecutorLineage({
   scheduledBackupSource:sourceBackup,scheduledRestoreSource:legacyRestore,
   candidateBackupSource:legacyBackup,candidateRestoreSource:sourceRestore
 }),/A13_CANDIDATE_BACKUP_SECURITY_REGRESSED/);
 assert.throws(()=>inspectBackupExecutorLineage({
   scheduledBackupSource:sourceBackup,scheduledRestoreSource:sourceRestore,
   candidateBackupSource:sourceBackup,
   candidateRestoreSource:sourceRestore.replace("'--exit-on-error'","'--no-acl',")
 }),/A13_CANDIDATE_BACKUP_SECURITY_REGRESSED/);
});
test('A13 failure categorization discloses no tokens, paths, account keys or filenames',()=>{
 const secret='secret-token-should-not-leak';
 const category=safeBackupFailureCategory(
  'pg_restore: error: role "ozzyl_coupon_writer" does not exist; '+secret
 );
 assert.equal(category,'PG_RESTORE_ACL_ROLE_MISSING');
 assert.ok(!category.includes(secret));
 assert.equal(safeBackupFailureCategory('unknown secret '+secret),
  'CHILD_EXIT_REASON_NOT_PROVEN');
});