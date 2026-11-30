/**
 * A00 reproducible *technical* V1 231 acceptance on one exact clean SHA.
 * Real source-owned disposable PG18/browser/auth tests. NO production SQL.
 * Not the independent Agent5 final certification or owner installation assent.
 *
 * A00_FROZEN_231_QA=YES NODE_ENV=test node scripts/a00-v1-231-frozen-source-acceptance.mjs --sha=<full SHA> --phase=core|security|independent [--case=EXACT_CASE_ID]
 */
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

assert.equal(process.env.A00_FROZEN_231_QA,'YES','Explicit disposable-QA opt-in required');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'No hosted runner accepted');
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[name],'Existing SQL target prohibited: '+name);
const root=resolve(new URL('..',import.meta.url).pathname);
const args=process.argv.slice(2);
const shaArg=args.find(x=>/^--sha=[0-9a-f]{40}$/.test(x));
const phaseArg=args.find(x=>/^--phase=(core|security|independent)$/.test(x));
const caseArg=args.find(x=>/^--case=[A-Z0-9_]+$/.test(x));
assert.equal(args.length,caseArg?3:2,
 'Usage: --sha=<40 hex> --phase=core|security|independent [--case=EXACT_CASE_ID]');
assert.ok(shaArg&&phaseArg,'Explicit exact SHA and phase required');
const sha=shaArg.slice(6),phase=phaseArg.slice(8);
function git(args){
 const r=spawnSync('git',args,{cwd:root,encoding:'utf8',timeout:15000});
 assert.equal(r.status,0,String(r.stderr).slice(-500));
 return String(r.stdout).trim();
}
assert.equal(git(['rev-parse','HEAD']),sha,'Source SHA changed since release test was requested');
assert.equal(git(['status','--porcelain','--untracked-files=normal']),'','Working tree must be clean');
const manifest=JSON.parse(readFileSync(root+'/docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json','utf8'));
assert.equal(manifest.registered.length,87);
assert.equal(manifest.forward.length,144);
assert.equal(manifest.decision,'ADMISSION_HOLD');
assert.equal(manifest.productionSqlAuthorized,false);
const suites={
 core:[
  {id:'G11_AUTH_27',command:'scripts/a00-v1-231-g11-auth-qa.mjs',flag:'A00_G11_AUTH_231_QA',
   markers:['A00_G11_231_MAILPIT_SMTP_HTTP_READY_PASS','A00_231_G11_FINANCE_COMPAT_AUTHENTICATED_27_PASS']},
  {id:'G12_SESSION_18',command:'scripts/a00-v1-231-g12-acceptance.mjs',flag:'A00_G12_231_QA',
   markers:['A00_V1_231_G12_ALL_ORIGINAL_18_ACCEPTANCE_PASS']},
  {id:'G13_ORIGINAL_RECONCILIATION',command:'scripts/a00-v1-231-g13-auth-qa.mjs',flag:'A00_G13_FULL_231_QA',
   markers:['A00_V1_231_G13_FULL_ORIGINAL_RECONCILIATION_PASS']},
  {id:'G16_ORIGINAL_FULL_11',command:'scripts/a00-v1-231-g16-full-returns-qa.mjs',flag:'A00_G16_231_FULL_RETURN_QA',
   markers:['"originalAuthenticatedCases":11','A00_G16_FULL_231_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS']},
  {id:'G16_ORIGINAL_PAID_PARTIAL_3',command:'scripts/a00-v1-231-g16-partial-returns-qa.mjs',flag:'A00_G16_231_PAID_MIXED_PARTIAL_QA',
   flags:['A00_G16_231_LEGACY_STOCK_GUARD_QA'],
   markers:['"actualG16Cases":3','A00_G16_231_ORIGINAL_TRACKED_PAID_PARTIAL_PHYSICAL_COGS_PASS',
    'A00_G16_231_LEGACY_SERIAL_STOCK_ADJUST_DENIED_NO_EFFECT_PASS']},
  {id:'G16_HISTORICAL_UNKNOWN_COST',command:'scripts/a00-v1-231-g16-partial-returns-qa.mjs',flag:'A00_G16_231_PAID_MIXED_PARTIAL_QA',
   flags:['A00_G16_231_UNKNOWN_HISTORICAL_COST_QA'],
   markers:['A00_G16_231_HISTORICAL_UNKNOWN_COST_NO_FABRICATION_PASS',
    '"actualG16Cases":3','A00_G16_231_ORIGINAL_TRACKED_PAID_PARTIAL_PHYSICAL_COGS_PASS']},
  {id:'G16_SEALED_CARTON_TRANSFER',command:'scripts/a00-v1-231-g16-sealed-transfer-qa.mjs',
   flag:'A00_G16_231_SEALED_TRANSFER_QA',
   markers:['A00_G16_231_ORIGINAL_SEALED_CARTON_TRANSFER_AND_RETURN_PASS',
    '"originalAuthenticatedCases":3','AGENT6_G16_230_DISPOSABLE_CLEANUP PASS']},
  {id:'G16_IMMEDIATE_MIXED_SALVAGE',command:'scripts/a00-v1-231-g16-immediate-mixed-salvage-qa.mjs',
   flag:'A00_G16_231_IMMEDIATE_MIXED_SALVAGE_QA',
   markers:['A00_G16_231_IMMEDIATE_SALVAGE_SOURCE_RECEIPT_PASS',
    'A00_G16_231_ORIGINAL_IMMEDIATE_MIXED_NONSTOCK_SALVAGE_PASS',
    '"originalAuthenticatedCases":3','AGENT6_G16_230_DISPOSABLE_CLEANUP PASS']},
  {id:'G16_EXACT_SERIAL_REPEATED_PARTIAL',command:'scripts/a00-v1-231-g16-exact-serial-partial-qa.mjs',
   flag:'A00_G16_231_EXACT_SERIAL_PARTIAL_QA',
   markers:['A00_G16_231_ORIGINAL_EXACT_SERIAL_PARTIAL_REPEATED_REFUND_PASS',
    '"originalAuthenticatedCases":14','"scopedOriginalAdditionalCases":3',
    'AGENT6_G16_230_DISPOSABLE_CLEANUP PASS']},
  {id:'G16_TRACKED_NONSTOCK_DISPOSAL',command:'scripts/a00-v1-231-g16-nonstock-disposal-qa.mjs',
   flag:'A00_G16_231_NONSTOCK_DISPOSAL_QA',
   markers:['A00_G16_231_ORIGINAL_NONSTOCK_DISPOSAL_PASS',
    '"originalAuthenticatedCases":14','"scopedOriginalAdditionalCases":3',
    'AGENT6_G16_230_DISPOSABLE_CLEANUP PASS']},
  {id:'G16_IMMEDIATE_NONSTOCK_DISPOSAL',command:'scripts/a00-v1-231-g16-immediate-nonstock-disposal-qa.mjs',
   flag:'A00_G16_231_IMMEDIATE_NONSTOCK_DISPOSAL_QA',
   markers:['A00_G16_231_ORIGINAL_IMMEDIATE_NONSTOCK_DISPOSAL_PASS',
    '"originalAuthenticatedCases":3','"scopedOriginalAdditionalCases":1',
    'AGENT6_G16_230_DISPOSABLE_CLEANUP PASS']},
  {id:'G16_PHARMACY_ORIGINAL_COST_FEFO',command:'scripts/a00-v1-231-pharmacy-original-cost-qa.mjs',
   flag:'A00_G16_231_PHARMACY_ORIGINAL_COST_QA',
   markers:['A00_G16_231_PHARMACY_ORIGINAL_GRN_VS_WAC_PASS',
    'A00_G16_231_PHARMACY_COGS_ORIGINAL_SOURCE_COMPLETE_PASS',
    '"originalAuthenticatedCases":8','"sourceOwnedOriginalLotCostMinor":500',
    '"postedWacMinor":543','AGENT6_G16_230_DISPOSABLE_CLEANUP PASS']},
  {id:'G16_TRACKED_PAID_MIXED_NONSTOCK_OPEN_RESTORE',command:'scripts/a00-v1-231-g16-tracked-mixed-nonstock-qa.mjs',
   flag:'A00_G16_231_TRACKED_MIXED_NONSTOCK_QA',
   markers:['A00_G16_231_TRACKED_MIXED_NONSTOCK_SOURCE_RECEIPT_PASS',
    'A00_G16_231_ORIGINAL_TRACKED_MIXED_NONSTOCK_PASS',
    '"originalAuthenticatedCases":3','"genuineTrackedPackOpenIdempotency":true',
    'AGENT6_G16_230_DISPOSABLE_CLEANUP PASS']},
   {id:'G16_IMMEDIATE_REFUND_COST_SUCCESSOR',command:'scripts/a00-v1-231-g16-tracked-mixed-nonstock-qa.mjs',
    flag:'A00_G16_231_TRACKED_MIXED_NONSTOCK_QA',flags:['A00_G16_231_IMMEDIATE_REFUND_COST_SUCCESSOR_QA'],
    markers:['A00_G16_231_IMMEDIATE_REFUND_COST_SUCCESSOR_RETAINS_PROVENANCE_PASS',
     'A00_G16_231_ORIGINAL_TRACKED_MIXED_NONSTOCK_PASS','AGENT6_G16_230_DISPOSABLE_CLEANUP PASS']},
   {id:'G16_HISTORICAL_SALVAGE_COST_TRANSITION',command:'scripts/a00-v1-231-g16-tracked-mixed-nonstock-qa.mjs',
    flag:'A00_G16_231_TRACKED_MIXED_NONSTOCK_QA',flags:['A00_G16_231_HISTORICAL_COST_TRANSITION_QA'],
    markers:['A00_G16_231_HISTORICAL_TRANSITION_ROLLBACK_PASS','A00_G16_231_TRACKED_NONSTOCK_HISTORICAL_TRANSITION_PASS',
     '"originalUnknownCostSalvageRollback":true','AGENT6_G16_230_DISPOSABLE_CLEANUP PASS']}
 ],
 security:[
  {id:'G16_WARRANTY_SESSION_EPOCH_SHIFT',command:'scripts/a00-v1-231-warranty-cash-role-tenant-qa.mjs',
   flag:'A00_G16_231_CASH_ROLE_TENANT_QA',
   markers:['A00_231_FUNDED_WARRANTY_CASH_ROLE_TENANT_BOUNDARY_PASS',
    'A00_V1_231_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS','AGENT6_CANONICAL_DISPOSABLE_DESTROYED']},
  {id:'G16_ORIGINAL_DEFERRED_REFUND',command:'scripts/a00-v1-231-warranty-deferred-adversarial-qa.mjs',
   flag:'A00_G16_DEFERRED_ORIGINAL_231_QA',
   markers:['A00_231_G16_PROTECTED_REFUND_COMMIT_FENCE_ACTUAL_PASS']},
  {id:'G16_CASH_ONLY_PRIVILEGED_TAMPER',command:'scripts/a00-v1-231-cash-only-privileged-tamper-qa.mjs',
   flag:'A00_G16_231_CASH_ONLY_TAMPER_QA',
   markers:['A00_231_CLAIM_BOUND_CASH_ONLY_PRIVILEGED_TAMPER_FENCE_PASS']},
  {id:'MIGRATION_231_NATIVE_ACL',command:'scripts/a00-v1-231-migration-security-qa.mjs',
   flag:'A00_G11_G16_231_SCHEMA_QA',flags:['A00_FINANCE_236_SOURCE_CHAIN_QA'],
   markers:['A00_231_G11_G16_MIGRATION_SECURITY_QA_PASS',
    'A00_231_G16_GENERIC_APP_CANNOT_DISABLE_SERIAL_GUARDS_PASS']}
 ]
};
suites.independent=[
 {id:'G11_AGENT5_ORIGINAL_32_FULL_231',
  command:'scripts/a00-g11-independent-231-four-original.mjs',
  flag:'A00_G11_INDEPENDENT_231_FOUR',sourceShaArg:true,
  markers:['A00_G11_FROZEN_231_ALL_FOUR_ORIGINAL_SKIPS_PASS',
   'A00_G11_ORIGINAL_231_DISPOSABLE_CLEANUP_PASS']}
];
assert.deepEqual(Object.keys(suites),['core','security','independent']);
const selected=caseArg?
 suites[phase].filter(s=>s.id===caseArg.slice(7)):suites[phase];
assert.ok(selected.length>0&&(!caseArg||selected.length===1),
 'Unknown suite case for exact phase');
const concurrency=phase==='security'?1:2; // Original browser uses fixed 5175; never overlap those runners.
const receipts=[];
function execute(item){
 return new Promise((res,rej)=>{
  const started=Date.now();
  const env={...process.env,NODE_ENV:'test',[item.flag]:'YES'};
  for(const f of item.flags??[])env[f]='YES';
  const child=spawn(process.execPath,[item.command,...(item.sourceShaArg?[sha]:[])],{cwd:root,env,stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='',limitExceeded=false,settled=false;
  const cap=4*1024*1024;
  const append=(key,buf)=>{
   const s=buf.toString('utf8');
   if(key==='stdout')stdout+=s;else stderr+=s;
   if(stdout.length+stderr.length>cap){limitExceeded=true;child.kill('SIGTERM')}
  };
  child.stdout.on('data',buf=>append('stdout',buf));
  child.stderr.on('data',buf=>append('stderr',buf));
  const timer=setTimeout(()=>child.kill('SIGTERM'),115000);
  child.on('error',e=>{
   if(settled)return;
   settled=true;clearTimeout(timer);rej(Error(item.id+' spawn failed: '+String(e)));
  });
  child.on('close',code=>{
   if(settled)return;
   settled=true;clearTimeout(timer);
   const missing=item.markers.filter(m=>!stdout.includes(m));
   if(code!==0||limitExceeded||missing.length){
    rej(Error(item.id+' FAIL: code='+code+', missing='+missing.join(',')+
     ', truncated='+limitExceeded+', stderr='+stderr.slice(-5000)+', stdout='+stdout.slice(-5000)));
    return;
   }
   res({id:item.id,passed:true,sourceSha:sha,originalReceipts:item.markers,
    milliseconds:Date.now()-started,disposablePg18:true,customerDatabaseTouched:false});
  });
 });
}
async function run(){
 let next=0;
 async function worker(){
  while(next<selected.length){
   const item=selected[next++];
   const receipt=await execute(item);
   receipts.push(receipt);
   console.log('A00_FROZEN_231_CASE_PASS '+JSON.stringify(receipt));
  }
 }
 await Promise.all(Array.from({length:Math.min(concurrency,selected.length)},worker));
 assert.equal(receipts.length,selected.length);
 assert.equal(git(['rev-parse','HEAD']),sha,'Source tip changed during acceptance');
 assert.equal(git(['status','--porcelain','--untracked-files=normal']),'',
  'Original wrappers left untracked files or source changes');
 const status={marker:'A00_FROZEN_231_PHASE_PASS',sha,phase,
  phaseComplete:receipts.length===suites[phase].length,
  selectedCase:caseArg?.slice(7)??null,
  sourcePinned:true,allTestsPassed:true,passed:receipts.length,
  proposedMigrationCount:231,admitted:false,productionSqlAuthorized:false,
  finalIndependentAgent5Certified:false,ownerEstateAttestation:false,
  androidPhysicalMerchantCertified:false,productionDeploymentAuthorized:false,
  providerCalls:false,tests:receipts.map(x=>x.id).sort()};
 console.log('A00_FROZEN_231_PHASE_PASS '+JSON.stringify(status));
}
run().catch(e=>{process.exitCode=1;console.error('A00_FROZEN_231_QA_FAIL '+String(e).slice(-15000))});
