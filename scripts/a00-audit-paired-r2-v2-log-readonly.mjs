/** A00 metadata-only V2 paired R2 receipt check. No secrets, R2 GET, DB or cron writes.
 * A paired log receipt is not a replacement for independent source-matched restore.
 */
import {readFile,lstat,realpath} from 'node:fs/promises';
import {archiveSnapshotInfo} from './cp87-backup-evidence.mjs';
import {selectCP88PairedR2Receipt} from './cp88-paired-archive-receipt.mjs';

const file='/data/pos/ozzyl-billing-production/logs/offsite-backup.log';
let outcome;
try{
  const stat=await lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>=4*1024*1024||
    (stat.mode&0o077)!==0||await realpath(file)!==file)
    throw Error('PRIVATE_BACKUP_LOG_GUARD_FAILED');
  const log=await readFile(file,'utf8');
  const marker=/^OFFSITE BACKUP PASS (ozzyl-billing-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[a-f0-9]{8}\.pgc\.gcm) bytes \d+ R2 download checksum MATCH; (?:isolated )?PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+)$/gm;
  const backups=[...log.matchAll(marker)].map(m=>({name:m[1],
    logObjects:Number(m[2]),logReferences:Number(m[3]),...archiveSnapshotInfo(m[1])}))
    .sort((a,b)=>b.archiveSnapshotUtc.localeCompare(a.archiveSnapshotUtc));
  const latest=backups[0];
  if(!latest)throw Error('FRESH_PAIRED_BACKUP_MARKER_MISSING');
  const pair=selectCP88PairedR2Receipt(log,latest);
  outcome={status:'A00_PAIRED_V2_LOG_METADATA_PASS',latestBackupUtc:latest.archiveSnapshotUtc,
    pairedReceiptPresent:true,dbAndMediaObjectIdentityPatternVerified:true,
    encryptedDigestsFormatVerified:true,mediaObjects:pair.mediaObjects,
    archiveTimeGapSeconds:pair.archiveTimeGapSeconds,
    actualR2GetPerformed:false,actualR2RestoreCertified:false,
    productionDataModified:false,productionGO:false};
}catch(e){
  outcome={status:'A00_PAIRED_V2_LOG_METADATA_HOLD',
    reason:String(e.message??e).slice(0,100),
    actualR2GetPerformed:false,actualR2RestoreCertified:false,
    productionDataModified:false,productionGO:false};
  process.exitCode=2;
}
console.log(JSON.stringify(outcome));
