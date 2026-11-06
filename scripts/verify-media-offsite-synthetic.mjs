// Test the production-compatible encrypted media backup using one synthetic WebP.
// Never place test images into the production media directory.
import {mkdtemp,writeFile,chmod,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import sharp from 'sharp';
const dir=await mkdtemp('/data/pos/ozzyl-billing-media-qa-');
try{
  await chmod(dir,0o700);
  const key=randomBytes(32).toString('hex')+'.webp';
  const image=await sharp({create:{width:32,height:32,channels:3,background:'#007d76'}}).webp().toBuffer();
  await writeFile(resolve(dir,key),image,{mode:0o600,flag:'wx'});
  const script=resolve(import.meta.dirname,'backup-media-offsite.mjs');
  const env={...process.env,BILLING_MEDIA_HOST_DIR:dir,BILLING_MEDIA_SYNTHETIC_QA:'1'};
  const envFile=process.env.BILLING_ENV_FILE??'.env.production';
  const r=spawnSync(process.execPath,['--env-file='+envFile,script],{cwd:process.cwd(),env,encoding:'utf8',timeout:120000});
  if(r.status!==0)throw Error('Synthetic media R2 QA failed: '+String(r.stderr).slice(-700));
  const output=JSON.parse(r.stdout.trim());
  if(output.status!=='PASS'||output.qaSynthetic!==true||output.objects!==1||
    output.bytes!==image.length||output.r2Checksum!=='MATCH'||
    output.isolatedFileRestore!=='PASS')throw Error('Synthetic media R2 QA incomplete');
  console.log(JSON.stringify({status:'PASS',syntheticMediaObjects:1,restoredBytes:output.bytes,
    encryptedR2RoundTrip:true,productionMediaDirectoryUntouched:true}));
}finally{
  await rm(dir,{recursive:true,force:true});
}
