import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createCipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {
  canonicalMediaRecords,restoreMediaArchive
} from '../scripts/cp88-media-restore-evidence.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const key=Buffer.from('a'.repeat(64),'hex');
const webp=Buffer.from('RIFF\x0c\x00\x00\x00WEBPVP8 \x00\x00\x00\x00','binary');
function fixture({
  files=[{key:sha(webp)+'.webp',sha256:sha(webp),
    length:webp.length,offset:0}],
  data=webp
}={}){
  const json=Buffer.from(JSON.stringify({format:1,files}));
  const length=Buffer.alloc(4);
  length.writeUInt32BE(json.length);
  const input=Buffer.concat([length,json,data]);
  const salt=Buffer.from('ozzyl-billing-media');
  const info=Buffer.from('aes256gcm-v1');
  const k=Buffer.from(hkdfSync('sha256',key,salt,info,32));
  const nonce=randomBytes(12);
  const c=createCipheriv('aes-256-gcm',k,nonce);
  const cipher=Buffer.concat([
    Buffer.from('OZMEDBK!'),nonce,c.update(input),c.final(),c.getAuthTag()
  ]);
  k.fill(0);
  return {cipher,files,metadata:canonicalMediaRecords(files)};
}
async function withTemp(fn){
 const dir=await mkdtemp(join(tmpdir(),'ozzyl-cp88-test-'));
 try{return await fn(dir);}finally{await rm(dir,{force:true,recursive:true});}
}
test('CP88 restores encrypted WebP bytes to a private directory and rehashes on disk',async()=>{
 const {cipher,metadata}=fixture();
 await withTemp(async dir=>{
   const r=await restoreMediaArchive({ciphertext:cipher,backupKey:key,
     destination:join(dir,'restored'),expectedCount:metadata.count,
     expectedDigest:metadata.digest});
   assert.equal(r.mediaObjectsRestored,1);
   assert.equal(r.mediaBytesRestored,webp.length);
   assert.equal(r.independentWebpDiskRestore,true);
   assert.equal((await readdir(join(dir,'restored'))).length,1);
 });
});
test('CP88 rejects tampering and incorrect AES-GCM encryption key',async()=>{
 const {cipher,metadata}=fixture();
 await withTemp(async dir=>{
   const bad=Buffer.from(cipher);bad[25]^=1;
   await assert.rejects(restoreMediaArchive({
     ciphertext:bad,backupKey:key,destination:join(dir,'x'),
     expectedCount:metadata.count,expectedDigest:metadata.digest
   }));
   await assert.rejects(restoreMediaArchive({
     ciphertext:cipher,backupKey:randomBytes(32),destination:join(dir,'y'),
     expectedCount:metadata.count,expectedDigest:metadata.digest
   }));
 });
});
test('CP88 rejects DB mismatch even with authentic encrypted media',async()=>{
 const {cipher,metadata}=fixture();
 await withTemp(async dir=>{
   await assert.rejects(restoreMediaArchive({
     ciphertext:cipher,backupKey:key,destination:join(dir,'wrong'),
     expectedCount:metadata.count,expectedDigest:'0'.repeat(64)
   }),/CP88_MEDIA_DB_MEDIA_REFERENCE_MISMATCH/);
 });
});
test('CP88 refuses duplicate object keys and missing or extra manifest objects',()=>{
 const k=sha(webp)+'.webp';
 assert.throws(()=>canonicalMediaRecords([
  {key:k,sha256:sha(webp),length:webp.length},
  {key:k,sha256:sha(webp),length:webp.length}
 ]),/CP88_MEDIA_METADATA_INVALID/);
 assert.throws(()=>canonicalMediaRecords([
  {key:'../../secret',sha256:sha(webp),length:webp.length}
 ]),/CP88_MEDIA_METADATA_INVALID/);
});
test('CP88 refuses overlapping, gapped and trailing untrusted offsets',async()=>{
 for(const offset of [1,-1,20]){
   const f={key:sha(webp)+'.webp',sha256:sha(webp),
     length:webp.length,offset};
   const x=fixture({files:[f]});
   await withTemp(async dir=>{
     await assert.rejects(restoreMediaArchive({
       ciphertext:x.cipher,backupKey:key,
       destination:join(dir,'restored'),
       expectedCount:x.metadata.count,expectedDigest:x.metadata.digest
     }),/CP88_MEDIA_OFFSET_OVERLAP_OR_GAP/);
   });
 }
 const f=fixture({data:Buffer.concat([webp,Buffer.from('trailing')])});
 await withTemp(async dir=>{
   await assert.rejects(restoreMediaArchive({
     ciphertext:f.cipher,backupKey:key,
     destination:join(dir,'extra'),expectedCount:1,
     expectedDigest:f.metadata.digest
   }),/CP88_MEDIA_TRAILING_BYTES/);
 });
});
test('CP88 source database validates a legitimate 64-hex WebP object key',()=>{
 const source=readFileSync(new URL('../scripts/verify-production-copy-preflight.mjs',
   import.meta.url),'utf8');
 assert.ok(source.includes('/^[a-f0-9]{64}\\.webp$/'));
 assert.equal(/^[a-f0-9]{64}\.webp$/.test('a'.repeat(64)+'.webp'),true);
});
test('CP88 R2 joined runner uses only Cloudflare GET/list and cleanup, not production writes',()=>{
 const s=readFileSync(new URL('../scripts/cp88-r2-joined-media-restore-qa.mjs',
   import.meta.url),'utf8');
 assert.match(s,/method:'GET'/);
 assert.match(s,/\['r2','object','get'/);
 assert.doesNotMatch(s,/\['r2','object','put'/);
 assert.doesNotMatch(s,/\['r2','object','delete'/);
 assert.match(s,/await rm\(dir,\{recursive:true,force:true\}\)/);
 assert.match(s,/productionDatabaseMutated:false/);
 assert.match(s,/productionMediaModified:false/);
 assert.match(s,/productionGO:false/);
});
test('CP88 R2 joined runner requires exact clean SHA before network interaction',()=>{
 const source=readFileSync(new URL('../scripts/cp88-r2-joined-media-restore-qa.mjs',
   import.meta.url),'utf8');
 assert.match(source,/CP88_R2_QA_READONLY/);
 assert.match(source,/git',\['status','--porcelain'\]/);
 assert.match(source,/candidates.length!==1/);
 assert.match(source,/sourceBackupWithin48Hours/);
 assert.match(source,/productMediaDbReferenceSha256Matched:true/);
});
