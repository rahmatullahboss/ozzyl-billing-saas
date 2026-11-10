/**
 * A00 POS 039 read-only release readiness. NEVER changes a live DB, restarts
 * Docker, provisions secrets, takes payments or marks production GO.
 *
 * Physically witnessed UAT is reviewed by a person. A complete JSON contract
 * is only a paperwork completeness check, never proof of actual hardware.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {lstat,realpath,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {inspect039MerchantUat,PRODUCT_SOURCE_SHA}
 from './a00-039-uat-contract.mjs';

const root='/data/pos/ozzyl-billing-a00-039-integration-20261110';
assert.equal(process.cwd(),root,'run only in reviewed integration worktree');
assert.notEqual(process.env.NODE_ENV,'production');
function run(program,args){
 const r=spawnSync(program,args,{cwd:root,encoding:'utf8',timeout:30000,maxBuffer:512*1024});
 if(r.error||r.status!==0)throw Error('read-only check unavailable: '+program+' exit '+String(r.status));
 return r.stdout.trim();
}
const branch=run('git',['branch','--show-current']);
assert.equal(branch,'integration/pos-039-domain-parity-20261110');
const sha=run('git',['rev-parse','HEAD']);
const sourceAncestor=spawnSync('git',['merge-base','--is-ancestor',PRODUCT_SOURCE_SHA,sha],
 {cwd:root,encoding:'utf8',timeout:10000});
assert.equal(sourceAncestor.status,0,'reviewed product SHA not in current integration branch');
function check(script,{envFile=false}={}){
 const args=envFile?['--env-file=/data/pos/ozzyl-billing-production/.env.production',script,'--check']:
   script.endsWith('.mjs')&&script.includes('deployed-ledger')?['--import','tsx',script]:
   [script];
 const raw=run(process.execPath,args);
 try{return JSON.parse(raw.split(/\r?\n/).at(-1));}
 catch{throw Error('check output invalid: '+script);}
}
const ledger=check('scripts/a00-inspect-deployed-ledger-readonly.mjs');
const backup=check('scripts/a00-audit-backup-freshness-readonly.mjs');
const executor=check('scripts/provision-cash-refund-executor.mjs',{envFile:true});
const pending=['032_purchase_goods_receiving.sql','033_purchase_supplier_payables.sql',
 '034_walkin_full_paid_policy.sql','035_purchase_supplier_returns.sql',
 '036_cashier_drawer_shifts.sql','037_cash_drawer_source_guard.sql',
 '038_physical_cash_refund_evidence.sql','039_supplier_paid_return_receivables.sql'];
const checks={
 reviewedSource:true,
 runningProductionLedger:ledger.status==='READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS'&&
  ledger.recorded===27&&ledger.manifest===35&&
  ledger.pending.length===8&&ledger.pending.every((name,i)=>name===pending[i]),
 backupFresh:backup.status==='FRESH_DB_MEDIA_RESTORE_MARKER'&&
  backup.mediaObjects>=1&&backup.activeMetadataReferences>=1,
 executorStillNotProvisioned:executor.status==='HOLD_038_NOT_APPLIED'&&
  executor.changedDatabase===false
};
let hardware={status:'HOLD_MERCHANT_UAT_NOT_SUPPLIED',caseCount:0,failures:[]};
const evidenceRoot='/data/pos/ozzyl-billing-release-uat';
const evidenceFile=resolve(process.env.OZZYL_039_UAT_EVIDENCE_FILE??
  evidenceRoot+'/039-signed-uat.json');
if(evidenceFile.startsWith(evidenceRoot+'/')&&evidenceFile.endsWith('.json')){
 try{
  const info=await lstat(evidenceFile);
  if(!info.isFile()||info.isSymbolicLink()||await realpath(evidenceFile)!==evidenceFile||
    info.size>100*1024||(info.mode&0o077)!==0)
    throw Error('unsafe UAT evidence file metadata');
  const report=inspect039MerchantUat(JSON.parse(await readFile(evidenceFile,'utf8')));
  hardware={status:report.status,caseCount:report.count,failures:report.failures};
 }catch(e){
  if(e?.code!=='ENOENT')hardware={status:'HOLD_MERCHANT_UAT_EVIDENCE_UNSAFE',
    caseCount:0,failures:['MISSING_PRIVATE_PERMISSIONS_OR_INVALID_DOCUMENT']};
 }
}else{
 hardware={status:'HOLD_MERCHANT_UAT_EVIDENCE_PATH_UNSAFE',caseCount:0,failures:[]};
}
const safetyReady=Object.values(checks).every(Boolean);
const documented=hardware.status==='EVIDENCE_COMPLETE_PENDING_HUMAN_AUTHENTICITY_REVIEW';
console.log(JSON.stringify({
 status:!safetyReady?'HOLD_RELEASE_PREFLIGHT':documented?
  'HOLD_AWAITING_HUMAN_WITNESS_AND_COORDINATOR_GO':'HOLD_PHYSICAL_MERCHANT_UAT',
 currentIntegrationHead:sha,productSource:PRODUCT_SOURCE_SHA,
 checks,backupVerifiedUtc:backup.latestUtc??null,
 knownProductionLedgerCount:ledger.recorded,
 remainingNotAppliedMigrations:ledger.pending,
 executorStatus:executor.status,
 hardwareUat:hardware,
 distinctHumanReviewRequired:true,productionGo:false,
 productionDatabaseChanged:false,containerRestarted:false,roleProvisioned:false
}));
process.exitCode=2; // Fail closed even if all paperwork is present.
