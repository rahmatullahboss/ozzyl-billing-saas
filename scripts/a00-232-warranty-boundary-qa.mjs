/**
 * Reuses source-owned 231 original authenticated Warranty/Cash boundary
 * adversarial tests against the 87+145 proposed 232 schema (no writers
 * or historical migration files changed).
 *
 * NODE_ENV=test A00_232_WARRANTY_BOUNDARY_QA=YES
 * node scripts/a00-232-warranty-boundary-qa.mjs cash-role
 * node scripts/a00-232-warranty-boundary-qa.mjs cash-only
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.A00_232_WARRANTY_BOUNDARY_QA,'YES');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'CI/Codespaces QA forbidden');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[k],'External PostgreSQL target prohibited: '+k);
const mode=process.argv[2];
const table={
 'cash-role':{
  original:'a00-v1-231-warranty-cash-role-tenant-qa.mjs',
  optIn:'A00_G16_232_CASH_ROLE_TENANT_QA',
  receipt:'A00_232_FUNDED_WARRANTY_CASH_ROLE_TENANT_BOUNDARY_PASS',
  originalMarkers:[
   'A00_232_WARRANTY_DOWNGRADE_CASHIER_403_FOREIGN_TENANT_DENIED_ZERO_EFFECT_PASS',
   'A00_232_FOREIGN_TENANT_WARRANTY_PREFLIGHT_404_BEFORE_LOCATION_VALIDATION_PASS',
   'A00_232_ORIGINAL_PARTIAL_WRITER_STALE_EPOCH_AND_WRONG_ACTOR_42501_NO_EFFECT_PASS',
   'A00_232_ORIGINAL_PARTIAL_WRITER_FOREIGN_SCOPE_AND_FORGED_SESSION_42501_PASS',
   'A00_232_FUNDED_CASH_UNKNOWN_SHIFT_23514_ORIGINAL_ROLLBACK_PASS',
   'A00_232_FUNDED_CASH_OPEN_OTHER_BRANCH_SHIFT_23514_NO_EFFECT_PASS'
  ]
 },
 'cash-only':{
  original:'a00-v1-231-cash-only-privileged-tamper-qa.mjs',
  optIn:'A00_G16_232_CASH_ONLY_TAMPER_QA',
  receipt:'A00_232_CLAIM_BOUND_CASH_ONLY_PRIVILEGED_TAMPER_FENCE_PASS',
  originalMarkers:['A00_232_SOLE_CASH_PRIVILEGED_FAULT_DEFERRED_DENIED_ROLLBACK_PASS']
 }
};
assert.ok(Object.hasOwn(table,mode),'Choose cash-role or cash-only');
const selected=table[mode];
const root=resolve(new URL('..',import.meta.url).pathname);
const path=join(root,'scripts','.a00-232-'+mode+'-'+randomBytes(8).toString('hex')+'.mjs');
try{
 const original=readFileSync(join(root,'scripts',selected.original),'utf8');
 assert.match(original,/A00_V1_G11_NUMBERED_231_QA:'YES'/,'Expected source-owned baseline 231 fixture');
 assert.match(original,/A00_V1_230_FINANCE_BUSINESS_QA:'YES'/);
 let adapted=original.replaceAll('231','232');
 assert.equal(adapted.split("A00_V1_230_FINANCE_BUSINESS_QA:'YES'").length,2);
 adapted=adapted.replace("A00_V1_230_FINANCE_BUSINESS_QA:'YES'",
   "A00_V1_230_FINANCE_BUSINESS_QA:'NO',A00_V1_232_FINANCE_BUSINESS_QA:'YES'");
 // There is no alternative 232 count alias in the source owner; this legacy
 // flag must be disabled so it cannot choose 231 when the 232 flag is active.
 assert.equal(adapted.split("A00_V1_G11_NUMBERED_232_QA:'YES'").length,2);
 adapted=adapted.replace("A00_V1_G11_NUMBERED_232_QA:'YES'","A00_V1_G11_NUMBERED_231_QA:'NO'");
 writeFileSync(path,adapted,{flag:'wx'});
 const qa=spawnSync(process.execPath,[path],{
   cwd:root,encoding:'utf8',maxBuffer:20*1024*1024,timeout:115000,
   env:{...process.env,NODE_ENV:'test',[selected.optIn]:'YES'}
 });
 const output=(qa.stdout||'')+'\n'+(qa.stderr||'');
 for(const l of output.split('\n').filter(l=>/PASS|FAIL|Error|AssertionError/.test(l)).slice(-35))
  console.log(l.slice(0,2200));
 assert.equal(qa.status,0,'Authentic 232 '+mode+' failed: '+output.slice(-15000));
 assert.match(output,/A00_V1_232_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS/);
 if(process.env.A00_PG248_FINANCE_COMPAT_QA==='YES')
   assert.match(output,/A00_PG248_FINANCE_AFTER_PHARMACY_REPAIR_EFFECTIVE_SERIAL_GUARD_PASS/,
    'Original G10/cash/warranty suite did not exercise the temporary PG248 trusted-writer guard');
  if(process.env.A00_PG247_FINANCE_COMPAT_QA==='YES')
  assert.match(output,/A00_PG247_FINANCE_AFTER_PHARMACY_REPAIR_EFFECTIVE_WRITER_PASS/,
   'Original G10/cash/warranty suite did not exercise the temporary post-236 Pharmacy forward repair');
 for(const marker of selected.originalMarkers)
  assert.ok(adapted.includes(marker),'Authentic source-owned original inner assertion not retained: '+marker);
 assert.ok(adapted.includes('AGENT6_CANONICAL_DISPOSABLE_DESTROYED'),
   'Original nested disposable cleanup receipt assertion missing');
 assert.ok(output.includes(selected.receipt),'Exact original source receipt missing');
 console.log('A00_232_ORIGINAL_'+mode.replaceAll('-','_').toUpperCase()+
  '_AUTHENTICATED_FINANCE_BOUNDARY_PASS');
}catch(e){
 console.error('A00_232_WARRANTY_BOUNDARY_FAIL '+String(e).slice(0,15400));
 process.exitCode=1;
}finally{try{unlinkSync(path)}catch{}}
