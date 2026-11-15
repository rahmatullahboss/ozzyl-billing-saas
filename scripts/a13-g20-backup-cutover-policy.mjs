/** Pure G20 operator cutover contract. No filesystem/network/secret access. */
import assert from 'node:assert/strict';

export const G20_OLD_ROOT='/data/pos/ozzyl-billing-release-auth064-20261112';
export const G20_CRON_SUFFIX=' && mkdir -p logs && chmod 700 logs && PATH=/home/user/.local/bin:/usr/bin:/bin /usr/bin/node --env-file=.env.production scripts/backup-offsite.mjs >> logs/offsite-backup.log 2>&1';
export const G20_WATCHDOG='10 */2 * * * cd /data/pos/ozzyl-billing-discount-live-20261106 && umask 077 && BILLING_ALERT_TO=contact@ozzyl.com /usr/bin/node --env-file=.env.production /data/pos/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs >> logs/backup-watchdog.log 2>&1';
export const G20_OLD_CRON='25 3 * * * cd '+G20_OLD_ROOT+G20_CRON_SUFFIX;
const RELEASE=/^\/data\/pos\/ozzyl-billing-release-a00-\d{8}-[a-f0-9]{8}$/;
const HEX64=/^[a-f0-9]{64}$/;
const TS=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function planG20BackupCron(cron,releaseRoot){
  assert.ok(typeof cron==='string'&&cron.length<512*1024,'G20_CRON_INVALID_INPUT');
  assert.match(releaseRoot??'',RELEASE,'G20_RELEASE_ROOT_UNAPPROVED');
  const lines=cron.split('\n');
  assert.equal(lines.filter(line=>line==='# ozzyl-billing-production-offsite-backup').length,1,
    'G20_CRON_BACKUP_MARKER_MISSING_OR_DUPLICATE');
  assert.equal(lines.filter(line=>line==='# OZZYL-BILLING-WATCHDOG-20261105').length,1,
    'G20_CRON_WATCHDOG_MARKER_MISSING_OR_DUPLICATE');
  assert.equal(lines.filter(line=>line===G20_WATCHDOG).length,1,
    'G20_CRON_WATCHDOG_CHANGED');
  const current=lines.filter(line=>line.includes('scripts/backup-offsite.mjs')&&!line.trim().startsWith('#'));
  const target='25 3 * * * cd '+releaseRoot+G20_CRON_SUFFIX;
  assert.equal(current.length,1,'G20_CRON_BACKUP_MISSING_OR_DUPLICATE');
  assert.ok([G20_OLD_CRON,target].includes(current[0]),'G20_CRON_BACKUP_UNREVIEWED');
  const next=lines.map(line=>line===G20_OLD_CRON?target:line).join('\n');
  const changed=cron!==next;
  return Object.freeze({content:next,changed,oldRoot:G20_OLD_ROOT,newRoot:releaseRoot,
    schedule:'03:25 UTC',unrelatedCronUnchanged:true,watchdogPreserved:true});
}

export function parseG20PairedBackup(stdout,now=Date.now()){
  const lines=String(stdout??'').trim().split(/\r?\n/);
  assert.equal(lines.length,2,'G20_BACKUP_TWO_RECEIPTS_REQUIRED');
  const db=/^OFFSITE BACKUP PASS (ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm) bytes (\d+) R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+)$/.exec(lines[0]);
  assert.ok(db,'G20_BACKUP_DB_AND_MEDIA_RESTORE_MARKER_INVALID');
  assert.ok(lines[1].startsWith('G11_PAIRED_R2_BACKUP_V2 '),'G20_BACKUP_V2_RECEIPT_MISSING');
  let paired;try{paired=JSON.parse(lines[1].slice('G11_PAIRED_R2_BACKUP_V2 '.length));}
  catch{throw Error('G20_BACKUP_V2_RECEIPT_INVALID_JSON');}
  const at=Date.parse(db[2].replace(/T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.'));
  const mediaAt=Date.parse(paired.mediaCreatedAt);
  assert.ok(Number.isFinite(at)&&at<=now+300000&&now-at>=0&&now-at<600000,
    'G20_BACKUP_NOT_FRESH');
  const objects=Number(db[4]),references=Number(db[5]);
  assert.ok(objects>0&&objects===references&&objects===paired.mediaObjects&&
    objects===paired.mediaMetadataReferences,'G20_BACKUP_MEDIA_REFERENCE_MISMATCH');
  assert.ok(Number(db[3])>200&&Number(db[3])<256*1024*1024,
    'G20_BACKUP_ENCRYPTED_DATABASE_SIZE_INVALID');
  const day=db[2].slice(0,10),expectedDb='ozzyl-billing-backups/daily/'+day+'/'+db[1];
  assert.equal(paired.dbR2Object,expectedDb,'G20_BACKUP_DB_OBJECT_MISMATCH');
  assert.match(paired.mediaR2Object??'',
    /^ozzyl-billing-backups\/media\/\d{4}-\d{2}-\d{2}\/ozzyl-billing-media-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[a-f0-9]{8}\.mb1\.gcm$/,
    'G20_BACKUP_MEDIA_OBJECT_INVALID');
  assert.ok(paired.mediaR2Object.startsWith('ozzyl-billing-backups/media/'+day+'/'),
    'G20_BACKUP_MEDIA_DAY_MISMATCH');
  assert.equal(paired.dbBackupAt,new Date(at).toISOString(),
    'G20_BACKUP_DB_ARCHIVE_TIMESTAMP_MISMATCH');
  assert.ok(TS.test(paired.dbBackupAt)&&TS.test(paired.mediaCreatedAt)&&
    Number.isFinite(mediaAt)&&mediaAt-at>=-60000&&mediaAt-at<=1200000,
    'G20_BACKUP_PAIR_TIME_WINDOW_INVALID');
  assert.ok(HEX64.test(paired.dbEncryptedSha256??'')&&
    HEX64.test(paired.mediaEncryptedSha256??''),
    'G20_BACKUP_AUTHENTICATED_HASH_MISSING');
  assert.equal(paired.independentDbAndMediaRestorePass,true,'G20_BACKUP_RESTORE_NOT_VERIFIED');
  return Object.freeze({logLines:lines.join('\n')+'\n',dbObject:paired.dbR2Object,
    archiveUtc:new Date(at).toISOString(),mediaObjects:objects,referenceCount:references,
    dbDigest:paired.dbEncryptedSha256,mediaDigest:paired.mediaEncryptedSha256,
    verifiedDbAndMediaRestore:true});
}

export function assertG20IndependentRestore(result,sha,archive){
  assert.ok(result&&result.status==='CP88_INDEPENDENT_DB_MEDIA_R2_RESTORE_PASS',
    'G20_INDEPENDENT_R2_RESTORE_NOT_CERTIFIED');
  assert.equal(result.verifiedCodeSha,sha,'G20_RESTORED_SOURCE_SHA_MISMATCH');
  assert.equal(result.databaseArchiveUtc,archive.archiveUtc,'G20_RESTORED_ARCHIVE_MISMATCH');
  assert.equal(result.productionR2ObjectsRead,2,'G20_INDEPENDENT_OBJECT_COUNT_INVALID');
  assert.equal(result.migrationLedgerVerified,73,'G20_RESTORED_LEDGER_INCOMPLETE');
  assert.equal(result.archiveOriginalLedgerVerified,62,'G20_RESTORED_LIVE_HISTORY_MISMATCH');
  assert.equal(result.firstMigrationRunApplied,11,'G20_RESTORED_FORWARD_COUNT_MISMATCH');
  assert.equal(result.secondMigrationRunApplied,0,'G20_RESTORED_REPLAY_NOT_IDEMPOTENT');
  assert.equal(result.mediaObjectsRestored,archive.mediaObjects,
    'G20_MEDIA_RESTORE_OBJECT_COUNT_MISMATCH');
  assert.ok(result.actualWebpBytesRestored>0,'G20_PRIVATE_MEDIA_BYTES_UNPROVEN');
  assert.equal(result.mediaObjectBytesCertified,true,'G20_PRIVATE_MEDIA_NOT_CERTIFIED');
  assert.equal(result.independentMediaDiskByteSha256Pass,true,'G20_MEDIA_DISK_HASH_MISMATCH');
  assert.equal(result.productMediaDbReferenceSha256Matched,true,'G20_MEDIA_DB_REFERENCE_MISMATCH');
  assert.equal(result.productionDatabaseMutated,false,'G20_RECOVERY_MUTATED_PRODUCTION');
  assert.equal(result.productionMediaModified,false,'G20_RECOVERY_MODIFIED_MEDIA');
  assert.equal(result.productionGO,false,'G20_RECOVERY_MUST_NOT_AUTHORIZE_RELEASE');
  return Object.freeze({independentRestoreVerified:true,archiveUtc:archive.archiveUtc,
    restoredMediaObjects:archive.mediaObjects});
}
