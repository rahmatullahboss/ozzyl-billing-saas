/** CP88: independent production-derived DB + private WebP-media joined restore.
 * READ-ONLY R2 GET and List Objects only. No backup/upload/deploy/live SQL.
 * Source: latest successful DB+media backup log marker, paired with exactly
 * one media archive created within 3 minutes after the DB archive.
 *
 * Requires an exact clean SHA, opt-in and protected original config:
 * CP88_R2_QA_READONLY=YES CP88_EXPECTED_SHA=<40hex>
 * node --env-file=/data/pos/ozzyl-billing-production/.env.production \
 *   scripts/cp88-r2-joined-media-restore-qa.mjs
 *
 * Neither DB row values nor file contents are printed. All temporary files
 * are confined to a private directory and destroyed in finally.
 */
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,realpath,lstat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {archiveSnapshotInfo} from './cp87-backup-evidence.mjs';
import {restoreMediaArchive} from './cp88-media-restore-evidence.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const logFile='/data/pos/ozzyl-billing-production/logs/offsite-backup.log';
const configFile='/data/pos/ozzyl-billing-production/.env.production';
const bucket='ozzyl-billing-backups';
const expected=process.env.CP88_EXPECTED_SHA??'';
const shaPattern=/^[0-9a-f]{40}$/;
if(process.env.CP88_R2_QA_READONLY!=='YES'||process.env.CI||
    process.env.GITHUB_ACTIONS||process.env.NODE_ENV==='production'||
    !shaPattern.test(expected))
  throw Error('CP88 exact clean SHA + local-only R2 read opt-in required');
function run(program,args,options={}){
  const r=spawnSync(program,args,{
    cwd:root,encoding:'utf8',env:options.env??process.env,
    timeout:options.timeout??30000,maxBuffer:2*1024*1024
  });
  if(r.status!==0||r.error)
    throw Error('CP88 '+(options.label??'local')+
      ' verification unavailable; no production write attempted');
  return r.stdout.trim();
}
if(run('git',['rev-parse','HEAD'])!==expected||
   run('git',['status','--porcelain'])!=='')
  throw Error('CP88 source not exact clean tested SHA');
async function requireRealPrivate(path,maxBytes){
  const m=await lstat(path);
  if(!m.isFile()||m.isSymbolicLink()||
     await realpath(path)!==path||m.size>maxBytes||
     (m.mode&0o077)!==0)
    throw Error('CP88 privileged evidence path is not private and regular');
}
await requireRealPrivate(logFile,4*1024*1024);
const configResolved=await realpath(configFile);
if(configResolved!=='/data/pos/ozzyl-billing-saas/.env.production')
  throw Error('CP88 protected config symlink points elsewhere');
await requireRealPrivate(configResolved,16384);
const account=process.env.CLOUDFLARE_ACCOUNT_ID;
const token=process.env.CLOUDFLARE_API_TOKEN;
const masterKey=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64');
if(!/^[0-9a-f]{32}$/i.test(account??'')||!token||masterKey.length!==32||
   process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')
  throw Error('CP88 approved R2 account or archive decryption unavailable');

const logBody=await readFile(logFile,'utf8');
const pattern=/OFFSITE BACKUP PASS (ozzyl-billing-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[a-f0-9]{8}\.pgc\.gcm) bytes \d+ R2 download checksum MATCH; (?:isolated )?PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+)/g;
const backups=[...logBody.matchAll(pattern)]
  .map(x=>({name:x[1],logObjects:Number(x[2]),
     logReferences:Number(x[3]),...archiveSnapshotInfo(x[1])}))
  .sort((a,b)=>b.archiveSnapshotUtc.localeCompare(a.archiveSnapshotUtc));
const backup=backups[0];
if(!backup||!backup.sourceBackupWithin48Hours||
   backup.logObjects<1||backup.logReferences<1)
  throw Error('CP88 no recent successful DB+media backup marker');
const dbAt=Date.parse(backup.archiveSnapshotUtc);
const day=backup.name.slice(14,24);
const mediaPrefix='media/'+day+'/';
const mediaPattern=/^media\/(\d{4}-\d{2}-\d{2})\/ozzyl-billing-media-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.mb1\.gcm$/;
const objects=[];
let cursor;
for(let page=0;page<10;page++){
  const url=new URL('https://api.cloudflare.com/client/v4/accounts/'+account+
    '/r2/buckets/'+bucket+'/objects');
  url.searchParams.set('prefix',mediaPrefix);
  url.searchParams.set('per_page','1000');
  if(cursor)url.searchParams.set('cursor',cursor);
  const response=await fetch(url,{
    method:'GET',headers:{Authorization:'Bearer '+token},
    signal:AbortSignal.timeout(12000)
  });
  const data=await response.json();
  if(!response.ok||data.success!==true||!Array.isArray(data.result))
    throw Error('CP88 R2 private archive list unavailable');
  objects.push(...data.result);
  if(objects.length>10000)
    throw Error('CP88 R2 media archive list exceeds safe bound');
  if(!data.result_info?.is_truncated){cursor=null;break;}
  cursor=data.result_info.cursor;
  if(!cursor||page===9)throw Error('CP88 incomplete paginated media archive list');
}
const candidates=objects.filter(x=>{
  const match=mediaPattern.exec(x.key??'');
  if(!match||match[1]!==day||!Number.isSafeInteger(Number(x.size))||
     x.size<64||x.size>128*1024*1024)return false;
  const timestamp=match[2].replace(/T(\d{2})-(\d{2})-(\d{2})\./,'T$1:$2:$3.');
  const at=Date.parse(timestamp);
  return Number.isFinite(at)&&at>=dbAt&&at-dbAt<=180000;
});
if(candidates.length!==1)
  throw Error('CP88 cannot uniquely pair media archive to DB backup timestamp');
const mediaKey=candidates[0].key;
const mediaTimestamp=mediaPattern.exec(mediaKey)[2].replace(
  /T(\d{2})-(\d{2})-(\d{2})\./,'T$1:$2:$3.');
let dir;
try{
  dir=await mkdtemp(join(tmpdir(),'ozzyl-cp88-join-'));
  const dbFile=join(dir,backup.name);
  const mediaFile=join(dir,'private-media.mb1.gcm');
  // No PUT/DELETE/list export; downloads restricted to canonical backup paths.
  run('wrangler',['r2','object','get',
    bucket+'/daily/'+day+'/'+backup.name,
    '--remote','--file',dbFile],{timeout:50000,label:'DB R2 GET'});
  run('wrangler',['r2','object','get',bucket+'/'+mediaKey,
    '--remote','--file',mediaFile],{timeout:50000,label:'media R2 GET'});
  const dbResult=run(process.execPath,[
    'scripts/verify-production-copy-preflight.mjs',dbFile
  ],{timeout:120000,label:'isolated PostgreSQL restore',env:{
    ...process.env,NODE_ENV:'test',BILLING_BACKUP_DIR:dir
  }});
  let db;
  try{db=JSON.parse(dbResult.split(/\r?\n/).filter(Boolean).at(-1));}
  catch{throw Error('CP88 database restore returned noncanonical evidence');}
  if(db.status!=='PASS'||db.productionDatabaseMutated!==false||
     db.mediaObjectBytesCertified!==false||
     db.archiveSnapshotUtc!==backup.archiveSnapshotUtc||
     db.verifiedMigrationLedgerEntries!==51||
     db.verifiedMigrationSha256Parity!==true||
     db.preUpgradeArchivePrefixSha256Parity!==true||
     db.preUpgradeCoupon065Verified!==true||
     db.sourceWasIndependentlyRestoredArchive!==true||
     !Number.isSafeInteger(db.preUpgradeArchiveLedgerEntries)||
     db.preUpgradeArchiveLedgerEntries<61||
     db.secondRunApplied!==0||db.secondRunSkipped!==51||
     !Number.isSafeInteger(db.productMediaReferenceCount)||
     db.productMediaReferenceCount!==backup.logReferences||
     db.productMediaReferenceParityAfterMigration!==true||
     db.cashRefundExecutorAclRestored!==true||
     db.financeIntegrity?.allZero!==true||
     db.twoTenantRlsProbe!==true)
    throw Error('CP88 restored database or source media metadata invalid');
  const cipher=await readFile(mediaFile);
  if(cipher.length>128*1024*1024+4*1024*1024)
    throw Error('CP88 encrypted media archive exceeds safe size');
  const media=await restoreMediaArchive({
    ciphertext:cipher,
    backupKey:masterKey,
    destination:join(dir,'verified-restored-media'),
    expectedCount:db.productMediaReferenceCount,
    expectedDigest:db.productMediaReferenceSha256
  });
  if(media.mediaObjectsRestored!==backup.logObjects)
    throw Error('CP88 media restore count conflicts with R2 backup log');
  console.log(JSON.stringify({
    status:'CP88_INDEPENDENT_DB_MEDIA_R2_RESTORE_PASS',
    verifiedCodeSha:expected,
    databaseArchiveUtc:backup.archiveSnapshotUtc,
    mediaArchiveUtc:new Date(Date.parse(mediaTimestamp)).toISOString(),
    archiveTimeGapSeconds:Math.round(
      (Date.parse(mediaTimestamp)-dbAt)/1000),
    productionR2ObjectsRead:2,
    migrationLedgerVerified:db.verifiedMigrationLedgerEntries,
    firstMigrationRunApplied:db.firstRunApplied,
    secondMigrationRunApplied:db.secondRunApplied,
    historicalMetricsUnchanged:db.retainedBaselineMetrics,
    forcedRlsTables:db.forcedRlsTables,
    restoredRefundExecutorAcl:true,
    mediaObjectsRestored:media.mediaObjectsRestored,
    actualWebpBytesRestored:media.mediaBytesRestored,
    productMediaDbReferenceSha256Matched:true,
    encryptedMediaArchiveSha256:media.archiveEncryptedSha256,
    independentMediaDiskByteSha256Pass:true,
    mediaObjectBytesCertified:true,
    bankPaymentProviderCertified:false,
    productionDatabaseMutated:false,
    productionMediaModified:false,
    liveConsentActivated:false,
    productionGO:false
  }));
}finally{
  masterKey.fill(0);
  if(dir)await rm(dir,{recursive:true,force:true});
}
