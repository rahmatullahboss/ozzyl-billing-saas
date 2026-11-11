/** CP87: pure metadata/checksum validation for a restored production DB copy.
 * No secrets, production credentials, file discovery, network or SQL writes.
 * A passing restore is NEVER legal consent, hardware or production release GO.
 */
import {createHash} from 'node:crypto';
import {basename} from 'node:path';

const ARCHIVE=/^ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm$/;
const MANIFEST=/export const MIGRATION_FILES=\[([\s\S]*?)\]\s*as const/;
const MIGRATION=/'([0-9]{3}_[a-z0-9_]+\.sql)'/g;
const SHA256=/^[0-9a-f]{64}$/;

/** Timestamp comes from canonical archive name, NOT filesystem mtime or log. */
export function archiveSnapshotInfo(path,now=Date.now()){
  const filename=basename(path);
  const match=ARCHIVE.exec(filename);
  if(!match)throw Error('CP87_ARCHIVE_NAME_INVALID');
  const iso=match[1].replace(/T(\d{2})-(\d{2})-(\d{2})\./,'T$1:$2:$3.');
  const at=Date.parse(iso);
  if(!Number.isFinite(at))throw Error('CP87_ARCHIVE_TIMESTAMP_INVALID');
  const ageHours=(now-at)/3600000;
  if(ageHours < -1/12)throw Error('CP87_ARCHIVE_FUTURE_TIMESTAMP');
  return {
    archiveSnapshotUtc:new Date(at).toISOString(),
    sourceBackupAgeHours:Math.round(Math.max(0,ageHours)*100)/100,
    sourceBackupWithin48Hours:ageHours>=-1/12 && ageHours<=48,
    sourceArchiveIsCurrentProductionNotProven:true
  };
}
export function expectedManifestFiles(source){
  const block=MANIFEST.exec(source);
  if(!block)throw Error('CP87_MANIFEST_BLOCK_NOT_FOUND');
  const names=[...block[1].matchAll(MIGRATION)].map(m=>m[1]);
  const versions=names.map(n=>Number(n.slice(0,3)));
  if(names.length<35||new Set(names).size!==names.length||
     new Set(versions).size!==versions.length)
    throw Error('CP87_MANIFEST_INVALID');
  return names;
}
export function expectedMigrationChecksum(text){
  return createHash('sha256').update(text,'utf8').digest('hex');
}
/** Detect a passed migration command with a partial, tampered or wrong ledger.
 * All recorded version filenames/checksums must equal the candidate source.
 */
export function verifyMigrationLedger(rows,files,sourceChecksums){
  if(!Array.isArray(rows)||!Array.isArray(files)||!Array.isArray(sourceChecksums)||
     rows.length!==files.length||sourceChecksums.length!==files.length)
    throw Error('CP87_MIGRATION_LEDGER_COUNT_MISMATCH');
  for(let i=0;i<files.length;i++){
    const observed=rows[i];
    if(observed?.filename!==files[i]||!SHA256.test(observed?.checksum??'')||
       observed.checksum!==sourceChecksums[i])
      throw Error('CP87_MIGRATION_CHECKSUM_OR_PREFIX_MISMATCH');
  }
  return {verifiedMigrationLedgerEntries:files.length,
    verifiedMigrationSha256Parity:true};
}
export function assertMigrationCommandResults(runs,expectedCount){
  if(!Array.isArray(runs)||runs.length!==2||
     !Number.isSafeInteger(expectedCount)||expectedCount<35)
    throw Error('CP87_MIGRATION_REPLAY_INVALID');
  for(const [i,run] of runs.entries()){
    if(run?.status!=='MIGRATION_PASS'||run?.ledgerEntries!==expectedCount||
       !Number.isSafeInteger(run.applied)||!Number.isSafeInteger(run.skipped)||
       run.applied+run.skipped!==expectedCount)
      throw Error('CP87_MIGRATION_COMMAND_RESULT_INVALID');
    if(i===1&&(run.applied!==0||run.skipped!==expectedCount))
      throw Error('CP87_MIGRATION_REPLAY_CHANGED_SCHEMA');
  }
  return {firstRunApplied:runs[0].applied,
    secondRunApplied:0,secondRunSkipped:expectedCount};
}
