/**
 * Validate the latest production encrypted DB + private-media paired V2
 * receipt from the protected log WITHOUT network, credentials, downloads or
 * customer data. This is not independent R2 ciphertext byte verification.
 */
import {readFile,realpath,lstat} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {archiveSnapshotInfo} from './cp87-backup-evidence.mjs';
import {selectCP88PairedR2Receipt} from './cp88-paired-archive-receipt.mjs';

const file='/data/pos/ozzyl-billing-production/logs/offsite-backup.log';
const stat=await lstat(file);
assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=4*1024*1024);
assert.equal(await realpath(file),file);
const body=await readFile(file,'utf8');
const pattern=/OFFSITE BACKUP PASS (ozzyl-billing-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[a-f0-9]{8}\.pgc\.gcm) bytes \d+ R2 download checksum MATCH; (?:isolated )?PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+)/g;
const backups=[...body.matchAll(pattern)].map(x=>({
 name:x[1],logObjects:Number(x[2]),logReferences:Number(x[3]),
 ...archiveSnapshotInfo(x[1])
})).sort((a,b)=>b.archiveSnapshotUtc.localeCompare(a.archiveSnapshotUtc));
assert.ok(backups.length>0,'No successful paired R2 DB+media backup marker');
const backup=backups[0];
assert.equal(backup.sourceBackupWithin48Hours,true,'Latest paired marker is stale');
const pair=selectCP88PairedR2Receipt(body,backup);
assert.equal(pair.mediaObjects,backup.logObjects);
const report={
 status:'A00_PAIRED_R2_V2_RECEIPT_METADATA_PASS',
 dbArchiveUtc:backup.archiveSnapshotUtc,
 mediaArchiveUtc:pair.mediaArchiveUtc,
 gapSeconds:pair.archiveTimeGapSeconds,
 mediaObjects:pair.mediaObjects,
 originalMetadataReferences:backup.logReferences,
 dbCiphertextDigestPresent:/^[a-f0-9]{64}$/.test(pair.dbCipherSha256),
 mediaCiphertextDigestPresent:/^[a-f0-9]{64}$/.test(pair.mediaCipherSha256),
 logReportsIndependentDbMediaRestore:true,
 independentR2BytesReFetched:false,
 decryptedRestoreReExecuted:false,
 customerDataRead:false,
 productionChanged:false,
 releaseQualified:false
};
console.log(JSON.stringify(report));
