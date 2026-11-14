import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {selectCP88PairedR2Receipt} from '../scripts/cp88-paired-archive-receipt.mjs';

const at='2026-11-14T14:46:23.781Z';
const file='ozzyl-billing-2026-11-14T14-46-23.781Z-e5fa195c.pgc.gcm';
const mediaAt='2026-11-14T14:46:45.125Z';
const media='ozzyl-billing-backups/media/2026-11-14/ozzyl-billing-media-2026-11-14T14-46-45.125Z-aabbccdd.mb1.gcm';
const backup={name:file,archiveSnapshotUtc:at,sourceBackupWithin48Hours:true,
  logObjects:1,logReferences:1};
const receipt={
  dbR2Object:'ozzyl-billing-backups/daily/2026-11-14/'+file,
  dbBackupAt:at,dbEncryptedSha256:'a'.repeat(64),mediaR2Object:media,
  mediaEncryptedSha256:'b'.repeat(64),mediaCreatedAt:mediaAt,
  mediaObjects:1,mediaMetadataReferences:1,independentDbAndMediaRestorePass:true
};
function log(r=receipt){
  return 'OFFSITE BACKUP PASS '+file+' bytes 670890 R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects 1 active metadata references 1\n'+
    'G11_PAIRED_R2_BACKUP_V2 '+JSON.stringify(r)+'\n';
}
test('CP88 binds two R2 GETs to exact authenticated private V2 pair',()=>{
  const p=selectCP88PairedR2Receipt(log(),backup);
  assert.equal(p.dbObject,receipt.dbR2Object);
  assert.equal(p.mediaObject,receipt.mediaR2Object);
  assert.equal(p.dbCipherSha256,receipt.dbEncryptedSha256);
  assert.equal(p.mediaCipherSha256,receipt.mediaEncryptedSha256);
  assert.equal(p.mediaObjects,1);
  assert.equal(p.archiveTimeGapSeconds,21);
});
test('CP88 rejects omitted, duplicated, tampered or stale paired receipt',()=>{
  assert.throws(()=>selectCP88PairedR2Receipt(log().split('\n')[0],backup));
  assert.throws(()=>selectCP88PairedR2Receipt(log()+log(),backup));
  assert.throws(()=>selectCP88PairedR2Receipt(log(),{...backup,sourceBackupWithin48Hours:false}));
  for(const change of [
    {dbR2Object:receipt.dbR2Object.replace('/daily/','/qa/')},
    {mediaR2Object:media.replace('/media/','/qa-media/')},
    {mediaCreatedAt:'2026-11-14T14:47:00.000Z'},
    {mediaCreatedAt:'2026-11-14T14:46:00.000Z',
      mediaR2Object:media.replace('14-46-45.125','14-46-00.000')},
    {dbEncryptedSha256:'0'},
    {mediaEncryptedSha256:'0'},
    {independentDbAndMediaRestorePass:false},
    {mediaObjects:2},
    {dbBackupAt:'2026-11-13T14:46:23.781Z'}
  ])assert.throws(()=>selectCP88PairedR2Receipt(log({...receipt,...change}),backup));
});
test('CP88 uses restricted Wrangler GET with exact ciphertext hash checks, without second API token',()=>{
  const code=readFileSync(fileURLToPath(new URL(
    '../scripts/cp88-r2-joined-media-restore-qa.mjs',import.meta.url)),'utf8');
  assert.match(code,/selectCP88PairedR2Receipt\(logBody,backup\)/);
  assert.match(code,/pair\.dbCipherSha256/);
  assert.match(code,/pair\.mediaCipherSha256/);
  assert.doesNotMatch(code,/CLOUDFLARE_API_TOKEN|r2\/buckets\//);
});
