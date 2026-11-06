// Daily production backup: AES-256-GCM pg_dump -> private R2 bucket -> download -> isolated restore.
// Run from repo root with: node --env-file=.env.production scripts/backup-offsite.mjs
import {spawnSync} from 'node:child_process';
import {readFile,mkdtemp,rm,stat,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,basename,resolve} from 'node:path';
import {tmpdir} from 'node:os';

const root=process.cwd();
const bucket='ozzyl-billing-backups';
if(process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')throw new Error('Refusing backup outside canonical production project');
if(!process.env.BILLING_BACKUP_KEY_B64)throw new Error('Missing encrypted backup key');
function run(command,args,timeout=180000){
  const result=spawnSync(command,args,{cwd:root,encoding:'utf8',timeout,maxBuffer:1024*1024});
  if(result.error||result.status!==0){
    // Don't log potentially sensitive details or stderr of account-backed commands.
    throw new Error(command+' step failed with exit '+String(result.status)+'; check secure operator logs');
  }
  return result.stdout.trim();
}
const output=run(process.execPath,['--env-file=.env.production','scripts/pilot-backup.mjs']);
const match=output.match(/Encrypted backup created:\s+(.+?)\s+bytes:\s+\d+/);
if(!match)throw new Error('Local encrypted backup path not returned');
const local=resolve(match[1]);
const dir=resolve(process.env.BILLING_BACKUP_DIR||'backups/production');
if(!local.startsWith(dir+'/'))throw new Error('Backup path escaped configured directory');
const filename=basename(local);
if(!/^ozzyl-billing-[a-zA-Z0-9:.-]+\.pgc\.gcm$/.test(filename))throw new Error('Unexpected backup name');
const day=filename.slice(14,24);
const remote=bucket+'/daily/'+day+'/'+filename;
const digest=input=>createHash('sha256').update(input).digest('hex');
const tmp=await mkdtemp(join(tmpdir(),'ozzyl-billing-r2-check-'));
const downloaded=join(tmp,filename);
try{
  run('wrangler',['r2','object','put',remote,'--remote','--file',local,'--content-type','application/octet-stream']);
  run('wrangler',['r2','object','get',remote,'--remote','--file',downloaded]);
  const [source,copy]=await Promise.all([readFile(local),readFile(downloaded)]);
  if(digest(source)!==digest(copy))throw new Error('R2 object checksum differs from local encrypted backup');
  const result=run(process.execPath,['--env-file=.env.production','scripts/pilot-restore-check.mjs',downloaded]);
  if(!result.includes('RESTORE PASS'))throw new Error('Offsite restored data failed integrity gate');
  if(process.env.BILLING_MEDIA_HOST_DIR){
    const mediaOutput=run(process.execPath,['scripts/backup-media-offsite.mjs'],180000);
    let media;
    try{media=JSON.parse(mediaOutput);}catch{throw Error('Media archive returned no verifiable restore result');}
    if(media.status!=='PASS'||media.r2Checksum!=='MATCH'||media.isolatedFileRestore!=='PASS'||
      media.mediaMetadataReconciled!==true){
      throw Error('Media backup/DB metadata reconciliation failed; combined release backup NOT certified');
    }
    console.log('OFFSITE BACKUP PASS',filename,'bytes',source.length,
      'R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS;',
      'media objects',media.objects,'active metadata references',media.activeMetadataReferences);
  }else{
    console.log('OFFSITE BACKUP PASS',filename,'bytes',source.length,
      'R2 download checksum MATCH; PostgreSQL RESTORE PASS; media not configured');
  }
}finally{
  await rm(tmp,{recursive:true,force:true});
}
