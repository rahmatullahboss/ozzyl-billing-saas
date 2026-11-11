/** CP88 independent media decrypt / actual file-byte restore.
 * Pure, no R2 network, no live media reads, no DB reads.
 * Reuses neither the production media uploader nor its restore code.
 * Caller passes encrypted archive, protected backup key and a **private**
 * destination belonging to an automatic-cleanup temporary directory.
 */
import {createHash,createDecipheriv,hkdfSync} from 'node:crypto';
import {mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';

const KEY=/^[a-f0-9]{64}\.webp$/;
const SHA=/^[a-f0-9]{64}$/;
const LIMIT=128*1024*1024;
const IMAGE_LIMIT=4*1024*1024;
const sha=x=>createHash('sha256').update(x).digest('hex');
function fail(x){throw Error('CP88_MEDIA_'+x);}
export function canonicalMediaRecords(records){
  if(!Array.isArray(records)||records.length>10000)
    fail('METADATA_INVALID');
  const seen=new Set();
  const sorted=records.map(x=>{
    const key=x?.key,hash=x?.sha256,length=x?.length;
    if(typeof key!=='string'||!KEY.test(key)||
       typeof hash!=='string'||!SHA.test(hash)||
       !Number.isSafeInteger(length)||length<1||length>IMAGE_LIMIT||
       seen.has(key))fail('METADATA_INVALID');
    seen.add(key);
    return [key,hash,length];
  }).sort((a,b)=>a[0].localeCompare(b[0]));
  return {count:sorted.length,digest:sha(JSON.stringify(sorted))};
}
export async function restoreMediaArchive({
  ciphertext,backupKey,destination,expectedCount,expectedDigest
}){
  if(!Buffer.isBuffer(ciphertext)||ciphertext.length<48||
     ciphertext.length>LIMIT+4*1024*1024||
     !Buffer.isBuffer(backupKey)||backupKey.length!==32||
     !Number.isSafeInteger(expectedCount)||expectedCount<1||
     !SHA.test(expectedDigest??''))fail('INPUT_INVALID');
  if(ciphertext.subarray(0,8).toString('ascii')!=='OZMEDBK!')
    fail('ENVELOPE_INVALID');
  const mediaKey=Buffer.from(hkdfSync('sha256',backupKey,
    Buffer.from('ozzyl-billing-media'),Buffer.from('aes256gcm-v1'),32));
  let decoded;
  try{
    const decrypt=createDecipheriv('aes-256-gcm',mediaKey,
      ciphertext.subarray(8,20));
    decrypt.setAuthTag(ciphertext.subarray(-16));
    decoded=Buffer.concat([
      decrypt.update(ciphertext.subarray(20,-16)),decrypt.final()]);
  }finally{mediaKey.fill(0);}
  try{
    if(decoded.length<20)fail('DATA_TOO_SHORT');
    const manifestLength=decoded.readUInt32BE(0);
    if(manifestLength<15||manifestLength>4*1024*1024||
       manifestLength+4>=decoded.length)fail('MANIFEST_LENGTH_INVALID');
    let parsed;
    try{parsed=JSON.parse(decoded.subarray(4,4+manifestLength)
      .toString('utf8'));}
    catch{fail('MANIFEST_JSON_INVALID');}
    if(parsed?.format!==1||!Array.isArray(parsed.files)||
       parsed.files.length!==expectedCount)fail('MANIFEST_COUNT_INVALID');
    const files=parsed.files;
    const records=canonicalMediaRecords(files);
    if(records.count!==expectedCount||records.digest!==expectedDigest)
      fail('DB_MEDIA_REFERENCE_MISMATCH');
    // The archived manifest has untrusted offsets: require a non-overlapping,
    // contiguous partition of the full decrypted file section and no extras.
    const ordered=[...files].sort((a,b)=>a.offset-b.offset);
    let position=0;
    const base=4+manifestLength;
    for(const f of ordered){
      if(!Number.isSafeInteger(f.offset)||f.offset!==position)
        fail('OFFSET_OVERLAP_OR_GAP');
      if(!Number.isSafeInteger(f.length)||f.length<1||f.length>IMAGE_LIMIT)
        fail('OBJECT_LENGTH_INVALID');
      position+=f.length;
      if(position>LIMIT||position>decoded.length-base)
        fail('OBJECT_OUT_OF_BOUNDS');
    }
    if(position!==decoded.length-base)fail('TRAILING_BYTES');
    await mkdir(destination,{mode:0o700});
    let restoredBytes=0;
    // Restore every encrypted object to a fresh, private, disposable location
    // and re-read it from disk; never write to BILLING_MEDIA_HOST_DIR.
    for(const f of files){
      const bytes=decoded.subarray(base+f.offset,base+f.offset+f.length);
      if(sha(bytes)!==f.sha256)fail('OBJECT_SHA256_MISMATCH');
      if(bytes.length<12||
         bytes.toString('ascii',0,4)!=='RIFF'||
         bytes.toString('ascii',8,12)!=='WEBP')
        fail('OBJECT_NOT_WEBP');
      const target=join(destination,f.key);
      await writeFile(target,bytes,{flag:'wx',mode:0o600});
      const meta=await lstat(target);
      if(!meta.isFile()||meta.isSymbolicLink()||
         (meta.mode & 0o077)!==0||
         sha(await readFile(target))!==f.sha256)
        fail('DISK_RESTORE_MISMATCH');
      restoredBytes+=f.length;
    }
    return {
      mediaObjectsRestored:files.length,
      mediaBytesRestored:restoredBytes,
      productMediaReferenceSha256:records.digest,
      archiveEncryptedSha256:sha(ciphertext),
      independentWebpDiskRestore:true
    };
  }finally{decoded?.fill(0);}
}
