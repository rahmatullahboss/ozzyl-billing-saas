/**
 * G11 065 read-only R2 media archive recovery for the same DB backup.
 * Restores actual private bytes into an independent temporary directory.
 * NEVER reads/writes the production media directory or running PostgreSQL.
 *
 * The paired production-copy runner supplies the DB snapshot's authoritative
 * reference count and fingerprint, not the live database's current version.
 */
import assert from 'node:assert/strict';
import {createHash,createDecipheriv,hkdfSync} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,mkdir,rm,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';

const mediaPath=/^ozzyl-billing-backups\/media\/(\d{4}-\d{2}-\d{2})\/ozzyl-billing-media-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.mb1\.gcm$/;
const hash=x=>createHash('sha256').update(x).digest('hex');
const hex64=/^[a-f0-9]{64}$/;
const fileKey=/^[a-f0-9]{64}\.webp$/;
const MAX_ARCHIVE=130*1024*1024;

export function validatePairedMediaIdentity(remote,dbBackupTimestamp){
  const match=mediaPath.exec(remote);
  assert.ok(match,'Unsafe or unknown private R2 media archive path');
  assert.equal(match[1],match[2].slice(0,10),'R2 media archive day mismatch');
  const dbMs=Date.parse(dbBackupTimestamp);
  const mediaMs=Date.parse(match[2].replace(
    /T(\d{2})-(\d{2})-(\d{2})\./,'T$1:$2:$3.'));
  assert.ok(Number.isFinite(dbMs)&&Number.isFinite(mediaMs),
    'Invalid paired backup timestamps');
  const delta=mediaMs-dbMs;
  // Snapshot should precede media archive generation, with a small
  // read/write scheduling tolerance. Wider gaps are NOT an atomic pair.
  assert.ok(delta>=-60_000&&delta<=20*60_000,
    'Media backup is not paired with this DB snapshot');
  return {deltaMilliseconds:delta,archiveDate:match[1]};
}

export async function restoreAndVerifyPrivateMedia({
  encrypted,key,expectedEncryptedSha256,expectedDbReferenceSha256,
  expectedDbReferenceCount,restoreDir
}){
  assert.ok(Buffer.isBuffer(encrypted)&&encrypted.length>=40&&
    encrypted.length<=MAX_ARCHIVE,'Encrypted media archive size invalid');
  assert.ok(hex64.test(expectedEncryptedSha256)&&
    hash(encrypted)===expectedEncryptedSha256,
    'Encrypted media R2 checksum mismatch');
  assert.ok(hex64.test(expectedDbReferenceSha256),
    'Restored DB media-reference digest missing');
  assert.ok(Number.isSafeInteger(expectedDbReferenceCount)&&
    expectedDbReferenceCount>=0&&expectedDbReferenceCount<=10000,
    'Restored DB media-reference count invalid');
  assert.ok(Buffer.isBuffer(key)&&key.length===32,'Invalid AES-256 backup key');
  assert.equal(encrypted.subarray(0,8).toString('ascii'),'OZMEDBK!',
    'Unsupported encrypted media archive');
  const derived=Buffer.from(hkdfSync('sha256',key,
    Buffer.from('ozzyl-billing-media'),Buffer.from('aes256gcm-v1'),32));
  let plain;
  try{
    const cipher=createDecipheriv('aes-256-gcm',derived,encrypted.subarray(8,20));
    cipher.setAuthTag(encrypted.subarray(-16));
    plain=Buffer.concat([
      cipher.update(encrypted.subarray(20,-16)),cipher.final()
    ]);
  }finally{derived.fill(0);}
  assert.ok(plain.length>=4,'Empty decrypted media');
  const manifestSize=plain.readUInt32BE(0);
  assert.ok(manifestSize>=15&&manifestSize<=4*1024*1024&&
    manifestSize+4<=plain.length,'Invalid encrypted media manifest length');
  const manifest=JSON.parse(plain.subarray(4,4+manifestSize).toString('utf8'));
  assert.equal(manifest.format,1,'Unsupported private-media manifest');
  assert.ok(Array.isArray(manifest.files)&&manifest.files.length<=10000,
    'Invalid private-media file list');
  assert.ok(Number.isFinite(Date.parse(manifest.createdAt)),
    'Private-media timestamp missing');
  const contentOffset=4+manifestSize;
  let offset=0;
  const seen=new Set();
  for(const file of manifest.files){
    assert.ok(file&&fileKey.test(file.key)&&!seen.has(file.key),
      'Unsafe or duplicate private-media key');
    seen.add(file.key);
    assert.ok(hex64.test(file.sha256)&&
      Number.isSafeInteger(file.offset)&&Number.isSafeInteger(file.length)&&
      file.offset===offset&&file.length>=0&&file.length<=4*1024*1024,
      'Noncontiguous or invalid private-media record');
    assert.ok(contentOffset+offset+file.length<=plain.length,
      'Private-media archive exceeds verified buffer');
    offset+=file.length;
  }
  assert.equal(contentOffset+offset,plain.length,
    'Unverified trailing private-media archive bytes');
  // Exact snapshot binding: SHA-256(JSON.stringify([[objectKey,sha256,size],...]))
  // is computed from the RESTORED production DB's product_media table.
  // This strict equality also rejects unpaired or stale unreferenced files.
  const refs=manifest.files.map(file=>[file.key,file.sha256,file.length])
    .sort((a,b)=>a[0].localeCompare(b[0]));
  assert.equal(refs.length,expectedDbReferenceCount,
    'Media archive object count differs from restored DB snapshot');
  assert.equal(hash(JSON.stringify(refs)),expectedDbReferenceSha256,
    'Media bytes do not match restored production DB references');
  await mkdir(restoreDir,{recursive:false,mode:0o700});
  let verifiedBytes=0;
  for(const file of manifest.files){
    const bytes=plain.subarray(
      contentOffset+file.offset,contentOffset+file.offset+file.length);
    assert.equal(hash(bytes),file.sha256,'Encrypted media object SHA mismatch');
    const restored=join(restoreDir,file.key);
    await writeFile(restored,bytes,{mode:0o600,flag:'wx'});
    const reloaded=await readFile(restored);
    assert.equal(hash(reloaded),file.sha256,
      'Independently restored private media byte mismatch');
    verifiedBytes+=reloaded.length;
  }
  return {
    status:'MEDIA_BYTES_RESTORED_AND_DB_REFERENCES_MATCH',
    verifiedObjects:manifest.files.length,verifiedBytes,
    encryptedSha256:hash(encrypted),
    restoredDbReferenceSha256:expectedDbReferenceSha256,
    privateArchiveOnly:true,productionMediaChanged:false
  };
}

async function main(){
  let directory;
  try{
    assert.equal(process.env.G11_COUPON065_MEDIA_R2_QA,'YES',
      'Explicit media restore preflight only');
    assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
    const [remote,expectedHash,refHash,refCountRaw,dbStamp]=process.argv.slice(2);
    const identity=validatePairedMediaIdentity(remote,dbStamp);
    assert.ok(hex64.test(expectedHash)&&hex64.test(refHash));
    assert.ok(/^\d{1,5}$/.test(refCountRaw??''));
    directory=await mkdtemp(join(tmpdir(),'g11-065-private-media-restore-'));
    const archive=join(directory,'downloaded.mb1.gcm');
    // GET only; wrangler credentials are already managed by the host.
    const request=spawnSync('wrangler',['r2','object','get',remote,
      '--remote','--file',archive],{
      cwd:'/data/pos/ozzyl-billing-production',encoding:'utf8',
      timeout:110000,maxBuffer:1024*1024
    });
    if(request.error||request.status!==0)
      throw Error('Private-media encrypted R2 GET failed');
    const metadata=await stat(archive);
    assert.ok(metadata.isFile()&&metadata.size<=MAX_ARCHIVE,
      'Encrypted R2 media file invalid');
    const key=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64');
    try{
      const result=await restoreAndVerifyPrivateMedia({
        encrypted:await readFile(archive),key,
        expectedEncryptedSha256:expectedHash,
        expectedDbReferenceSha256:refHash,
        expectedDbReferenceCount:Number(refCountRaw),
        restoreDir:join(directory,'restored')
      });
      console.log(JSON.stringify({...result,
        archiveDate:identity.archiveDate,
        productionDatabaseMutated:false,productionGo:false
      }));
    }finally{key.fill(0);}
  }catch(error){
    process.exitCode=1;
    console.log(JSON.stringify({
      status:'G11_COUPON065_PRIVATE_MEDIA_RESTORE_HOLD',
      reason:String(error?.message??error).slice(0,190),
      productionDatabaseMutated:false,productionGo:false
    }));
  }finally{if(directory)await rm(directory,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
  await main();
