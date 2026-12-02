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
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,realpath,lstat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {archiveSnapshotInfo,expectedManifestFiles} from './cp87-backup-evidence.mjs';
import {assertJoinedRestoredDbReceipt} from './cp88-restored-receipt-policy.mjs';
import {restoreMediaArchive} from './cp88-media-restore-evidence.mjs';
import {selectCP88PairedR2Receipt} from './cp88-paired-archive-receipt.mjs';
import {cp88ReviewCount,loadCP88ReviewPlan} from './cp88-review232-plan.mjs';
import {assertDealerRecoveryLineage} from './cp88-candidate-recovery-lineage.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const logFile='/data/pos/ozzyl-billing-production/logs/offsite-backup.log';
const configFile='/data/pos/ozzyl-billing-production/.env.production';
const expected=process.env.CP88_EXPECTED_SHA??'';
const shaPattern=/^[0-9a-f]{40}$/;
if(process.env.CP88_R2_QA_READONLY!=='YES'||process.env.CI||
    process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS||process.env.NODE_ENV==='production'||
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
// The exact clean Git SHA is the source of expected migration names/counts.
// Never infer a post-upgrade ledger from the backup log's historic count.
const reviewCount=cp88ReviewCount();
const reviewMode=reviewCount!==0;
const candidateFiles=reviewMode?loadCP88ReviewPlan(reviewCount).files:expectedManifestFiles(
  await readFile(join(root,'src/migration-manifest.ts'),'utf8'));
// Fail before protected R2 access if the old 72-only recovery mode does not match.
assertDealerRecoveryLineage(reviewMode?candidateFiles.slice(0,72):candidateFiles);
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
const masterKey=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64');
if(masterKey.length!==32||process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')
  throw Error('CP88 authenticated archive decryption unavailable');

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
// The protected V2 paired receipt supplies both exact R2 object identities.
// Independent authenticated GET + ciphertext SHA-256 checks make an extra
// Cloudflare management API listing credential unnecessary.
const pair=selectCP88PairedR2Receipt(logBody,backup);
let dir;
const exerciseStarted=Date.now();
try{
  dir=await mkdtemp(join(tmpdir(),'ozzyl-cp88-join-'));
  const dbFile=join(dir,backup.name);
  const mediaFile=join(dir,'private-media.mb1.gcm');
  // No PUT/DELETE/list export; downloads restricted to canonical backup paths.
  run('wrangler',['r2','object','get',
    pair.dbObject,
    '--remote','--file',dbFile],{timeout:50000,label:'DB R2 GET'});
  run('wrangler',['r2','object','get',pair.mediaObject,
    '--remote','--file',mediaFile],{timeout:50000,label:'media R2 GET'});
  const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
  if(sha256(await readFile(dbFile))!==pair.dbCipherSha256||
     sha256(await readFile(mediaFile))!==pair.mediaCipherSha256)
    throw Error('CP88 paired R2 ciphertext digest mismatch');
  const dbResult=run(process.execPath,[
    'scripts/verify-production-copy-preflight.mjs',dbFile
  ],{timeout:reviewMode?1800000:120000,label:'isolated PostgreSQL restore',env:{
    ...process.env,NODE_ENV:'test',BILLING_BACKUP_DIR:dir,
    ...(reviewMode?{CP88_RESTORED_MEDIA_CIPHER:mediaFile}: {})
  }});
  let db;
  try{db=JSON.parse(dbResult.split(/\r?\n/).filter(Boolean).at(-1));}
  catch{throw Error('CP88 database restore returned noncanonical evidence');}
  // Independent receipt authority: actual restored archive's historical
  // checksum prefix + source-derived post-upgrade count and replay. Abort
  // before even reading/decrypting private media if this evidence is invalid.
  const dbReceipt=reviewMode?assertJoinedRestoredDbReceipt(db,backup,candidateFiles,{review232:reviewCount===232,review234:reviewCount===234}):
    assertJoinedRestoredDbReceipt(db,backup,candidateFiles);
  const cipher=await readFile(mediaFile);
  if(cipher.length>128*1024*1024+4*1024*1024)
    throw Error('CP88 encrypted media archive exceeds safe size');
  const media=reviewMode?db.restoredMedia:await restoreMediaArchive({
    ciphertext:cipher,
    backupKey:masterKey,
    destination:join(dir,'verified-restored-media'),
    expectedCount:db.productMediaReferenceCount,
    expectedDigest:db.productMediaReferenceSha256
  });
  if(media.mediaObjectsRestored!==backup.logObjects||
     media.productMediaReferenceSha256!==db.productMediaReferenceSha256||
     media.archiveEncryptedSha256!==pair.mediaCipherSha256||
     media.independentWebpDiskRestore!==true)
    throw Error('CP88 restored media evidence conflicts with paired archive and database');
  console.log(JSON.stringify({
    status:reviewMode?'CP88_REVIEW'+reviewCount+'_JOINED_RESTORE_EXERCISE_PASS':'CP88_INDEPENDENT_DB_MEDIA_R2_RESTORE_PASS',
    reviewOnly232:reviewCount===232,
    reviewOnly234:reviewCount===234,
    reviewMigrationCount:reviewCount||null,
    ...(reviewMode?{authenticatedRestoredFastify:db.authenticatedRestoredFastify,
      isolatedArchiveFailback:db.isolatedArchiveFailback,
      backupAgeAtExerciseStartSeconds:Math.max(0,Math.round((exerciseStarted-Date.parse(backup.archiveSnapshotUtc))/1000)),
      joinedExerciseElapsedSeconds:Math.round((Date.now()-exerciseStarted)/1000),
      candidateRecoverySeconds:db.candidateRecoverySeconds,
      isolatedFailbackSeconds:db.isolatedFailbackSeconds,
      productionFailbackCertified:false}:{}),
    verifiedCodeSha:expected,
    databaseArchiveUtc:backup.archiveSnapshotUtc,
    mediaArchiveUtc:pair.mediaArchiveUtc,
    archiveTimeGapSeconds:pair.archiveTimeGapSeconds,
    productionR2ObjectsRead:2,
    migrationLedgerVerified:dbReceipt.manifestEntriesVerified,
    archiveOriginalLedgerVerified:dbReceipt.archiveEntriesVerified,
    originalArchiveCoupon065Verified:true,
    restoredNoLoginGroupsVerified:dbReceipt.restrictedNoLoginGroupsVerified,
    firstMigrationRunApplied:dbReceipt.forwardMigrationsApplied,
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
