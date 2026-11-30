/**
 * Verify the original Agent A authenticated same-line mixed immediate-refund/
 * full-return semantics on A00's complete proposed 231 PostgreSQL18 catalog.
 * Reuse source-owned original business assertions, never add an alternative
 * unnumbered writer or mutate production SQL.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';

assert.equal(process.env.A00_G16_231_IMMEDIATE_MIXED_SALVAGE_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[k],'External PostgreSQL target prohibited: '+k);
const root=resolve(new URL('..',import.meta.url).pathname);
const temp=join(root,'scripts','.a00-g16-231-immediate-mixed-salvage-'+randomBytes(7).toString('hex')+'.mjs');
const labels=[
 'new group metadata FORCE RLS, app no DML, definer restricted',
 'authentic sealed carton, four boxes, and loose GRN',
 'same invoice line mixed packs, exact disjoint stock and nonstock, replay and later operations'
];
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
 'A00_G16_231_AUTHENTICATED_IMMEDIATE_MIXED_SALVAGE_PASS');
once('fullNumberedSchema:230','fullNumberedSchema:231');
once('sealedFullReturn:true,mixedSealedLooseFullReturn:true,',
 'sealedFullReturn:false,mixedSealedLooseFullReturn:false,');
const receiptAnchor=' assert.equal(cases.length,selected.length);';
assert.equal(original.split(receiptAnchor).length,2,'Source-owned receipt assertion changed');
original=original.replace(receiptAnchor,
 "  assert.match(output,/AGENT_A_IMMEDIATE_NONSTOCK_RESTORE_PASS/);\n"+
 "  console.log('A00_G16_231_IMMEDIATE_SALVAGE_SOURCE_RECEIPT_PASS');\n"+
 receiptAnchor);
try{
 writeFileSync(temp,original);
 const result=spawnSync(process.execPath,[temp],{
  cwd:root,encoding:'utf8',timeout:110000,maxBuffer:18*1024*1024,
  env:{...process.env,AGENT6_G16_230_FULL_RETURN_QA:'YES',
   A00_IMMEDIATE_DAMAGED_ONLY_QA:'YES',AGENT_A_MIXED_LINE_QA:'YES',AGENT_A_IMMEDIATE_NONSTOCK_RESTORE_QA:'YES'}
 });
 const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
 for(const line of output.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-45))
  console.log(line.slice(0,2200));
 assert.equal(result.status,0,'Original sealed transfer source failed: '+output.slice(-16000));
 assert.match(output,/A00_G16_231_AUTHENTICATED_IMMEDIATE_MIXED_SALVAGE_PASS/);
 assert.match(output,/"originalAuthenticatedCases":3/);
 assert.match(output,/A00_G16_231_IMMEDIATE_SALVAGE_SOURCE_RECEIPT_PASS/);
 assert.match(output,/AGENT6_G16_230_DISPOSABLE_CLEANUP PASS/);
 assert.ok(original.includes('for(const label of selected)assert.ok(cases.some(x=>x.includes(label)),label);'),
  'Original source-owned runner must verify each named case, not just summary count');
 console.log('A00_G16_231_ORIGINAL_IMMEDIATE_MIXED_NONSTOCK_SALVAGE_PASS '+JSON.stringify({
  originalSourceAuthenticatedCases:3,
  genuineDisjointSaleableNonstockCustody:true,
  originalImmediateRefundAndCostRecovery:true,
  alternativeSqlApplied:false,
  fullNumberedSchema:231,
  productionDatabaseTouched:false
 }));
}catch(e){console.error('A00_G16_231_ORIGINAL_SEALED_TRANSFER_FAIL '+String(e).slice(0,19000));process.exitCode=1}
finally{try{unlinkSync(temp)}catch{}}
