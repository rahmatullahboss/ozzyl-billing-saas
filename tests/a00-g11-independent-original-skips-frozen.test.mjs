import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
const root=resolve(new URL('..',import.meta.url).pathname);
const a=readFileSync(join(root,'scripts/a00-g11-independent-original-skips-frozen.mjs'),'utf8');
test('original four Agent5 G11 skips are source-only adapted with no business rule/role bypass',()=>{
 for(const item of ['A00_G11_INDEPENDENT_ORIGINAL_SKIPS','AGENT5_G11_DISPOSABLE_QA',
  'agent5-g11-original-skips-independent-pg18.mjs',
  'cbf4bb0a1f86c259b0f574e31e6f5ecf82fe5dae',
  'git([\'rev-parse\',\'HEAD\'])','--porcelain',
  'AGENT5_G11_ALL_FOUR_ORIGINAL_SKIPS_PASS','proposed231Certified:false',
  'finalIndependentOwnerCertified:false','productionSqlAuthorized:false'])
  assert.ok(a.includes(item),'Missing protective control '+item);
 assert.doesNotMatch(a,/\b(?:ALTER|DELETE|INSERT|UPDATE|CREATE|DROP|GRANT)\s+(?:TABLE|DATABASE|ROLE|FUNCTION|FROM|ON|INTO)\b/i);
});
test('incorrect SHA aborts before starting a disposable database',()=>{
 const r=spawnSync(process.execPath,['scripts/a00-g11-independent-original-skips-frozen.mjs','0'.repeat(40)],{
  cwd:root,encoding:'utf8',timeout:8000,env:{...process.env,
   NODE_ENV:'test',A00_G11_INDEPENDENT_ORIGINAL_SKIPS:'YES',
   DATABASE_URL:'',DATABASE_OWNER_URL:'',PGHOST:'',PGPORT:'',PGDATABASE:'',G16_DATABASE_URL:''}});
 assert.notEqual(r.status,0);
 assert.match(String(r.stderr),/AssertionError/);
 assert.doesNotMatch(String(r.stderr),/docker run|postgres:18-alpine/);
});
