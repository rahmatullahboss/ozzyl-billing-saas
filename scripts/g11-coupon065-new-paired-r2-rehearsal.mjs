/**
 * A00 explicit ONE-TIME disaster-recovery rehearsal, NOT a deployment.
 *
 * 1. Creates a fresh encrypted PostgreSQL backup + encrypted private media
 *    archive in the existing restricted R2 backup bucket (PUT only backup).
 * 2. Independently re-downloads both objects and restores on disposable
 *    PostgreSQL 18/temp media directory at this exact source SHA.
 * 3. Verifies restored production DB references against restored bytes.
 *
 * No live migration, coupon activation, payout, application deploy or media
 * directory write. A private R2 backup PUT is intentional and is NOT read-only.
 */
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';

const envFile='/data/pos/ozzyl-billing-production/.env.production';
function run(program,args,{env=process.env,timeout=120000}={}){
  const r=spawnSync(program,args,{cwd:process.cwd(),env,
    encoding:'utf8',timeout,maxBuffer:4*1024*1024});
  if(r.error||r.status!==0)
    throw Error('G11_PAIR_REHEARSAL_CHILD_FAILED:'+program+':'+
      String(r.error?.code??r.status));
  return String(r.stdout??'').trim();
}
function liveRead(kind){
  if(kind==='image')return run('docker',['inspect','--format','{{.Image}}',
    'ozzyl-billing-app-1'],{timeout:18000});
  if(kind==='health')return run('docker',['inspect','--format',
    '{{.State.Health.Status}}','ozzyl-billing-app-1'],{timeout:18000});
  return run('docker',['exec','ozzyl-billing-postgres-1','psql','-X','-A',
    '-t','-U','ozzyl_owner','-d','ozzyl_billing','-c',kind==='ledger'?
    'SELECT COUNT(*) FROM schema_migrations':
    "SELECT COUNT(*) FROM pg_class WHERE relkind='r' AND relname IN ('g11_coupon_offers','g11_coupon_redemptions','g11_coupon_reversals')"
  ],{timeout:18000});
}
let temp,report=null,stage='START';
try{
  assert.equal(process.env.G11_COUPON065_PAIRED_BACKUP_QA,'YES',
    'Requires exact opt-in to new encrypted backup PUT');
  assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
  assert.equal(resolve(process.cwd()).startsWith('/data/pos/ozzyl-billing-release-'),
    false,'Never run paired QA from live release');
  assert.equal(Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64').length,
    32,'Production backup recovery key unavailable');
  assert.ok(!!process.env.BILLING_MEDIA_HOST_DIR,
    'Private media path unavailable');
  const sha=run('git',['rev-parse','HEAD'],{timeout:15000});
  assert.equal(sha,process.env.G11_COUPON065_EXPECTED_SHA,
    'Exact-source SHA mismatch; no backup PUT attempted');
  assert.match(sha,/^[a-f0-9]{40}$/);
  const startingImage=liveRead('image');
  assert.equal(liveRead('health'),'healthy','Running Billing unhealthy');
  assert.equal(liveRead('ledger'),'60','Live migration lineage changed');
  assert.equal(liveRead('tables'),'0','Coupon migration already installed');
  temp=await mkdtemp(join(tmpdir(),'ozzyl-g11-065-pair-drill-'));
  stage='FRESH_ENCRYPTED_R2_DB_AND_MEDIA_BACKUP';
  const qaEnv={...process.env,
    NODE_ENV:'test',
    BILLING_BACKUP_DIR:join(temp,'db'),
    BILLING_ENV_FILE:envFile};
  // Existing verified backup scripts perform authenticated AES-GCM backup,
  // R2 PUT+GET and separate restore of both DB and private media.
  const output=run(process.execPath,['scripts/backup-offsite.mjs'],{
    env:qaEnv,timeout:180000
  });
  const lines=output.split(/\r?\n/).filter(Boolean);
  assert.equal(lines.filter(x=>x.startsWith('OFFSITE BACKUP PASS ')).length,1,
    'Offsite backup did not pass the canonical restore checker');
  const receipts=lines.filter(x=>x.startsWith('G11_PAIRED_R2_BACKUP_V2 '));
  assert.equal(receipts.length,1,'Fresh paired R2 receipt missing');
  const paired=JSON.parse(receipts[0].slice('G11_PAIRED_R2_BACKUP_V2 '.length));
  assert.equal(paired.independentDbAndMediaRestorePass,true);
  assert.ok(paired.mediaObjects>0&&
    paired.mediaObjects===paired.mediaMetadataReferences,
    'Cannot certify a zero-object or unpaired media snapshot');
  assert.equal(liveRead('image'),startingImage,
    'Concurrent live image change invalidates backup evidence');
  assert.equal(liveRead('ledger'),'60',
    'Concurrent live schema change invalidates backup evidence');
  stage='INDEPENDENT_EXACT_PAIR_PRODUCTION_COPY_RESTORES';
  const encoded=Buffer.from(JSON.stringify(paired),'utf8').toString('base64url');
  const qaRestore=run(process.execPath,[
    '--import','tsx','scripts/g11-coupon065-r2-prod-copy-preflight.mjs'
  ],{env:{...qaEnv,G11_COUPON065_PRODCOPY_QA:'YES',
    G11_COUPON065_EXPECTED_SHA:sha,
    G11_COUPON065_PAIRED_RECEIPT_B64:encoded
  },timeout:200000});
  const receipt=qaRestore.split(/\r?\n/).map(x=>{
    try{return JSON.parse(x);}catch{return null;}
  }).find(x=>x?.status==='G11_COUPON065_R2_RESTORED_PRODCOPY_PASS');
  assert.ok(receipt,'Restored DB+media production-copy receipt not PASS');
  assert.equal(receipt.independentlyRestoredMediaBytesInThisRun,true);
  assert.equal(receipt.pairedPrivateR2ArchivesBoundToRestoredDb,true);
  assert.equal(receipt.productionDatabaseMutated,false);
  assert.equal(liveRead('image'),startingImage);
  assert.equal(liveRead('ledger'),'60');
  assert.equal(liveRead('tables'),'0');
  assert.equal(liveRead('health'),'healthy');
  report={
    status:'G11_065_EXACT_R2_DB_AND_MEDIA_PAIRED_RECOVERY_PASS',
    exactSourceSha:sha,originalRunningImageUnaffected:true,
    dbEncryptedSha256:receipt.encryptedArchiveSha256,
    mediaEncryptedSha256:paired.mediaEncryptedSha256,
    mediaRestoredObjects:receipt.restoredMediaObjects,
    mediaRestoredBytes:receipt.restoredMediaBytes,
    restoredProductionFinancialFingerprintGroups:
      receipt.financialFingerprintGroupsPreserved,
    candidate065AppliedOnDisposableRestoredCopyOnly:true,
    noLiveMigration:true,noCouponPosting:true,
    productionDatabaseMutated:false,productionMediaChanged:false,
    signedReleaseWindowApproved:false,hardwareMerchantUatApproved:false,
    productionGo:false
  };
}catch(e){
  process.exitCode=1;
  report={status:'G11_065_EXACT_PAIRED_RECOVERY_HOLD',stage,
    reason:String(e?.message??e).slice(0,190),
    productionDatabaseMutated:false,productionGo:false};
}finally{
  if(temp)try{await rm(temp,{recursive:true,force:true});}
  catch{
    process.exitCode=1;
    report={status:'G11_065_RECOVERY_LOCAL_CLEANUP_HOLD',
      productionDatabaseMutated:false,productionGo:false};
  }
  console.log(JSON.stringify(report));
}
