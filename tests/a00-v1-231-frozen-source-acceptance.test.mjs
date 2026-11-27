import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
const root=resolve(new URL('..',import.meta.url).pathname);
const code=readFileSync(join(root,'scripts/a00-v1-231-frozen-source-acceptance.mjs'),'utf8');
test('only an explicit exact clean SHA, disposable source and manual QA opt-in are accepted',()=>{
 for(const term of [
  "A00_FROZEN_231_QA",
  "process.env.NODE_ENV,'test'",
  "process.env.GITHUB_ACTIONS",
  "'DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'",
  "git(['rev-parse','HEAD'])",
  "git(['status','--porcelain','--untracked-files=normal'])",
  "'ADMISSION_HOLD'",
  "manifest.productionSqlAuthorized,false"
 ])assert.ok(code.includes(term),'Missing source guard '+term);
 assert.doesNotMatch(code,/ALTER TABLE|DROP TABLE|GRANT .* ON/i);
});
test('reproducible original native PG18 business suites cover G11 G12 G13 and G16',()=>{
 for(const f of [
  'a00-v1-231-g11-auth-qa.mjs',
  'a00-v1-231-g12-acceptance.mjs',
  'a00-v1-231-g13-auth-qa.mjs',
  'a00-v1-231-g16-full-returns-qa.mjs',
  'a00-v1-231-g16-partial-returns-qa.mjs',
  'a00-v1-231-warranty-cash-role-tenant-qa.mjs',
  'a00-v1-231-warranty-deferred-adversarial-qa.mjs',
  'a00-v1-231-cash-only-privileged-tamper-qa.mjs',
  'a00-v1-231-migration-security-qa.mjs'
 ])assert.ok(code.includes(f));
 assert.match(code,/finalIndependentAgent5Certified:false/);
 assert.match(code,/ownerEstateAttestation:false/);
 assert.match(code,/androidPhysicalMerchantCertified:false/);
 assert.match(code,/productionDeploymentAuthorized:false/);
});
test('independent phase runs exact 231 original Agent5 G11 four suites with same source SHA',()=>{
 for(const sourceToken of [
  '--phase=(core|security|independent)',
  'G11_AGENT5_ORIGINAL_32_FULL_231',
  'a00-g11-independent-231-four-original.mjs',
  'sourceShaArg:true',
  'A00_G11_FROZEN_231_ALL_FOUR_ORIGINAL_SKIPS_PASS',
  'A00_G11_ORIGINAL_231_DISPOSABLE_CLEANUP_PASS',
  'item.sourceShaArg?[sha]:[]'
 ])assert.ok(code.includes(sourceToken),'Missing independent original contract '+sourceToken);
});

test('incorrect frozen SHA always fails before any PostgreSQL or Docker startup',()=>{
 const r=spawnSync(process.execPath,['scripts/a00-v1-231-frozen-source-acceptance.mjs',
  '--sha='+'0'.repeat(40),'--phase=core'],{
  cwd:root,encoding:'utf8',timeout:9000,
  env:{...process.env,A00_FROZEN_231_QA:'YES',NODE_ENV:'test',
   DATABASE_URL:'',DATABASE_OWNER_URL:'',PGHOST:'',PGPORT:'',PGDATABASE:'',
   G16_DATABASE_URL:''}});
 assert.notEqual(r.status,0);
 assert.match(String(r.stderr),/Source SHA changed since release test was requested/);
});
