/** Bind CP88 independent R2 GETs to the exact private paired V2 receipt.
 * Avoids needing a second Cloudflare management API token: the existing
 * authenticated Wrangler R2 object GET is sufficient for read-only retrieval.
 * Pure validation; no network, filesystem, credentials or production writes.
 */
import assert from 'node:assert/strict';

const SUCCESS=/^OFFSITE BACKUP PASS (ozzyl-billing-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[0-9a-f]{8}\.pgc\.gcm) bytes ([0-9]+) R2 download checksum MATCH; (?:isolated )?PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects ([0-9]+) active metadata references ([0-9]+)$/;
const MEDIA=/^ozzyl-billing-backups\/media\/(\d{4}-\d{2}-\d{2})\/ozzyl-billing-media-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[0-9a-f]{8}\.mb1\.gcm$/;
const HASH=/^[a-f0-9]{64}$/;
const PREFIX='G11_PAIRED_R2_BACKUP_V2 ';

export function selectCP88PairedR2Receipt(log,backup){
  assert.ok(typeof log==='string'&&log.length<4*1024*1024,
    'CP88_PAIRED_LOG_INVALID');
  assert.ok(backup&&typeof backup.name==='string'&&
    typeof backup.archiveSnapshotUtc==='string'&&
    backup.sourceBackupWithin48Hours===true,
    'CP88_PAIRED_BACKUP_INVALID');
  const lines=log.split(/\r?\n/), found=[];
  for(let i=0;i<lines.length;i++){
    if(!lines[i].startsWith('OFFSITE BACKUP PASS '+backup.name+' bytes '))continue;
    const marker=SUCCESS.exec(lines[i]);
    assert.ok(marker&&marker[1]===backup.name,'CP88_PAIRED_SUCCESS_MARKER_TAMPERED');
    assert.ok(lines[i+1]?.startsWith(PREFIX),'CP88_PAIRED_V2_RECEIPT_MISSING');
    let receipt;
    try{receipt=JSON.parse(lines[i+1].slice(PREFIX.length));}
    catch{throw Error('CP88_PAIRED_V2_RECEIPT_INVALID_JSON');}
    found.push({marker,receipt});
  }
  assert.equal(found.length,1,'CP88_PAIRED_SUCCESS_MARKER_NOT_UNIQUE');
  const {marker,receipt}=found[0];
  const day=backup.name.slice(14,24), expectedDb=
    'ozzyl-billing-backups/daily/'+day+'/'+backup.name;
  assert.equal(receipt.dbR2Object,expectedDb,'CP88_PAIRED_DB_OBJECT_WRONG');
  assert.equal(receipt.dbBackupAt,backup.archiveSnapshotUtc,
    'CP88_PAIRED_DB_TIMESTAMP_WRONG');
  const count=Number(marker[3]), refs=Number(marker[4]);
  assert.ok(Number.isSafeInteger(count)&&count>0&&
    Number.isSafeInteger(refs)&&count===refs&&
    count===backup.logObjects&&refs===backup.logReferences&&
    receipt.mediaObjects===count&&receipt.mediaMetadataReferences===refs,
    'CP88_PAIRED_MEDIA_COUNT_MISMATCH');
  assert.ok(Number(marker[2])>200&&Number(marker[2])<256*1024*1024,
    'CP88_PAIRED_DB_ARCHIVE_SIZE_INVALID');
  assert.match(receipt.dbEncryptedSha256??'',HASH,
    'CP88_PAIRED_DB_CIPHER_DIGEST_MISSING');
  assert.match(receipt.mediaEncryptedSha256??'',HASH,
    'CP88_PAIRED_MEDIA_CIPHER_DIGEST_MISSING');
  const media=MEDIA.exec(receipt.mediaR2Object??'');
  assert.ok(media&&media[1]===day,'CP88_PAIRED_MEDIA_OBJECT_INVALID');
  const iso=media[2].replace(/T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.');
  assert.equal(receipt.mediaCreatedAt,iso,'CP88_PAIRED_MEDIA_TIMESTAMP_WRONG');
  const start=Date.parse(backup.archiveSnapshotUtc),end=Date.parse(iso);
  assert.ok(Number.isFinite(start)&&Number.isFinite(end)&&
    end>=start&&end-start<=180000,'CP88_PAIRED_MEDIA_WINDOW_WRONG');
  assert.equal(receipt.independentDbAndMediaRestorePass,true,
    'CP88_PAIRED_INITIAL_RESTORE_UNPROVEN');
  return Object.freeze({
    dbObject:receipt.dbR2Object,mediaObject:receipt.mediaR2Object,
    dbCipherSha256:receipt.dbEncryptedSha256,
    mediaCipherSha256:receipt.mediaEncryptedSha256,
    mediaArchiveUtc:iso,mediaObjects:count,
    archiveTimeGapSeconds:Math.round((end-start)/1000)
  });
}
