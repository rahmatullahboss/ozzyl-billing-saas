import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parsePairedReceipts} from '../scripts/a13-fresh-paired-backup-receipt.mjs';

const iso='2026-11-14T09-50-00.000Z',date='2026-11-14';
const filename='ozzyl-billing-'+iso+'-a1b2c3d4.pgc.gcm';
const pass='OFFSITE BACKUP PASS '+filename+
  ' bytes 665213 R2 download checksum MATCH; PostgreSQL RESTORE PASS; '+
  'MEDIA RESTORE PASS; media objects 1 active metadata references 1';
const data={
  dbR2Object:'ozzyl-billing-backups/daily/'+date+'/'+filename,
  dbEncryptedSha256:'a'.repeat(64),
  mediaR2Object:'ozzyl-billing-backups/media/'+date+'/' +
    'ozzyl-billing-media-2026-11-14T09-51-00.000Z-11223344.mb1.gcm',
  mediaEncryptedSha256:'b'.repeat(64),mediaCreatedAt:'2026-11-14T09:51:00.000Z',
  mediaObjects:1,mediaMetadataReferences:1,independentDbAndMediaRestorePass:true
};
const v2=(x)=>'G11_PAIRED_R2_BACKUP_V2 '+JSON.stringify(x);
const now=Date.parse('2026-11-14T09:52:00.000Z');
const parse=(p=pass,d=data,clock=now)=>parsePairedReceipts(p+'\n'+v2(d),{now:clock});

test('paired R2 restore receipt matches exact DB archive, actual media count and fresh window',()=>{
  const result=parse();
  assert.equal(result.objects,1);
  assert.equal(result.refs,1);
  assert.equal(result.marker,pass);
  assert.equal(result.pairedLine,v2(data));
});
test('missing, duplicated, DB-only, synthetic and failed restore markers never pass',()=>{
  for(const value of [
    '',pass.replace('MEDIA RESTORE PASS; media objects 1 active metadata references 1','media not configured'),
    pass+'\n'+pass,pass.replace('MEDIA RESTORE PASS','MEDIA RESTORE FAIL'),
    pass.replace('R2 download checksum MATCH','R2 checksum SKIPPED'),
    pass.replace('PostgreSQL RESTORE PASS','PostgreSQL RESTORE FAIL')
  ])assert.throws(()=>parsePairedReceipts(value+'\n'+v2(data),{now}));
});
test('tampered identity, checksum, media references, expired and future success markers denied',()=>{
  for(const changed of [
    {...data,dbR2Object:'ozzyl-billing-backups/daily/2026-11-13/'+filename},
    {...data,dbEncryptedSha256:'x'.repeat(64)},
    {...data,mediaEncryptedSha256:'x'.repeat(64)},
    {...data,mediaObjects:0},
    {...data,mediaMetadataReferences:0},
    {...data,mediaObjects:2},
    {...data,independentDbAndMediaRestorePass:false},
    {...data,mediaCreatedAt:'2026-11-14T10:20:00.000Z'},
    {...data,mediaR2Object:'ozzyl-billing-public/media/'+filename}
  ])assert.throws(()=>parse(pass,changed));
  assert.throws(()=>parse(pass,data,Date.parse('2026-11-14T10:30:00.000Z')));
  assert.throws(()=>parse(pass,data,Date.parse('2026-11-14T09:49:00.000Z')));
});
