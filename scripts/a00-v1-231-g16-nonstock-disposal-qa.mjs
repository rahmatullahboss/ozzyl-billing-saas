/**
 * Verify original Agent A authenticated customer damaged sealed-pack serial return
 * nonstock hold, salvage rejection and disposal semantics on A00's complete proposed 231 PostgreSQL18 catalog.
 * Reuse source-owned original business assertions, never add an alternative
 * unnumbered writer or mutate production SQL.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';

assert.equal(process.env.A00_G16_231_NONSTOCK_DISPOSAL_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[k],'External PostgreSQL target prohibited: '+k);
const root=resolve(new URL('..',import.meta.url).pathname);
const temp=join(root,'scripts','.a00-g16-231-nonstock-disposal-'+randomBytes(7).toString('hex')+'.mjs');
const labels=[
 "new group metadata FORCE RLS, app no DML, definer restricted",
 "authentic sealed carton, four boxes, and loose GRN",
 "location selling-unit picker and exact UUID scan",
 "wrong factor, nested box, duplicate selection, direct serial and rollback",
 "mixed Carton + Box + loose checkout and same-key replay",
 "two simultaneous bills selecting same exact remaining Box commit only once",
 "whole pack reservation, idempotent replay and unpaid cancellation restore exact packs",
 "paid undelivered order cancellation releases complete original packs without restocking",
 "inspected intact paid full return after partial physical delivery releases remaining pack",
 "partial handover by whole historical Box, mixed-member attack rolls back, replay, then full",
 "mixed whole Box and loose serial full return is atomic with original return-linked serial events",
 "original immediate Carton + Box + loose refund restores exact SALE evidence only once",
 "whole Carton and Box plus loose supplier return keeps original GRN and AP evidence",
 "damaged customer pack exact all-member receipt, nonstock hold and disposal",
 "damaged immediate original pack refund keeps sale cost and exact nonstock receipt"
]
let original=readFileSync(join(root,'scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'),'utf8');
function once(from,to){
 assert.equal(original.split(from).length,2,'Original source/manifest adapted contract drift: '+from.slice(0,90));
 original=original.replace(from,to);
}
once('scripts/agent6-entire-v1-migration-package.mjs','scripts/a00-g11-g16-231-review-package.mjs');
once('assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,144);');
once('assert.equal(names.length,230);','assert.equal(names.length,231);');
once('"ledgerEntries":230','"ledgerEntries":231');
once("assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,230);",
 "assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,231);");
once("original.replace(ledger,'assert.equal(proof.rows[0].ledger,230);')",
 "original.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')");
const selector=/const selected=\[[\s\S]*?\];\ntry\{/;
assert.equal((original.match(selector)||[]).length,1,'Original full return selection changed');
original=original.replace(selector,'const selected='+JSON.stringify(labels)+';\ntry{');
once('AGENT6_G16_FULL_230_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS',
 'A00_G16_231_AUTHENTICATED_NONSTOCK_DISPOSAL_PASS');
once('fullNumberedSchema:230','fullNumberedSchema:231');
try{
 writeFileSync(temp,original);
 const result=spawnSync(process.execPath,[temp],{
  cwd:root,encoding:'utf8',timeout:110000,maxBuffer:18*1024*1024,
  env:{...process.env,AGENT6_G16_230_FULL_RETURN_QA:'YES',
   A00_IMMEDIATE_DAMAGED_PACK_QA:'YES',AGENT_A_NONSTOCK_SALVAGE_QA:'YES'}
 });
 const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
 for(const line of output.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-45))
  console.log(line.slice(0,2200));
 assert.equal(result.status,0,'Original nonstock disposition source failed: '+output.slice(-16000));
 assert.match(output,/A00_G16_231_AUTHENTICATED_NONSTOCK_DISPOSAL_PASS/);
 assert.match(output,/"originalAuthenticatedCases":15/);
 assert.match(output,/AGENT6_G16_230_DISPOSABLE_CLEANUP PASS/);
 assert.ok(original.includes('for(const label of selected)assert.ok(cases.some(x=>x.includes(label)),label);'),
  'Original source-owned runner must verify each named case, not just summary count');
 console.log('A00_G16_231_ORIGINAL_NONSTOCK_DISPOSAL_PASS '+JSON.stringify({
  originalSourceAuthenticatedCases:15,
  reusedBaselineOriginalCases:11,
  scopedOriginalAdditionalCases:4,
  genuineOriginalNonstockHoldInspectionDisposal:true,
  originalImmediateAndTrackedDamagedReturn:true,
  alternativeSqlApplied:false,
  fullNumberedSchema:231,
  productionDatabaseTouched:false
 }));
}catch(e){console.error('A00_G16_231_ORIGINAL_NONSTOCK_DISPOSAL_FAIL '+String(e).slice(0,19000));process.exitCode=1}
finally{try{unlinkSync(temp)}catch{}}
