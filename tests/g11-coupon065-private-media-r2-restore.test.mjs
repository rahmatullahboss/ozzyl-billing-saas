import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,createHash,createCipheriv,hkdfSync} from 'node:crypto';
import {
  restoreAndVerifyPrivateMedia,validatePairedMediaIdentity
} from '../scripts/g11-coupon065-media-r2-restore-readonly.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const key=randomBytes(32);
const sample=a=>Buffer.from('RIFF___WEBP-synthetic-'+a,'utf8');
function archive(contents,duplicate=false,extra=Buffer.alloc(0)){
  const files=[];let offset=0;
  for(const content of contents){
    files.push({key:sha(content)+'.webp',offset,
      length:content.length,sha256:sha(content)});
    offset+=content.length;
  }
  if(duplicate&&files.length)files.push({...files[0],offset});
  const header=Buffer.from(JSON.stringify({
    format:1,createdAt:'2026-11-12T09:36:00.000Z',files
  }), 'utf8');
  const len=Buffer.alloc(4);len.writeUInt32BE(header.length);
  const plain=Buffer.concat([len,header,...contents,extra]);
  const mediaKey=Buffer.from(hkdfSync('sha256',key,
    Buffer.from('ozzyl-billing-media'),Buffer.from('aes256gcm-v1'),32));
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',mediaKey,nonce);
  const encrypted=Buffer.concat([
    Buffer.from('OZMEDBK!'),nonce,cipher.update(plain),
    cipher.final(),cipher.getAuthTag()
  ]);
  mediaKey.fill(0);
  const refs=files.map(x=>[x.key,x.sha256,x.length])
    .sort((a,b)=>a[0].localeCompare(b[0]));
  return {encrypted,digest:sha(JSON.stringify(refs)),count:files.length,files};
}
async function withDir(callback){
  const tmp=await mkdtemp(join(tmpdir(),'g11-065-media-unit-'));
  try{return await callback(tmp);}finally{await rm(tmp,{recursive:true,force:true});}
}
test('V2 media recovery: decrypt, restore actual bytes and match DB snapshot fingerprint',async()=>{
  const content=[sample('a'),sample('b')],a=archive(content);
  await withDir(async tmp=>{
    const result=await restoreAndVerifyPrivateMedia({
      encrypted:a.encrypted,key,expectedEncryptedSha256:sha(a.encrypted),
      expectedDbReferenceSha256:a.digest,expectedDbReferenceCount:2,
      restoreDir:join(tmp,'restored')
    });
    assert.equal(result.status,'MEDIA_BYTES_RESTORED_AND_DB_REFERENCES_MATCH');
    assert.equal(result.verifiedBytes,content.reduce((n,x)=>n+x.length,0));
    assert.equal(result.verifiedObjects,2);
    for(let i=0;i<content.length;i++)
      assert.deepEqual(await readFile(join(tmp,'restored',a.files[i].key)),content[i]);
  });
});
test('V2 media recovery: wrong encrypted checksum and wrong DB snapshot are denied',async()=>{
  const a=archive([sample('a')]);
  await withDir(async tmp=>{
    const params={encrypted:a.encrypted,key,expectedEncryptedSha256:sha(a.encrypted),
      expectedDbReferenceSha256:a.digest,expectedDbReferenceCount:1,
      restoreDir:join(tmp,'restored')};
    await assert.rejects(()=>restoreAndVerifyPrivateMedia({
      ...params,expectedEncryptedSha256:sha('tampered')
    }),/checksum/i);
    await assert.rejects(()=>restoreAndVerifyPrivateMedia({
      ...params,expectedDbReferenceSha256:sha('stale snapshot')
    }),/references/i);
    await assert.rejects(()=>restoreAndVerifyPrivateMedia({
      ...params,expectedDbReferenceCount:2
    }),/count differs/i);
  });
});
test('V2 media recovery: wrong key, duplicate object and trailing bytes fail closed',async()=>{
  const base=archive([sample('a')]);
  await withDir(async tmp=>{
    const params={encrypted:base.encrypted,key:randomBytes(32),
      expectedEncryptedSha256:sha(base.encrypted),
      expectedDbReferenceSha256:base.digest,expectedDbReferenceCount:1,
      restoreDir:join(tmp,'restored')};
    await assert.rejects(()=>restoreAndVerifyPrivateMedia(params));
    const duplicate=archive([sample('a')],true);
    await assert.rejects(()=>restoreAndVerifyPrivateMedia({
      ...params,key,encrypted:duplicate.encrypted,
      expectedEncryptedSha256:sha(duplicate.encrypted)
    }),/duplicate/i);
    const trailing=archive([sample('a')],false,Buffer.from('unverified'));
    await assert.rejects(()=>restoreAndVerifyPrivateMedia({
      ...params,key,encrypted:trailing.encrypted,
      expectedEncryptedSha256:sha(trailing.encrypted)
    }),/trailing/i);
  });
});
test('V2 R2 media archive must correspond to the identical bounded DB backup window',()=>{
  const db='2026-11-12T09:35:00.000Z';
  const accepted='ozzyl-billing-backups/media/2026-11-12/'+
    'ozzyl-billing-media-2026-11-12T09-39-00.000Z-aabbccdd.mb1.gcm';
  assert.equal(validatePairedMediaIdentity(accepted,db).deltaMilliseconds,240000);
  assert.throws(()=>validatePairedMediaIdentity(
    accepted,'2026-11-12T08:00:00.000Z'),/not paired/);
  assert.throws(()=>validatePairedMediaIdentity(accepted.replace(
    'media/2026-11-12/','media/2026-11-11/'),db),/day mismatch/);
  assert.throws(()=>validatePairedMediaIdentity(
    '../media/2026-11-12/hijack.mb1.gcm',db),/unsafe/i);
});
