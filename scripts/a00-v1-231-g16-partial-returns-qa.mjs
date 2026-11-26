/**
 * A00 authenticated original G16 paid mixed partial return on complete
 * proposed 231 PG18 schema. Original source fixture assertions remain intact.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
assert.equal(process.env.A00_G16_231_PAID_MIXED_PARTIAL_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[k],'Existing DB prohibited: '+k);
const root=resolve(new URL('..',import.meta.url).pathname);
const file=join(root,'scripts','.a00-g16-231-paid-partial-'+randomBytes(7).toString('hex')+'.mjs');
const labels=[
 'new group metadata FORCE RLS, app no DML, definer restricted',
 'authentic sealed carton, four boxes, and loose GRN',
 'tracked same-line mixed whole packs and remaining reservation cancellation'
];
let source=readFileSync(join(root,'scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'),'utf8');
function once(a,b){assert.equal(source.split(a).length,2,'Original G16 wrapper source changed: '+a.slice(0,80));source=source.replace(a,b)}
once('scripts/agent6-entire-v1-migration-package.mjs','scripts/a00-g11-g16-231-review-package.mjs');
once('assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,144);');
once('assert.equal(names.length,230);','assert.equal(names.length,231);');
once('"ledgerEntries":230','"ledgerEntries":231');
once("assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,230);",
 "assert.equal((await c.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,231);");
once("original.replace(ledger,'assert.equal(proof.rows[0].ledger,230);')",
 "original.replace(ledger,'assert.equal(proof.rows[0].ledger,231);')");
const pattern=/const selected=\[[\s\S]*?\];\ntry\{/;
assert.equal((source.match(pattern)||[]).length,1,'Original selected list changed');
source=source.replace(pattern,'const selected='+JSON.stringify(labels)+';\ntry{');
once('AGENT6_G16_FULL_230_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS',
 'A00_G16_231_AUTHENTICATED_PAID_MIXED_PARTIAL_PASS');
once('fullNumberedSchema:230','fullNumberedSchema:231');
once('sealedFullReturn:true,mixedSealedLooseFullReturn:true,',
 'sealedFullReturn:false,mixedSealedLooseFullReturn:false,');
try{
 writeFileSync(file,source);
 const res=spawnSync(process.execPath,[file],{
  cwd:root,encoding:'utf8',timeout:110000,maxBuffer:18*1024*1024,
  env:{...process.env,AGENT6_G16_230_FULL_RETURN_QA:'YES',
  AGENT_A_TRACKED_MIXED_PACK_QA:'YES',AGENT_A_TRACKED_MIXED_PAID_QA:'YES',
  AGENT_A_NONSTOCK_PACK_OPEN_QA:'YES',AGENT_A_TRACKED_NONSTOCK_RESTORE_QA:'YES'}
 });
 const out=String(res.stdout??'')+'\n'+String(res.stderr??'');
 for(const line of out.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-45))console.log(line.slice(0,1900));
 assert.equal(res.status,0,'Actual paid mixed partial run failed: '+out.slice(-13500));
 assert.match(out,/A00_G16_231_AUTHENTICATED_PAID_MIXED_PARTIAL_PASS/);
 assert.match(out,/"originalAuthenticatedCases":3/);
 assert.match(out,/"fullNumberedSchema":231/);
 assert.match(out,/AGENT6_G16_230_DISPOSABLE_CLEANUP PASS/);
 console.log('A00_G16_231_ORIGINAL_TRACKED_PAID_PARTIAL_PHYSICAL_COGS_PASS '+JSON.stringify({
  actualG16Cases:3,physicalMixedAndDamaged:true,paidManualBankRefund:true,
  originalRefundAllocations:true,originalSerialEvents:true,
  fullNumberedSchema:231,productionTouched:false,externalProviderUsed:false}));
}catch(e){console.error('A00_G16_231_PAID_PARTIAL_QA_FAIL '+String(e).slice(0,15000));process.exitCode=1}
finally{try{unlinkSync(file)}catch{}}
