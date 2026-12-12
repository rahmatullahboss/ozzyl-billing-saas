/**
 * GL05CE — supplier AP test-only isolated PG18 acceptance suite and a separate
 * Production READ-ONLY NO-GO observation. NEVER grants financial admission.
 */
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {hostname} from 'node:os';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {AP_SOURCE_READONLY_MIGRATION,canonicalMigrationFiles}
 from './gl05bs-canonical-migration-proof.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const migrationFiles=canonicalMigrationFiles(
 readFileSync(resolve(root,'src/migration-manifest.ts'),'utf8'));
export const expectedCanonicalMigrationCount=migrationFiles.length;
const minimumApMigrationCount=migrationFiles.indexOf(AP_SOURCE_READONLY_MIGRATION)+1;
const migrationProof='GL05BE_CANONICAL_MIGRATE_REPLAY_PASS '+expectedCanonicalMigrationCount;
const stages=[
 {id:'CASH_POSTING_ISOLATED',
  filename:'gl05bf-supplier-cash-journal-pg18-qa.mjs',gain:null,
  required:[migrationProof,
   'GL05BF_ORIGINAL_GRN_JOURNAL_POSTED_ISOLATED_PASS',
   'GL05BF_CASH_PAYMENT_JOURNAL_CONCURRENT_REPLAY_BANK_DENIED_PRIVATE_GRANTS_PASS',
   'GL05BF_CANDIDATE_ONLY_RETURN_REFUND_GL_AND_BANK_NOT_CERTIFIED']},
 {id:'SUPPLIER_RETURN_ISOLATED',
  filename:'gl05bg-supplier-return-journal-pg18-qa.mjs',gain:null,
  required:[migrationProof,
   'GL05BG_RETURN_AP_OFFSET_CLAIM_WAC_VARIANCE_CONCURRENT_REPLAY_PASS',
   'GL05BG_CANDIDATE_ONLY_REFUND_CASH_JOURNAL_AND_BANK_NOT_CERTIFIED']},
 {id:'REFUND_LOSS_ISOLATED',
  filename:'gl05bh-supplier-refund-reconciliation-pg18-qa.mjs',gain:'0',
  required:[migrationProof,
   'GL05BH_VARIANCE_LOSS_POSITIVE_PASS',
   'GL05BH_AP_GL_RECONCILIATION_BANK_RECORDED_ONLY_GAP_100_REFUND_CLAIM_40_PASS',
   'GL05BM_ISOLATED_RECEIPT_AND_AUDIT_TAMPER_5_NEGATIVE_CASES_PASS',
   'GL05BH_CANDIDATE_ONLY_BANK_UNVERIFIED_POSTING_NOT_LIVE']},
 {id:'REFUND_GAIN_ISOLATED',
  filename:'gl05bh-supplier-refund-reconciliation-pg18-qa.mjs',gain:'1',
  required:[migrationProof,
   'GL05BH_VARIANCE_GAIN_POSITIVE_PASS',
   'GL05BH_AP_GL_RECONCILIATION_BANK_RECORDED_ONLY_GAP_100_REFUND_CLAIM_40_PASS',
   'GL05BM_ISOLATED_RECEIPT_AND_AUDIT_TAMPER_5_NEGATIVE_CASES_PASS',
   'GL05BH_CANDIDATE_ONLY_BANK_UNVERIFIED_POSTING_NOT_LIVE']}
];
const blockedEnv=[
 'DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT',
 'PGDATABASE','DEALER_DATABASE_URL','DEALER_PUBLIC_INTAKE_DATABASE_URL'
];
function ensureHost(env=process.env){
 assert.equal(env.NODE_ENV,'test','GL05CE_TEST_ENV_REQUIRED');
 assert.equal(env.OZZYL_LOCAL_CI,'1','GL05CE_LOCAL_CI_REQUIRED');
 assert.equal(env.OZZYL_LOCAL_CI_HOST,'pcare','GL05CE_LOCAL_HOST_REQUIRED');
 assert.equal(process.platform,'linux','GL05CE_WRONG_PLATFORM');
 assert.equal(hostname(),'pcare','GL05CE_WRONG_HOST');
 for(const k of blockedEnv)assert.ok(!env[k],'GL05CE_EXTERNAL_DB_TARGET_FORBIDDEN_'+k);
}
export function isolatedStageConfig(id){
 const s=stages.find(x=>x.id===id);
 if(!s)throw Error('GL05CE_UNKNOWN_STAGE');
 return {...s,required:[...s.required]};
}
export function validateIsolatedStageOutput(stage,exitCode,stdout){
 const original=stages.find(x=>x.id===stage?.id);
 assert.ok(original,'GL05CE_UNKNOWN_STAGE');
 assert.deepEqual(stage,original,'GL05CE_STAGE_DEFINITION_MISMATCH');
 assert.equal(exitCode,0,'GL05CE_ISOLATED_STAGE_FAILED_'+stage.id);
 assert.equal(typeof stdout,'string');
 for(const proof of stage.required)
  assert.ok(stdout.split(/\r?\n/).includes(proof),
   'GL05CE_MISSING_TEST_PROOF_'+stage.id+'_'+proof);
 return {id:stage.id,status:'ISOLATED_PG18_PASS',
  canonicalMigrations:String(expectedCanonicalMigrationCount),sourceProof:stage.required.map(x=>x)};
}
export function validateLiveHandoff(h){
 assert.ok(h&&typeof h==='object','GL05CE_MISSING_LIVE_HANDOFF');
 assert.equal(h.mode,'SUPPLIER_AP_INDEPENDENT_HANDOFF_NON_APPROVAL');
 assert.equal(h.status,'BLOCKED_EXTERNAL_FINANCIAL_EVIDENCE');
 assert.equal(h.readOnly,true);
 assert.equal(h.productionWrites,0);
 assert.equal(h.canPostJournal,false);
 assert.equal(h.allApprovalsCollected,false);
 assert.equal(h.independentBankSettlementVerified,false);
 assert.ok(h.evidenceBasis&&h.evidenceBasis.checksumVerified===true,
  'GL05CE_CANONICAL_CHECKSUM_PROOF_REQUIRED');
 assert.match(h.evidenceBasis.schemaMigrations,/^[1-9][0-9]*$/,
  'GL05CE_BAD_SCHEMA_COUNT');
 assert.ok(Number(h.evidenceBasis.schemaMigrations)>=minimumApMigrationCount&&
  Number(h.evidenceBasis.schemaMigrations)<=expectedCanonicalMigrationCount,
  'GL05CE_INSTALLED_SCHEMA_OUT_OF_SOURCE_RANGE');
 assert.ok(Array.isArray(h.requiredEvidence)&&h.requiredEvidence.length===6,
  'GL05CE_INCOMPLETE_HANDOFF');
 assert.ok(h.requiredEvidence.every(x=>x.alreadyApproved===false),
  'GL05CE_UNAUTHORIZED_APPROVAL');
 return {status:h.status,canonicalMigrations:h.evidenceBasis.schemaMigrations,
  checksumVerified:true,canPostJournal:false,readOnly:true,productionWrites:0,
  recordedReceipts:h.evidenceBasis.receipts,
  recordedPayables:h.evidenceBasis.payables,
  recordedPayments:h.evidenceBasis.recordedPayments,
  currentValidApMappingShops:h.evidenceBasis.currentValidApMappingShops,
  evidenceCategories:h.requiredEvidence.map(x=>({id:x.id,status:x.status}))};
}
const cmd=(name,args,options={})=>{
 const r=spawnSync(name,args,{
  cwd:root,encoding:'utf8',maxBuffer:5e6,timeout:120000,
  stdio:['ignore','pipe','pipe'],...options});
 if(r.error)throw r.error;
 return r;
};
const snapshot=()=>{
 const app=JSON.parse(execFileSync('docker',['inspect','ozzyl-billing-app-1'],{
  cwd:root,timeout:12000,encoding:'utf8'}))[0];
 const db=JSON.parse(execFileSync('docker',['inspect','ozzyl-billing-postgres-1'],{
  cwd:root,timeout:12000,encoding:'utf8'}))[0];
 assert.equal(app.State?.Health?.Status,'healthy','GL05CE_UNHEALTHY_PRODUCTION_APP');
 assert.equal(db.State?.Health?.Status,'healthy','GL05CE_UNHEALTHY_PRODUCTION_PG');
 return {appId:app.Id,appImage:app.Config.Image,
  appSource:app.Config.Labels?.['org.opencontainers.image.revision']??null,
  dbId:db.Id,dbImage:db.Config.Image};
};
export function checkSnapshotUnchanged(before,after){
 assert.deepEqual(after,before,'GL05CE_PRODUCTION_RUNTIME_DRIFT');
 return true;
}
if(process.argv.includes('--isolated-plus-live-readonly')){
 assert.deepEqual(process.argv.slice(2),['--isolated-plus-live-readonly'],
  'GL05CE_UNSUPPORTED_ARG');
 ensureHost();
 const before=snapshot(),passed=[];
 for(const stage of stages){
  const env={...process.env};
  if(stage.gain!==null)env.GL05BH_QA_GAIN=stage.gain;
  else delete env.GL05BH_QA_GAIN;
  const test=cmd(process.execPath,['--import','tsx',
   resolve(root,'scripts',stage.filename)],{env});
  passed.push(validateIsolatedStageOutput(stage,test.status,test.stdout));
  if(test.stderr?.trim())throw Error('GL05CE_ISOLATED_STAGE_STDERR_'+stage.id);
 }
 const audit=cmd(process.execPath,[
  resolve(root,'scripts/gl05cd-supplier-ap-acceptance-handoff.mjs'),
  '--live-readonly'],{timeout:45000});
 assert.equal(audit.status,2,'GL05CE_LIVE_NO_GO_EXIT_REQUIRED');
 assert.equal(audit.stderr?.trim(),'','GL05CE_LIVE_AUDIT_STDERR');
 const live=validateLiveHandoff(JSON.parse(audit.stdout.trim()));
 checkSnapshotUnchanged(before,snapshot());
 process.stdout.write(JSON.stringify({
  mode:'SUPPLIER_AP_ISOLATED_FINANCE_QA_AND_LIVE_READONLY_ADMISSION',
  technicalQaStatus:'ISOLATED_FINANCE_ACCEPTANCE_PASS',
  financeGoLiveStatus:'NO_GO_EXTERNAL_EVIDENCE',
  canPostJournal:false,productionWrites:0,productionRuntimeUnchanged:true,
  sourceLiveImage:before.appImage,sourceLiveSha:before.appSource,
  isolatedQaStages:passed,liveReadOnlyHandoff:live
 })+'\n');
 process.exitCode=2; // technical QA successful; finance admission deliberately NO_GO.
}
