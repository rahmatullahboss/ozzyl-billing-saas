/**
 * G11 read-only R2 restore preflight for canonical 055 + security 056–058.
 *
 * Downloads only the newest already independently verified encrypted DB archive,
 * creates a randomly named temporary directory, then delegates to the existing
 * restored-production-copy 054/055 + 056/057/058 check. All SQL writes are only to the disposable
 * Docker PostgreSQL started by that checker. Never prints backup keys or record data.
 * No production PostgreSQL, R2 PUT/DELETE, Docker production restart or real media write.
 *
 * Run with:
 * OZZYL_G11_RESTORE_PREFLIGHT=1 node --import tsx --env-file=/data/pos/ozzyl-billing-production/.env.production \
 *   scripts/g11-main055-r2-restore-preflight.mjs
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

const PRODUCTION='/data/pos/ozzyl-billing-production';
const expectedCwd='/data/pos/ozzyl-auth063-integration-20261112';
const archiveRegex=/OFFSITE BACKUP PASS (ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm) bytes (\d+) R2 download checksum MATCH; (?:isolated )?PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+)/g;
const safeRun=(exe,args,options)=>{
  const r=spawnSync(exe,args,{encoding:'utf8',maxBuffer:2*1024*1024,...options});
  if(r.error||r.status!==0){
    // Never echo cloud CLI or pg_restore stderr; it might contain credentials/data.
    const safe=String(r.stderr??'').match(/G11_SERVICE_TEST_FAILURE:[a-z-]+:[A-Z0-9_]+/)?.[0];
    throw Error('G11_CHECK_COMMAND_FAILED:'+exe+':'+String(r.error?.code??r.status)+
      (safe?':'+safe:''));
  }
  return String(r.stdout??'').trim();
};
let temporary;
let completedReport=null;
try {
  assert.equal(process.env.OZZYL_G11_RESTORE_PREFLIGHT,'1','explicit dry-run mode only');
  assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
  assert.equal(process.cwd(),expectedCwd,'only the dedicated QA worktree');
  assert.equal(new Set(MIGRATION_FILES.map(name=>Number(name.slice(0,3)))).size,
    MIGRATION_FILES.length,'immutable migration numeric versions must be unique');
  assert.equal(MIGRATION_FILES.length,60,'expected canonical 055 + Dealer 056–058 + Consent 059/060');
  assert.deepEqual(MIGRATION_FILES.slice(-5),
    ['060_marketing_consent_generic_writer_lockdown.sql',
     '061_auth_session_writer_boundary.sql',
     '062_auth_identity_control_acl_lockdown.sql',
     '063_consent_authenticated_writer.sql',
     '064_membership_row_lock_anchor.sql']);
  assert.equal(Buffer.from(process.env.BILLING_BACKUP_KEY_B64??'','base64').length,32,
    'encrypted archive recovery key unavailable');
  const sourceSha=safeRun('git',['rev-parse','HEAD'],{cwd:process.cwd(),timeout:3000});
  const rawLog=await readFile(join(PRODUCTION,'logs/offsite-backup.log'),'utf8');
  const matches=[...rawLog.matchAll(archiveRegex)];
  assert.ok(matches.length,'no verified paired encrypted R2 DB + media restore marker');
  const latest=matches.at(-1);
  const archive=latest[1];
  const date=latest[2].slice(0,10);
  const timestamp=Date.parse(latest[2].replace(/T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.'));
  const age=Date.now()-timestamp;
  assert.ok(Number.isFinite(age)&&age>=0&&age<24*60*60*1000,'R2 restore marker older than 24 h or future');
  const bytes=Number(latest[3]);
  assert.ok(Number.isSafeInteger(bytes)&&bytes>200&&bytes<256*1024*1024,'archive length guard');
  temporary=await mkdtemp(join(tmpdir(),'ozzyl-g11-readonly-r2-'));
  const local=join(temporary,archive);
  const remote='ozzyl-billing-backups/daily/'+date+'/'+archive;
  safeRun('wrangler',['r2','object','get',remote,'--remote','--file',local],
    {cwd:PRODUCTION,timeout:95000,maxBuffer:1024*1024});
  const info=await stat(local);
  assert.ok(info.isFile()&&info.size===bytes,'R2 download byte count mismatch');
  const env={...process.env,BILLING_BACKUP_DIR:temporary,
    BILLING_COMPOSE_PROJECT:'ozzyl-billing',NODE_ENV:'test'};
  const result=safeRun(process.execPath,
    ['--import','tsx','scripts/verify-production-copy-auth064-preflight.mjs',local],
    {cwd:process.cwd(),env,timeout:180000,maxBuffer:2*1024*1024});
  const report=result.split(/\r?\n/).map(line=>{try{return JSON.parse(line);}catch{return null;}})
    .find(value=>value?.status==='PASS'&&['fresh encrypted production backup, restored copy only','local encrypted production backup, restored copy only'].includes(value.source));
  assert.ok(report,'restored-production-copy check did not report PASS');
  assert.equal(report.productionDatabaseMutated,false);
  assert.equal(report.migrationAttempts,2);
  assert.equal(report.addedConsentCogsForcedRls,4);
  assert.equal(report.appRoleLeastPrivilege,true);
  assert.equal(report.twoTenantRlsProbe,true);
  assert.equal(report.expenseBalanceIntegrity,true);
  assert.equal(report.dealerSecurity?.tables,30);
  assert.equal(report.dealerSecurity?.shopScopedForcedRls,13);
  assert.equal(report.dealerSecurity?.appRoleRawAccess,false);
  assert.equal(report.dealerSecurity?.noLoginPlatformGroup,true);
  assert.equal(report.dealerSecurity?.noPOSMoneyOrPasswordRead,true);
  assert.equal(report.dealerSecurity?.verifiedIdentityOnlyPlatform,true);
  assert.equal(report.consentWriterLocked,true);
  assert.equal(report.authSecurityRestored,true);
  completedReport={
    status:'AUTH064_PRODCOPY_R2_REHEARSAL_PASS',sourceSha,
    archiveDate:date,pairedMediaRestoreMarkerPresent:true,
    restoredCopyUpgradeAttempts:report.migrationAttempts,
    originalMetricFingerprintsRetained:report.retainedBaselineMetrics,
    originalInvoiceCount:report.originalInvoices,
    originalForcedRlsTables:report.forcedRlsTables,
    newConsentCogsForcedRlsTables:report.addedConsentCogsForcedRls,
    appRoleLeastPrivilege:report.appRoleLeastPrivilege,
    twoTenantProbe:report.twoTenantRlsProbe,
    dealerSecurity:report.dealerSecurity,
    consentWriterLocked:report.consentWriterLocked,
    financialIntegrity:report.financeIntegrity?.status??'checked',
    encryptedArchiveSha256:report.encryptedArchiveSha256,
    mediaObjectBytesRecheckedInThisRun:false,
    productionDatabaseMutated:false,
    temporaryArchiveDeleted:true
  };
}catch(error){
  console.error(JSON.stringify({status:'AUTH064_PRODCOPY_RESTORE_HOLD',
    reason:String(error?.message??error).slice(0,190),
    productionDatabaseMutated:false}));
  process.exitCode=1;
}finally {
  if(temporary){
    try{await rm(temporary,{recursive:true,force:true});}
    catch{completedReport=null;process.exitCode=1;console.error('G11_TASK_ARCHIVE_CLEANUP_HOLD');}
  }
}
if(completedReport)console.log(JSON.stringify(completedReport));
