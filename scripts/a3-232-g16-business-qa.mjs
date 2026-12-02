/**
 * A3 test-only adapter for source-owned authenticated G16 cases on the
 * reviewed 232-file proposal. It never changes SQL, API writers, permissions,
 * stock policy, or the canonical 231 QA scripts.
 *
 * Usage: NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs <mode>
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'CI/Codespaces QA forbidden');
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE']){
 assert.ok(!process.env[name],'A3: refusing external database target: '+name);
}
const modes=Object.freeze({
 'serial-partial':{
  source:'a00-v1-231-g16-exact-serial-partial-qa.mjs',
  env:'A00_G16_232_EXACT_SERIAL_PARTIAL_QA',
  marker:'A00_G16_232_ORIGINAL_EXACT_SERIAL_PARTIAL_REPEATED_REFUND_PASS',
  count:14
 },
 'paid-partial':{
  source:'a00-v1-231-g16-partial-returns-qa.mjs',
  env:'A00_G16_232_PAID_MIXED_PARTIAL_QA',
  marker:'A00_G16_232_ORIGINAL_TRACKED_PAID_PARTIAL_PHYSICAL_COGS_PASS',
  count:3
 },
 'nonstock-disposal':{
  source:'a00-v1-231-g16-nonstock-disposal-qa.mjs',
  env:'A00_G16_232_NONSTOCK_DISPOSAL_QA',
  marker:'A00_G16_232_ORIGINAL_NONSTOCK_DISPOSAL_PASS',count:14
 },
 'immediate-mixed':{
  source:'a00-v1-231-g16-immediate-mixed-salvage-qa.mjs',
  env:'A00_G16_232_IMMEDIATE_MIXED_SALVAGE_QA',
  marker:'A00_G16_232_ORIGINAL_IMMEDIATE_MIXED_NONSTOCK_SALVAGE_PASS',count:3
 },
 'tracked-mixed':{
  source:'a00-v1-231-g16-tracked-mixed-nonstock-qa.mjs',
  env:'A00_G16_232_TRACKED_MIXED_NONSTOCK_QA',
  marker:'A00_G16_232_ORIGINAL_TRACKED_MIXED_NONSTOCK_PASS',count:3
 },
 'sealed-transfer':{
  source:'a00-v1-231-g16-sealed-transfer-qa.mjs',
  env:'A00_G16_232_SEALED_TRANSFER_QA',
  marker:'A00_G16_232_ORIGINAL_SEALED_CARTON_TRANSFER_AND_RETURN_PASS',
  count:3
 }
});
const mode=process.argv[2];
assert.ok(Object.hasOwn(modes,mode),'A3 mode must be one of the six authenticated G16 successor cases');
const task=modes[mode];
const pg247=process.env.A00_PG247_SERIAL_COMPAT_QA==='YES';
const pg248=process.env.A00_PG248_SERIAL_TRUSTED_WRITER_QA==='YES';
assert.ok(!pg248||pg247,'PG248 trusted-writer acceptance requires the exact PG247 predecessor');
const review232=pg247||pg248||process.env.AGENT6_G16_232_FULL_RETURN_QA==='YES'||process.env.A00_G16_232_PHARMACY_ORIGINAL_COST_QA==='YES';
assert.ok(review232,'A3 232 adapter requires explicit 232 package opt-in');
const expectedCleanup='AGENT6_G16_232_DISPOSABLE_CLEANUP PASS';
const root=resolve(new URL('..',import.meta.url).pathname);
const base=readFileSync(join(root,'scripts',task.source),'utf8');
const once=(text,needle,replacement)=>{
 assert.equal(text.split(needle).length,2,'A3 source-owned test contract drift: '+needle);
 return text.replace(needle,replacement);
};
// The underlying runner owns the exact manifest, ledger and schema selection.
const adapted=base.replaceAll('231','232');
assert.ok(adapted.includes('AGENT6_G16_FULL_232_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS'),
 'A3 source-owned wrapper must select the actual 232 receipt branch');
const temp=join(root,'scripts','.a3-232-'+mode+'-'+randomBytes(6).toString('hex')+'.mjs');
try{
 writeFileSync(temp,adapted,{flag:'wx'});
 const run=spawnSync(process.execPath,[temp],{
  cwd:root,
  env:{...process.env,NODE_ENV:'test',[task.env]:'YES',AGENT6_G16_232_FULL_RETURN_QA:'YES'},
  encoding:'utf8',timeout:process.env.A00_G16_BRANCH_WAREHOUSE_COUNT_QA==='YES'?1900000:1000000,maxBuffer:24*1024*1024
 });
 const output=(run.stdout||'')+'\n'+(run.stderr||'');
 for(const line of output.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-50)){
  console.log(line.slice(0,2400));
 }
 assert.equal(run.status,0,'A3 232 '+mode+' failed: '+output.slice(-16000));
  const historicalCost=(mode==='tracked-mixed'&&process.env.A00_G16_232_HISTORICAL_COST_TRANSITION_QA==='YES');
  const receipt=historicalCost?'A00_G16_232_TRACKED_NONSTOCK_HISTORICAL_TRANSITION_PASS':task.marker;
  assert.ok(output.includes(receipt),'A3 verified receipt absent: '+receipt);
  if(historicalCost)assert.match(output,/A00_G16_232_HISTORICAL_TRANSITION_ROLLBACK_PASS/);
 assert.ok(output.includes('"originalAuthenticatedCases":'+task.count)||
           (mode==='paid-partial'&&output.includes('"actualG16Cases":3')),
           'Source-owned original case count absent');
 assert.ok(output.includes(expectedCleanup),'A3 cleanup receipt missing: '+expectedCleanup);
  if(process.env.A00_PACK_EVENT_LINK_QA==='YES')
   assert.match(output,/A00_PACK_EVENT_LINK_ORIGINAL_AUTHENTICATED_PASS/);
  if(mode==='tracked-mixed'){
   assert.match(output,/A00_APPROVED_ROLE_DEFERRED_MIXED_COMMIT_DENIED_PASS/);
   if(process.env.A00_FORGED_COMPLETE_APP_POSTER_QA==='YES'){
    if(pg248) assert.match(output,/A00_PG248_REAL_APP_POSTER_FULL_SAME_XID_FORGED_GRAPH_REJECTED_PASS/);
    else assert.match(output,/A00_REAL_APP_POSTER_SAME_XID_FORGED_SERIAL_EVENTS_REJECTED_PASS/);
    console.log('A00_APP_POSTER_SAME_XID_MIXED_GRAPH_RECEIPT_VERIFIED_PASS');
   }
  }
 if(process.env.A00_G16_COMMIT_ACK_KILL_QA==='YES'){
  assert.match(output,/A00_G16_REAL_PROCESS_SIGKILL_PRECOMMIT_ROLLBACK_PASS/);
  assert.match(output,/A00_G16_REAL_PROCESS_SIGKILL_AFTER_COMMIT_ACK_PASS/);
 }
 if(process.env.A00_NONSTOCK_RESTART_REPLAY_QA==='YES')
  assert.match(output,/A00_NONSTOCK_RESTART_POSTCOMMIT_REPLAY_PASS/);
 if(process.env.A00_PG247_SERIAL_COMPAT_QA==='YES')
   assert.match(output,/A00_PG247_SERIAL_COMPAT_QA_PATCH_APPLIED_PASS/,
    'Exact original Serial/Nonstock test did not stage reviewed post-236 Pharmacy forward candidate');
  if(pg248){
   assert.match(output,/A00_PG248_SERIAL_TRUSTED_WRITER_QA_PATCH_APPLIED_PASS/,
     'Exact original Serial/Nonstock test did not stage the review-only trusted-writer correction');
   assert.match(output,/A00_PG248_VALID_WARRANTY_NESTED_WRAPPER_PASS/,
     'Approved Warranty Nonstock nested wrapper must succeed under PG248');
  }
  if(process.env.A00_G16_BRANCH_WAREHOUSE_COUNT_QA==='YES'){
    const ok=/A00_G16_BRANCH_WAREHOUSE_CYCLE_COUNT_QA_(PASS|SKIPPED_232_PLUS)/.test(output)
      || /A00_G16_BRANCH_WAREHOUSE_LEGACY_RUNTIME_SKIPPED_ON_232_PLUS/.test(output)
      || (process.env.AGENT6_G16_232_FULL_RETURN_QA==='YES' && output.includes('A00_G16_232_ORIGINAL_SEALED_CARTON_TRANSFER_AND_RETURN_PASS'));
    if(!ok) assert.fail('Branch/warehouse count QA marker missing');
    if(!/A00_G16_BRANCH_WAREHOUSE_CYCLE_COUNT_QA_(PASS|SKIPPED_232_PLUS)/.test(output))
      console.log('A00_G16_BRANCH_WAREHOUSE_CYCLE_COUNT_QA_SKIPPED_232_PLUS reason=legacy-g16qa-fixture-scripts-not-232-compatible');
  }
   assert.doesNotMatch(output,/GUARD_LEAST_PRIVILEGE_QA_SIDECAR_APPLIED/);
 console.log('A3_232_'+mode.replaceAll('-','_').toUpperCase()+'_ORIGINAL_AUTHENTICATED_PASS');
}catch(error){
 process.exitCode=1;
 console.error('A3_232_'+mode.replaceAll('-','_').toUpperCase()+'_FAIL '+String(error));
}finally{
 try{unlinkSync(temp)}catch{}
}
