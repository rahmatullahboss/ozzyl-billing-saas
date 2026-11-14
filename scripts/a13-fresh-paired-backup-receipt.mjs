/** Pure parser for the existing backup-offsite.mjs joined success receipts. */
import assert from 'node:assert/strict';

export function parsePairedReceipts(stdout,{now=Date.now()}={}){
  const lines=String(stdout).trim().split(/\r?\n/).filter(Boolean);
  const pass=lines.filter(line=>line.startsWith('OFFSITE BACKUP PASS '));
  const paired=lines.filter(line=>line.startsWith('G11_PAIRED_R2_BACKUP_V2 '));
  assert.equal(pass.length,1,'A13_BACKUP_DB_MEDIA_RECEIPT_MISSING');
  assert.equal(paired.length,1,'A13_BACKUP_PAIRED_V2_RECEIPT_MISSING');
  const match=/^OFFSITE BACKUP PASS (ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm) bytes (\d+) R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+)$/.exec(pass[0]);
  assert.ok(match,'A13_BACKUP_RESTORE_RECEIPT_UNVERIFIED');
  const receipt=JSON.parse(paired[0].slice('G11_PAIRED_R2_BACKUP_V2 '.length));
  const time=Date.parse(match[2].replace(/T(\d{2})-(\d{2})-(\d{2})\./,'T$1:$2:$3.'));
  assert.ok(Number.isFinite(time)&&now>=time&&now-time<600000,
    'A13_BACKUP_RECEIPT_NOT_FRESH');
  const objects=Number(match[4]),refs=Number(match[5]);
  assert.ok(Number(match[3])>200&&Number(match[3])<256*1024*1024&&
    objects>0&&objects===refs&&
    receipt.mediaObjects===objects&&receipt.mediaMetadataReferences===refs,
    'A13_BACKUP_DB_MEDIA_COUNT_MISMATCH');
  assert.equal(receipt.dbR2Object,
    'ozzyl-billing-backups/daily/'+match[2].slice(0,10)+'/'+match[1]);
  assert.ok(/^[a-f0-9]{64}$/.test(receipt.dbEncryptedSha256)&&
    /^[a-f0-9]{64}$/.test(receipt.mediaEncryptedSha256));
  assert.equal(receipt.independentDbAndMediaRestorePass,true);
  assert.ok(receipt.mediaR2Object?.startsWith(
    'ozzyl-billing-backups/media/'+match[2].slice(0,10)+'/'));
  assert.ok(Number.isFinite(Date.parse(receipt.mediaCreatedAt)));
  assert.ok(Math.abs(Date.parse(receipt.mediaCreatedAt)-time)<=20*60*1000,
    'A13_BACKUP_PAIR_WINDOW_MISMATCH');
  return {marker:pass[0],pairedLine:paired[0],filename:match[1],time,objects,refs};
}
