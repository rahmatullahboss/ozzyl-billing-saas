import test from 'node:test';
import assert from 'node:assert/strict';
import {
  G20_CRON_SUFFIX,G20_OLD_CRON,G20_WATCHDOG,
  planG20BackupCron,parseG20PairedBackup,assertG20IndependentRestore
} from '../scripts/a13-g20-backup-cutover-policy.mjs';

const release='/data/pos/ozzyl-billing-release-a00-20261114-47a2f4ad';
const cron=['# ozzyl-billing-production-offsite-backup',G20_OLD_CRON,
  '# OZZYL-BILLING-WATCHDOG-20261105',G20_WATCHDOG,
  '0 1 * * * echo unrelated', ''].join('\n');
test('G20 preserves every unrelated cron entry and existing watchdog byte-for-byte',()=>{
 const p=planG20BackupCron(cron,release);
 assert.equal(p.changed,true);
 assert.equal(p.content,cron.replace(G20_OLD_CRON,
   '25 3 * * * cd '+release+G20_CRON_SUFFIX));
 assert.equal(planG20BackupCron(p.content,release).changed,false);
 assert.equal(p.unrelatedCronUnchanged,true);
});
test('G20 cron refuses unknown backup, duplicate marker/job, altered watchdog or unexpected release root',()=>{
 for(const bad of [
  cron.replace(G20_OLD_CRON,'25 3 * * * cd /tmp/evil && scripts/backup-offsite.mjs'),
  cron+G20_OLD_CRON+'\n',
  cron.replace('# OZZYL-BILLING-WATCHDOG-20261105',''),
  cron.replace(G20_WATCHDOG,G20_WATCHDOG.replace('10 */2','0 */2'))
 ])assert.throws(()=>planG20BackupCron(bad,release));
 assert.throws(()=>planG20BackupCron(cron,'/data/pos/ozzyl-a00-release-ready-20261113'));
});
const at='2026-11-14T09:45:12.000Z';
const file='ozzyl-billing-2026-11-14T09-45-12.000Z-01234567.pgc.gcm';
const db='ozzyl-billing-backups/daily/2026-11-14/'+file;
const media='ozzyl-billing-backups/media/2026-11-14/ozzyl-billing-media-2026-11-14T09-46-10.000Z-89abcdef.mb1.gcm';
const paired={dbR2Object:db,dbEncryptedSha256:'a'.repeat(64),dbBackupAt:at,
 mediaR2Object:media,mediaEncryptedSha256:'b'.repeat(64),
 mediaCreatedAt:'2026-11-14T09:46:10.000Z',mediaObjects:1,mediaMetadataReferences:1,
 independentDbAndMediaRestorePass:true};
function receipts(p=paired){
 return 'OFFSITE BACKUP PASS '+file+
   ' bytes 667001 R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects 1 active metadata references 1\n'+
   'G11_PAIRED_R2_BACKUP_V2 '+JSON.stringify(p);
}
const now=Date.parse('2026-11-14T09:49:00.000Z');
test('G20 paired fresh DB and media receipt is exact and cryptographically identifiable',()=>{
 const x=parseG20PairedBackup(receipts(),now);
 assert.equal(x.mediaObjects,1);assert.equal(x.archiveUtc,at);
 assert.equal(x.verifiedDbAndMediaRestore,true);
});
test('G20 refuses DB-only, old timestamp, modified media metadata/hash, forged object and unproven restore',()=>{
 assert.throws(()=>parseG20PairedBackup(receipts().split('\n')[0],now));
 assert.throws(()=>parseG20PairedBackup(receipts(),now+700000));
 for(const change of [
   {mediaMetadataReferences:0},
   {mediaR2Object:media.replace('media/2026-11-14','qa-media/2026-11-14')},
   {dbEncryptedSha256:'0'},
   {independentDbAndMediaRestorePass:false},
   {dbBackupAt:'2026-11-13T09:45:12.000Z'},
   {mediaCreatedAt:'2026-11-14T12:46:10.000Z'}
 ])assert.throws(()=>parseG20PairedBackup(receipts({...paired,...change}),now));
});
const sha='c'.repeat(40);
const restore={status:'CP88_INDEPENDENT_DB_MEDIA_R2_RESTORE_PASS',verifiedCodeSha:sha,
 databaseArchiveUtc:at,productionR2ObjectsRead:2,migrationLedgerVerified:72,
 archiveOriginalLedgerVerified:62,firstMigrationRunApplied:10,
 secondMigrationRunApplied:0,mediaObjectsRestored:1,actualWebpBytesRestored:50000,
 mediaObjectBytesCertified:true,independentMediaDiskByteSha256Pass:true,
 productMediaDbReferenceSha256Matched:true,productionDatabaseMutated:false,
 productionMediaModified:false,productionGO:false};
test('G20 independent R2 restore requires original 62→72 migrations, real bytes and zero production writes',()=>{
 const pair=parseG20PairedBackup(receipts(),now);
 assert.equal(assertG20IndependentRestore(restore,sha,pair).independentRestoreVerified,true);
 for(const change of [
  {verifiedCodeSha:'d'.repeat(40)},{migrationLedgerVerified:65},
  {archiveOriginalLedgerVerified:61},{firstMigrationRunApplied:4},
  {secondMigrationRunApplied:1},{actualWebpBytesRestored:0},
  {independentMediaDiskByteSha256Pass:false},{productionDatabaseMutated:true}
 ])assert.throws(()=>assertG20IndependentRestore({...restore,...change},sha,pair));
});
