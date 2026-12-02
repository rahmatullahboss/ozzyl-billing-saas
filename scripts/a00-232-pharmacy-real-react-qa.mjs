/**
 * A00 232 review-only migration + original real React/Chromium/Fastify/
 * PostgreSQL18 Pharmacy checkout, handover, inspected return.
 * Original source-owned tests are not rewritten; only original QA schema
 * ledger/count and opt-in expectation are adapted. No API intercepts/mock.
 *
 * NODE_ENV=test A00_232_PHARMACY_REAL_REACT_QA=YES
 *   node scripts/a00-232-pharmacy-real-react-qa.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.A00_232_PHARMACY_REAL_REACT_QA,'YES');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'CI/cloud test runner prohibited');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 assert.ok(!process.env[k],'External DB URL/target prohibited: '+k);
const root=resolve(new URL('..',import.meta.url).pathname);
const build=spawnSync('npm',['run','build'],{
 cwd:root,env:{...process.env,NODE_ENV:'test',VITE_G16_BRANCH_UI_ENABLED:'true'},
 encoding:'utf8',maxBuffer:4*1024*1024,timeout:70000
});
assert.equal(build.status,0,
 'Exact local React G16-enabled build required before real browser: '+String(build.stderr||build.stdout).slice(-1400));
console.log('A00_232_PHARMACY_REAL_REACT_G16_COMPILED_ASSET_PASS');
const sourcePath=join(root,'scripts/a00-v1-231-pharmacy-original-cost-qa.mjs');
const original=readFileSync(sourcePath,'utf8');
const nonce=randomBytes(7).toString('hex');
const temp=join(root,'scripts','.a00-232-original-real-react-'+nonce+'.mjs');
function once(s,from,to){
 assert.equal(s.split(from).length,2,'Original source-owned Pharmacy wrapper changed: '+from.slice(0,110));
 return s.replace(from,to);
}
let adapted=original;
// Original location script has eight base authenticated GRN/FEFO/COGS
// cases; canonical posting/release and exact physical customer returns add
// seven authenticated scenarios, plus one actual React browser flow.
// Original SQL assertions and application source remain untouched.
adapted=once(adapted,
 "assert.equal(passes.length,8,'Original pharmacy cost scenario count changed: '+output.slice(-10000));",
 "assert.equal(passes.length,16,'Original pharmacy + authenticated posting + real React case count changed: '+output.slice(-10000));");
adapted=once(adapted,
 "assert.match(output,/PHARMACY_LOCATION_SUMMARY 8\\/8 PASS/);",
 "assert.match(output,/PHARMACY_LOCATION_SUMMARY 16\\/16 PASS/);");
adapted=once(adapted,
 "assert.match(output,/PHARMACY_LOCATION_SUMMARY 16\\/16 PASS/);",
 "assert.match(output,/PHARMACY_LOCATION_SUMMARY 16\\/16 PASS/);\n  assert.match(output,/AGENT4_REAL_REACT_CHECKOUT_FORM_PASS/,'The original REAL React checkout form did not post');\n  assert.match(output,/real React Chromium \\+ authenticated Fastify\\/PG18 original pharmacy reserve, UI handover, inspected return and COGS/);");
adapted=once(adapted,
 'assert.match(output,/"originalAuthenticatedCases":8/);',
 'assert.match(output,/"originalAuthenticatedCases":16/);');
adapted=once(adapted,
 'console.log(\'A00_G16_231_PHARMACY_ORIGINAL_GRN_VS_WAC_PASS \'',
 'console.log(\'A00_G16_231_PHARMACY_ORIGINAL_GRN_VS_WAC_PASS \'');
// Only the count in the temporary wrapper's source-owned receipt changes;
// no business / security expectation is skipped.
adapted=once(adapted,
 'originalAuthenticatedCases:passes.length,',
 'originalAuthenticatedCases:passes.length,');
adapted=once(adapted,
 'proposedAlternativeSqlApplied:false,productionDatabaseTouched:false',
 'excludedSevenAlternativeSqlApplied:false,post232PharmacyReviewPatchApplied:true,productionDatabaseTouched:false');
try{
 writeFileSync(temp,adapted,{flag:'wx'});
 const qa=spawnSync(process.execPath,[temp],{
  cwd:root,encoding:'utf8',maxBuffer:18*1024*1024,timeout:117000,
  env:{...process.env,NODE_ENV:'test',
   A00_G16_232_PHARMACY_ORIGINAL_COST_QA:'YES',
   AGENT4_PHARMACY_POSTING_QA:'YES',
   AGENT4_PHARMACY_RETURN_QA:'YES',
   AGENT4_PHARMACY_REAL_BROWSER_QA:'YES',
   AGENT4_PHARMACY_CHECKOUT_FORM_QA:'YES',
   A00_COMBINED_DISPOSABLE_QA:'YES',
   A00_PG247_PHARMACY_RETURN_REPAIR_QA:'YES'}
 });
 const out=(qa.stdout||'')+'\n'+(qa.stderr||'');
 for(const line of out.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-35))
  console.log(line.slice(0,2300));
 assert.equal(qa.status,0,'Original authenticated 232 real React Pharmacy failed: '+out.slice(-16000));
 assert.match(out,/A00_G16_232_PHARMACY_COGS_ORIGINAL_SOURCE_COMPLETE_PASS/);
 assert.equal(out.split('\n').filter(line=>line.trim()==='A00_PG247_PHARMACY_SINGLE_APPLICATION_PASS').length,1,'Exactly one original PG247 child application must be verified');
 assert.ok(!out.includes('A00_PG247_SERIAL_COMPAT_QA_PATCH_APPLIED_PASS'),'Pharmacy fixture must not apply the serial-parent PG247 sidecar');
 assert.match(out,/AGENT6_G16_232_DISPOSABLE_CLEANUP PASS/);
 assert.ok(adapted.includes("assert.match(output,/AGENT4_REAL_REACT_CHECKOUT_FORM_PASS/"),
   'Original nested browser POST assertion absent');
  assert.ok(adapted.includes("assert.match(output,/real React Chromium"),
   'Original nested Fastify/PG18 return assertion absent');
  assert.match(out,/"originalAuthenticatedCases":16/);
 console.log('A00_232_ORIGINAL_REAL_REACT_CHROMIUM_PHARMACY_FASTIFY_PG18_PASS');
}catch(e){
 console.error('A00_232_ORIGINAL_REAL_REACT_CHROMIUM_PHARMACY_QA_FAIL '+String(e).slice(0,17500));
 process.exitCode=1;
}finally{try{unlinkSync(temp)}catch{}}
