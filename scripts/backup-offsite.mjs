// Daily production backup: AES-256-GCM pg_dump -> private R2 bucket -> download -> isolated restore.
// Run from repo root with: node --env-file=.env.production scripts/backup-offsite.mjs
import {spawnSync} from 'node:child_process';
import {readFile,mkdtemp,rm,stat,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,basename,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {safeBackupFailureCategory} from './a13-backup-executor-policy.mjs';
import {OPENING_RESTORE_MARKER,readOpeningRestoreProof} from './gl04-opening-restore-proof.mjs';

const root=process.cwd();
const bucket='ozzyl-billing-backups';
if(process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')throw new Error('Refusing backup outside canonical production project');
if(!process.env.BILLING_BACKUP_KEY_B64)throw new Error('Missing encrypted backup key');
function run(command,args,timeout=180000,stage='UNCLASSIFIED'){
  const result=spawnSync(command,args,{cwd:root,encoding:'utf8',timeout,maxBuffer:1024*1024});
  if(result.error||result.status!==0){
    // Don't log potentially sensitive details or stderr of account-backed commands.
    // Static stage + allowlisted category only: never print child stderr, R2
    // object keys, credentials, command-line args or archive payloads.
    throw new Error('BILLING_BACKUP_'+stage+'_'+
      safeBackupFailureCategory(result.stderr)+'_EXIT_'+
      String(result.status??'PROCESS_ERROR'));
  }
  return result.stdout.trim();
}
const envFile=process.env.BILLING_ENV_FILE||'.env.production';
const output=run(process.execPath,['--env-file='+envFile,'scripts/pilot-backup.mjs'],
  180000,'ENCRYPTED_DATABASE_DUMP');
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
  run('wrangler',['r2','object','put',remote,'--remote','--file',local,'--content-type','application/octet-stream'],
    180000,'DATABASE_R2_PUT');
  run('wrangler',['r2','object','get',remote,'--remote','--file',downloaded],
    180000,'DATABASE_R2_GET');
  const [source,copy]=await Promise.all([readFile(local),readFile(downloaded)]);
  if(digest(source)!==digest(copy))throw new Error('R2 object checksum differs from local encrypted backup');
  const result=run(process.execPath,['--env-file='+envFile,'scripts/pilot-restore-check.mjs',downloaded],
    180000,'DISPOSABLE_PG18_RESTORE_VERIFY');
  if(!result.includes('RESTORE PASS'))throw new Error('Offsite restored data failed integrity gate');
  const opening=readOpeningRestoreProof(result);
  if(process.env.BILLING_MEDIA_HOST_DIR){
    const mediaOutput=run(process.execPath,['scripts/backup-media-offsite.mjs'],
      180000,'PRIVATE_MEDIA_R2_VERIFY');
    let media;
    try{media=JSON.parse(mediaOutput);}catch{throw Error('Media archive returned no verifiable restore result');}
    if(media.status!=='PASS'||media.r2Checksum!=='MATCH'||media.isolatedFileRestore!=='PASS'||
      media.mediaMetadataReconciled!==true){
      throw Error('Media backup/DB metadata reconciliation failed; combined release backup NOT certified');
    }
    // Validate exact paired receipt BEFORE reporting successful offsite backup.
    const parsedDb=filename.match(/^ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm$/);
    if(!parsedDb||
      !/^ozzyl-billing-backups\/media\/\d{4}-\d{2}-\d{2}\/ozzyl-billing-media-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[a-f0-9]{8}\.mb1\.gcm$/.test(media.mediaR2Object??'')||
      !/^[a-f0-9]{64}$/.test(media.encryptedSha256??''))
      throw Error('Paired R2 media receipt identity missing or invalid');
    const dbAt=Date.parse(parsedDb[1].replace(/T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.'));
    const mediaAt=Date.parse(media.mediaCreatedAt);
    if(!Number.isFinite(dbAt)||!Number.isFinite(mediaAt)||
      mediaAt-dbAt< -60_000||mediaAt-dbAt>20*60_000)
      throw Error('Encrypted DB and media archives were not created in one bounded backup window');
    console.log('OFFSITE BACKUP PASS',filename,'bytes',source.length,
      'R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS;',
      'media objects',media.objects,'active metadata references',media.activeMetadataReferences);
    // Separate V2 receipt preserves the historical daily backup log contract.
    console.log('G11_PAIRED_R2_BACKUP_V2 '+JSON.stringify({
      dbR2Object:remote,dbEncryptedSha256:digest(source),
      dbBackupAt:parsedDb[1].replace(/T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.'),
      mediaR2Object:media.mediaR2Object,
      mediaEncryptedSha256:media.encryptedSha256,
      mediaCreatedAt:media.mediaCreatedAt,
      mediaArchiveBytes:media.archiveBytes,
      mediaObjects:media.objects,
      mediaMetadataReferences:media.activeMetadataReferences,
      independentDbAndMediaRestorePass:true
    }));
    console.log(OPENING_RESTORE_MARKER+JSON.stringify({...opening,archiveAt:parsedDb[1].replace(/T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.')}));
  }else{
    console.log('OFFSITE BACKUP PASS',filename,'bytes',source.length,
      'R2 download checksum MATCH; PostgreSQL RESTORE PASS; media not configured');
    console.log(OPENING_RESTORE_MARKER+JSON.stringify(opening));
  }
}finally{
  await rm(tmp,{recursive:true,force:true});
}
