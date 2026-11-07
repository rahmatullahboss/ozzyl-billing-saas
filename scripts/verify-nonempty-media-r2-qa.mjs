/**
 * One-off PRIVATE synthetic media R2 round-trip. Never reads or writes the
 * merchant's configured media folder, database or production R2 media prefix.
 * Run only with BILLING_MEDIA_SYNTHETIC_QA=1 and canonical protected env.
 * A passed synthetic test is not certification of real merchant media recovery.
 */
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import sharp from 'sharp';

if(process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing'||
  process.env.BILLING_MEDIA_SYNTHETIC_QA!=='1')
  throw Error('REFUSE: explicit canonical Billing synthetic QA gate required');
const key=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64');
if(key.length!==32)throw Error('REFUSE: protected backup encryption key not configured');
key.fill(0);
const root=resolve(process.cwd());
if(!/^\/data\/pos\/ozzyl-billing-(?:saas|gated-matrix-[a-z0-9-]+)$/.test(root)||
    process.env.BILLING_MEDIA_HOST_DIR===root)
  throw Error('REFUSE: synthetic QA requires an authorized Billing checkout');
const directory=await mkdtemp(join(root,'qa-r2-media-'+randomUUID().slice(0,8)+'-'));
try{
  const bytes=await sharp({create:{
    width:20,height:20,channels:3,background:'#395e7c'
  }}).webp({quality:82}).toBuffer();
  const name=createHash('sha256').update(bytes).digest('hex')+'.webp';
  await writeFile(join(directory,name),bytes,{mode:0o600,flag:'wx'});
  const result=spawnSync(process.execPath,['scripts/backup-media-offsite.mjs'],{
    cwd:root,env:{...process.env,BILLING_MEDIA_HOST_DIR:directory,
      BILLING_MEDIA_SYNTHETIC_QA:'1'},
    encoding:'utf8',timeout:180000,maxBuffer:1024*1024
  });
  if(result.error||result.status!==0)
    throw Error('Synthetic private R2 media verification failed; exit '+result.status+
      ' (secret/provider output intentionally withheld)');
  let parsed;
  try{parsed=JSON.parse((result.stdout??'').trim());}
  catch{throw Error('Synthetic R2 media verification did not return structured PASS');}
  if(parsed.status!=='PASS'||parsed.qaSynthetic!==true||parsed.objects!==1||
    parsed.bytes!==bytes.length||parsed.r2Checksum!=='MATCH'||
    parsed.isolatedFileRestore!=='PASS'||parsed.remoteIsPrivateBackup!==true||
    parsed.mediaMetadataReconciled!==false)
    throw Error('Synthetic R2 media verification contract failed');
  console.log(JSON.stringify({status:'PASS',scope:'SYNTHETIC_NONEMPTY_MEDIA_ONLY',
    objects:parsed.objects,bytes:parsed.bytes,r2Checksum:parsed.r2Checksum,
    isolatedFileRestore:parsed.isolatedFileRestore,qaSynthetic:parsed.qaSynthetic,
    remoteIsPrivateBackup:true,productionMediaRead:false,productionMediaModified:false,
    productionMetadataReconciled:false}));
}finally{
  await rm(directory,{recursive:true,force:true});
}
