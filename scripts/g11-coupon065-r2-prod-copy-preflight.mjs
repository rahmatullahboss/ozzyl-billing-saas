/**
 * G11-065 R2 candidate rehearsal on a true restored production DB copy.
 * READ-only cloud retrieval; all SQL migrations run ONLY in ephemeral PG18.
 * No production DB writes, R2 PUT/DELETE, Docker app restart, credential
 * provisioning, registered migration 065, or coupon activation.
 *
 * Run from an independent QA checkout:
 * G11_COUPON065_PRODCOPY_QA=YES G11_COUPON065_EXPECTED_SHA=<HEAD> \
 *   node --import tsx --env-file=/data/pos/ozzyl-billing-production/.env.production \
 *   scripts/g11-coupon065-r2-prod-copy-preflight.mjs
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const PRODUCTION='/data/pos/ozzyl-billing-production';
const archivePattern=/OFFSITE BACKUP PASS (ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm) bytes (\d+) R2 download checksum MATCH; (?:isolated )?PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+)/g;
function safeCommand(program,args,options={}){
  const r=spawnSync(program,args,{encoding:'utf8',timeout:110000,
    maxBuffer:3*1024*1024,...options});
  if(r.status!==0||r.error){
    // The child may print database/config details to stderr; NEVER pass them
    // through. Keep only allowlisted stage labels from child stdout.
    const phases=[...String(r.stdout??'').matchAll(/G11_065_STAGE:[A-Z_]+/g)]
      .map(x=>x[0]).slice(-1);
    throw Error('G11_065_PREFLIGHT_COMMAND_FAILED:'+program+':'+
      String(r.error?.code??r.status)+(phases.length?':'+phases[0]:''));
  }
  return r.stdout.trim();
}
let temporary=null,output=null;
try{
  assert.equal(process.env.G11_COUPON065_PRODCOPY_QA,'YES','explicit opt-in only');
  assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
  // The encrypted backup key is loaded from .env.production, which may
  // set NODE_ENV=production. The safety boundary is instead an isolated QA
  // *source checkout* plus exact SHA and a fresh disposable PG18 container.
  assert.notEqual(resolve(process.cwd()),PRODUCTION,
    'do not use production checkout as independent QA source');
  assert.ok(!resolve(process.cwd()).startsWith('/data/pos/ozzyl-billing-release-'),
    'do not run the rehearsal from any live application release checkout');
  assert.ok([60,61].includes(MIGRATION_FILES.length),'expected canonical 60 or reviewed 61');
  assert.equal(MIGRATION_FILES[59],'064_membership_row_lock_anchor.sql');
  if(MIGRATION_FILES.length===61)
    assert.equal(MIGRATION_FILES[60],'065_g11_coupon_financial_ledger.sql');
  assert.equal(new Set(MIGRATION_FILES.map(x=>Number(x.slice(0,3)))).size,MIGRATION_FILES.length);
  assert.equal(Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64').length,
    32,'required authenticated backup recovery key missing');
  const sha=safeCommand('git',['rev-parse','HEAD']);
  assert.match(sha,/^[a-f0-9]{40}$/);
  assert.equal(sha,process.env.G11_COUPON065_EXPECTED_SHA,
    'exact candidate source SHA must be fixed by caller');
  const log=await readFile(join(PRODUCTION,'logs/offsite-backup.log'),'utf8');
  const matches=[...log.matchAll(archivePattern)];
  assert.ok(matches.length,'no paired encrypted R2 DB + private-media backup marker');
  // Explicit V2 receipt is produced by an isolated, freshly verified
  // encrypted DB+media backup. With no receipt retain the previous DB-only
  // read-only rehearsal behavior, without falsely claiming media recovery.
  let pairedReceipt=null;
  if(process.env.G11_COUPON065_PAIRED_RECEIPT_B64){
    assert.ok(process.env.G11_COUPON065_PAIRED_RECEIPT_B64.length<8192);
    pairedReceipt=JSON.parse(
      Buffer.from(process.env.G11_COUPON065_PAIRED_RECEIPT_B64,'base64url')
        .toString('utf8'));
    assert.equal(pairedReceipt.independentDbAndMediaRestorePass,true);
    assert.ok(/^ozzyl-billing-backups\/daily\/\d{4}-\d{2}-\d{2}\/ozzyl-billing-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[a-f0-9]{8}\.pgc\.gcm$/.test(
      pairedReceipt.dbR2Object));
    assert.match(pairedReceipt.dbEncryptedSha256,/^[a-f0-9]{64}$/);
    assert.match(pairedReceipt.mediaEncryptedSha256,/^[a-f0-9]{64}$/);
    assert.equal(pairedReceipt.mediaObjects,pairedReceipt.mediaMetadataReferences,
      'Cannot certify unreferenced media objects without exact DB metadata proof');
  }
  const latest=matches.at(-1);
  const archive=pairedReceipt?
    pairedReceipt.dbR2Object.split('/').at(-1):latest[1];
  const date=pairedReceipt?
    pairedReceipt.dbR2Object.split('/')[2]:latest[2].slice(0,10);
  const dbTimestamp=archive.match(
    /^ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-/);
  assert.ok(dbTimestamp,'Missing exact DB backup timestamp');
  const timestamp=Date.parse(dbTimestamp[1].replace(
    /T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.'));
  const age=Date.now()-timestamp;
  assert.ok(Number.isFinite(age)&&age>=0&&age<86400000,
    'latest verified paired R2 DB+media marker is stale');
  const size=pairedReceipt?null:Number(latest[3]);
  if(!pairedReceipt)assert.ok(Number.isSafeInteger(size)&&size>200&&
    size<256*1024*1024,'unexpected encrypted backup size');
  temporary=await mkdtemp(join(tmpdir(),'ozzyl-g11-065-r2-review-'));
  const local=join(temporary,archive);
  const object='ozzyl-billing-backups/daily/'+date+'/'+archive;
  if(pairedReceipt)assert.equal(object,pairedReceipt.dbR2Object);
  safeCommand('wrangler',['r2','object','get',object,
    '--remote','--file',local],{cwd:PRODUCTION,timeout:110000});
  const downloaded=await stat(local);
  assert.ok(downloaded.isFile()&&downloaded.size>200&&
    downloaded.size<256*1024*1024&&
    (pairedReceipt||downloaded.size===size),
    'R2 download does not match independently recorded encrypted byte count');
  if(pairedReceipt)assert.equal(
    createHash('sha256').update(await readFile(local)).digest('hex'),
    pairedReceipt.dbEncryptedSha256,'Paired encrypted R2 DB SHA-256 mismatch');
  // A separate network-isolated restore validates the actual daily backup
  // restore checker, including the new 065 NOLOGIN placeholder role. This
  // consumes the same encrypted R2 archive, but never touches live SQL.
  const standaloneRestore=safeCommand(process.execPath,[
    'scripts/pilot-restore-check.mjs',local
  ],{cwd:process.cwd(),env:{...process.env,NODE_ENV:'test'},
     timeout:120000,maxBuffer:1024*1024});
  assert.ok(standaloneRestore.includes('RESTORE PASS'),
    'independent daily backup checker failed on production archive');
  const env={...process.env,NODE_ENV:'test',
    BILLING_BACKUP_DIR:temporary,
    G11_COUPON065_PRODCOPY_QA:'YES',
    G11_COUPON065_EXPECTED_SHA:sha};
  const raw=safeCommand(process.execPath,['--import','tsx',
    'scripts/verify-production-copy-auth064-preflight.mjs',local],{
    cwd:process.cwd(),env,timeout:200000,maxBuffer:3*1024*1024
  });
  const records=raw.split(/\r?\n/).map(x=>{
    try{return JSON.parse(x);}catch{return null;}
  });
  const result=records.find(x=>x?.status==='PASS'&&
    x?.coupon065RestoredCopy?.appliedOnlyInDisposableRestore===true);
  assert.ok(result,'restored production copy did not certify 065');
  const coupon=result.coupon065RestoredCopy;
  assert.equal(coupon.sourceSha,sha);
  assert.equal(coupon.originalFinancialFingerprintsPreserved,true);
  assert.equal(coupon.privateMediaReferenceDigestPreserved,true);
  assert.equal(coupon.forceRlsTables,3);
  assert.equal(coupon.genericPosCouponForgeryDenied,true);
  assert.equal(coupon.noLoginCouponWriter,true);
  assert.equal(coupon.deferredFinancialTriggers,2);
  assert.equal(coupon.canonicalMigrationLedgerUnchanged,MIGRATION_FILES.length);
  if(MIGRATION_FILES.length===61)
    assert.equal(coupon.registered065MigratedUsingCanonicalRunner,true);
  assert.equal(result.productionDatabaseMutated,false);
  assert.equal(result.migrationAttempts,2);
  assert.equal(result.appRoleLeastPrivilege,true);
  assert.equal(result.twoTenantRlsProbe,true);
  assert.equal(result.authSecurityRestored,true);
  let mediaRecovery=null;
  if(pairedReceipt){
    const rawMedia=safeCommand(process.execPath,[
      'scripts/g11-coupon065-media-r2-restore-readonly.mjs',
      pairedReceipt.mediaR2Object,
      pairedReceipt.mediaEncryptedSha256,
      result.productMediaReferenceSha256,
      String(result.productMediaReferenceCount),
      dbTimestamp[1].replace(/T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.')
    ],{cwd:process.cwd(),env:{...process.env,
      G11_COUPON065_MEDIA_R2_QA:'YES'},
      timeout:110000,maxBuffer:1024*1024});
    const mediaOutput=rawMedia.split(/\r?\n/).filter(Boolean).at(-1);
    mediaRecovery=JSON.parse(mediaOutput);
    assert.equal(mediaRecovery.status,
      'MEDIA_BYTES_RESTORED_AND_DB_REFERENCES_MATCH');
    assert.equal(mediaRecovery.verifiedObjects,
      result.productMediaReferenceCount);
    assert.equal(mediaRecovery.productionDatabaseMutated,false);
  }
  output={
    status:'G11_COUPON065_R2_RESTORED_PRODCOPY_PASS',
    sourceSha:sha,archiveDate:date,
    encryptedArchiveSha256:result.encryptedArchiveSha256,
    canonicalMigrationCount:MIGRATION_FILES.length,
    financialFingerprintGroupsPreserved:result.retainedBaselineMetrics,
    originalInvoiceCount:result.originalInvoices,
    candidateMigrationAppliedOnlyToDisposableRestore:true,
    candidateSha256:coupon.candidateSha256,
    couponTablesForceRls:3,couponWriterNoLogin:true,
    genericAppCannotForgeCoupon:true,
    deferredFinancialGuards:2,
    authConsentDealerPrivilegesRetained:true,
    pairedEncryptedMediaBackupMarkerPresent:true,
    independentlyRestoredDBCopy:true,
    independentDailyBackupRestoreWith065RolePlaceholderPass:true,
    independentlyRestoredMediaBytesInThisRun:!!mediaRecovery,
    restoredMediaObjects:mediaRecovery?.verifiedObjects??null,
    restoredMediaBytes:mediaRecovery?.verifiedBytes??null,
    pairedPrivateR2ArchivesBoundToRestoredDb:!!mediaRecovery,
    historicalCouponUsageUat:false,
    signedReleaseWindowApproved:false,
    productionDatabaseMutated:false,productionGo:false
  };
}catch(error){
  process.exitCode=1;
  output={
    status:'G11_COUPON065_R2_RESTORED_PRODCOPY_HOLD',
    reason:String(error?.message??error).slice(0,210),
    productionDatabaseMutated:false,productionGo:false
  };
}finally{
  if(temporary){
    try{await rm(temporary,{recursive:true,force:true});}
    catch{
      output={status:'G11_COUPON065_TEMP_ARCHIVE_CLEANUP_HOLD',
        productionDatabaseMutated:false,productionGo:false};
      process.exitCode=1;
    }
  }
  console.log(JSON.stringify(output));
}
