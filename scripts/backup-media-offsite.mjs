// Encrypted private R2 product-media archive, download, and independent byte restore.
// Backup only: never a public product-image bucket, never modifies live image files.
import {readdir,readFile,writeFile,mkdtemp,rm,lstat,realpath,stat,mkdir} from 'node:fs/promises';
import {createHash,createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve,basename,join,isAbsolute,sep} from 'node:path';
import {tmpdir} from 'node:os';

if(process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')throw Error('Wrong media backup project');
const hostDir=process.env.BILLING_MEDIA_HOST_DIR;
const key=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64');
if(key.length!==32||!hostDir||!isAbsolute(hostDir)||resolve(hostDir)!==hostDir||
   hostDir==='/'||['/tmp','/var/tmp','/dev/shm'].some(x=>hostDir===x||hostDir.startsWith(x+'/')))
  throw Error('Missing safe durable media path or encryption key');
const mediaStat=await lstat(hostDir);
if(!mediaStat.isDirectory()||mediaStat.isSymbolicLink()||await realpath(hostDir)!==hostDir||
  (mediaStat.mode&0o077)!==0||mediaStat.uid!==process.getuid())
  throw Error('Private media directory must be owned by the runtime and mode 0700');
const files=(await readdir(hostDir,{withFileTypes:true})).filter(e=>e.name!=='.keep');
if(files.some(f=>!f.isFile()||!/^[a-f0-9]{64}\.webp$/.test(f.name)))throw Error('Unexpected media directory entry');
files.sort((a,b)=>a.name.localeCompare(b.name));
const pieces=[],manifest=[],MAX_BYTES=128*1024*1024;
// Validate active DB metadata when Retail media schema is deployed. This
// catches backup timing races (a referenced object missing from the archive).
let metadataReconciled=false,metadataReferences=0;
const execDocker=(sql)=>{
  const args=['exec','ozzyl-billing-postgres-1','psql','-U','ozzyl_owner',
    '-d','ozzyl_billing','-tA','-c',sql];
  const r=spawnSync('docker',args,{encoding:'utf8',timeout:15000,maxBuffer:1024*1024});
  if(r.status!==0)throw Error('Read-only private-media metadata check failed');
  return r.stdout.trim();
};
let cursor=0;
for(const entry of files){
  const path=join(hostDir,entry.name);
  const meta=await lstat(path);
  if(!meta.isFile()||meta.isSymbolicLink()||(meta.mode&0o077)!==0||meta.size>4*1024*1024)
    throw Error('Invalid private media file');
  if(cursor+meta.size>MAX_BYTES)throw Error('Media backup exceeds safe archive limit; use streaming migration before activation');
  const bytes=await readFile(path);
  const digest=createHash('sha256').update(bytes).digest('hex');
  manifest.push({key:entry.name,length:bytes.length,offset:cursor,sha256:digest});
  pieces.push(bytes);cursor+=bytes.length;
}
if(process.env.BILLING_MEDIA_SYNTHETIC_QA!=='1'){
  const schema=execDocker("SELECT to_regclass('public.product_media') IS NOT NULL");
  if(schema!=='t'&&schema!=='f')throw Error('Cannot identify production media schema');
  if(schema==='t'){
    const references=execDocker("SELECT object_key||'|'||content_sha256 FROM product_media ORDER BY object_key");
    const archived=new Map(manifest.map(item=>[item.key,item.sha256]));
    for(const row of (references?references.split(/\r?\n/):[])){
      const [objectKey,hash]=row.split('|');
      if(!archived.has(objectKey)||archived.get(objectKey)!==hash)
        throw Error('Active production media object is absent or altered; retry the joint backup');
      metadataReferences++;
    }
    metadataReconciled=true;
  }
}
// The metadata JSON lives INSIDE the encrypted payload; object keys are never
// printed or sent to a public endpoint.
const header=Buffer.from(JSON.stringify({format:1,createdAt:new Date().toISOString(),files:manifest}),'utf8');
const length=Buffer.alloc(4);length.writeUInt32BE(header.length);
const plaintext=Buffer.concat([length,header,...pieces]);
const mediaKey=Buffer.from(hkdfSync('sha256',key,Buffer.from('ozzyl-billing-media'),Buffer.from('aes256gcm-v1'),32));
key.fill(0);
const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',mediaKey,nonce);
const encrypted=Buffer.concat([Buffer.from('OZMEDBK!'),nonce,cipher.update(plaintext),cipher.final(),cipher.getAuthTag()]);
const sha=data=>createHash('sha256').update(data).digest('hex');
function cmd(program,args){
  const result=spawnSync(program,args,{encoding:'utf8',timeout:120000,maxBuffer:1024*1024});
  if(result.status!==0||result.error)throw Error(program+' private media R2 operation failed (exit '+result.status+')');
}
const archiveAt=new Date().toISOString();
const id=archiveAt.replaceAll(':','-');
const name='ozzyl-billing-media-'+id+'-'+randomBytes(4).toString('hex')+'.mb1.gcm';
const day=id.slice(0,10);
const bucket='ozzyl-billing-backups';
const qa=process.env.BILLING_MEDIA_SYNTHETIC_QA==='1';
const remote=bucket+'/'+(qa?'qa-media':'media')+'/'+day+'/'+name;
const tmp=await mkdtemp(join(tmpdir(),'ozzyl-media-restore-'));
try{
  const source=join(tmp,name),copy=join(tmp,'downloaded.mb1.gcm'),restore=join(tmp,'restored');
  await writeFile(source,encrypted,{mode:0o600,flag:'wx'});
  cmd('wrangler',['r2','object','put',remote,'--remote','--file',source,'--content-type','application/octet-stream']);
  cmd('wrangler',['r2','object','get',remote,'--remote','--file',copy]);
  const downloaded=await readFile(copy);
  if(sha(downloaded)!==sha(encrypted))throw Error('Encrypted R2 media checksum mismatch');
  if(downloaded.subarray(0,8).toString()!=='OZMEDBK!')throw Error('Wrong media backup format');
  const decrypt=createDecipheriv('aes-256-gcm',mediaKey,downloaded.subarray(8,20));
  decrypt.setAuthTag(downloaded.subarray(-16));
  const decoded=Buffer.concat([decrypt.update(downloaded.subarray(20,-16)),decrypt.final()]);
  const size=decoded.readUInt32BE(0);
  if(size<15||size>4*1024*1024||4+size>decoded.length)throw Error('Invalid media manifest');
  const restored=JSON.parse(decoded.subarray(4,4+size).toString('utf8'));
  if(restored.format!==1||!Array.isArray(restored.files)||restored.files.length!==manifest.length)
    throw Error('Media manifest mismatch');
  await mkdir(restore,{mode:0o700});
  let checked=0;
  for(const item of restored.files){
    if(!/^[a-f0-9]{64}\.webp$/.test(item.key)||!Number.isSafeInteger(item.offset)||
      !Number.isSafeInteger(item.length)||item.offset<0||item.length<0||
      item.offset+item.length>decoded.length-4-size)throw Error('Unsafe restored media object');
    const bytes=decoded.subarray(4+size+item.offset,4+size+item.offset+item.length);
    if(sha(bytes)!==item.sha256)throw Error('Media object checksum failed');
    const target=join(restore,item.key);
    await writeFile(target,bytes,{mode:0o600,flag:'wx'});
    if(sha(await readFile(target))!==item.sha256)throw Error('Independent restored media file mismatch');
    checked++;
  }
  if(checked!==manifest.length)throw Error('Not all media objects restored');
  console.log(JSON.stringify({status:'PASS',qaSynthetic:qa,
    objects:checked,bytes:cursor,archiveBytes:encrypted.length,
    encryptedSha256:sha(encrypted),r2Checksum:'MATCH',
    isolatedFileRestore:'PASS',mediaMetadataReconciled:metadataReconciled,
    activeMetadataReferences:metadataReferences,remoteIsPrivateBackup:true,
    mediaR2Object:remote,mediaCreatedAt:archiveAt}));
}finally{
  mediaKey.fill(0);
  await rm(tmp,{recursive:true,force:true});
}
