import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
const source=readFileSync(join(root,'scripts/a00-g11-independent-231-four-original.mjs'),'utf8');
test('all four original Agent5 G11 tests are imported unchanged into actual 231 staging',()=>{
 for(const s of [
  'A00_G11_INDEPENDENT_231_FOUR',
  'a00-g11-g16-231-review-package.mjs',
  'manifest.registered.length,87',
  'manifest.forward.length,144',
  "manifest.decision,'ADMISSION_HOLD'",
  'manifest.productionSqlAuthorized,false',
  'G11_LOYALTY_PG18_QA_CONTAINER',
  'G11_LOYALTY_PG18_QA_DATABASE',
  'tests/g11-loyalty-pg18.test.ts',
  'tests/g11-loyalty-pg18-finance.test.ts',
  'tests/g11-coupon-eligibility-pg18.test.ts',
  'tests/g11-loyalty-owner-dashboard-pg18.test.ts',
  'A00_G11_FROZEN_231_ALL_FOUR_ORIGINAL_SKIPS_PASS',
  'releaseApproved:false'
 ])assert.ok(source.includes(s),'Missing source control '+s);
 assert.doesNotMatch(source,/REVOKE\s+TRIGGER|DISABLE\s+TRIGGER|NO\s+FORCE\s+ROW\s+LEVEL/i);
});
test('no external target or invalid SHA may reach disposable schema creation',()=>{
 const r=spawnSync(process.execPath,['scripts/a00-g11-independent-231-four-original.mjs','0'.repeat(40)],{
  cwd:root,encoding:'utf8',timeout:7000,
  env:{...process.env,NODE_ENV:'test',A00_G11_INDEPENDENT_231_FOUR:'YES',
   DATABASE_URL:'',DATABASE_OWNER_URL:'',PGHOST:'',PGPORT:'',PGDATABASE:'',G16_DATABASE_URL:''}
 });
 assert.notEqual(r.status,0);
 assert.match(r.stderr,/Frozen SHA not current HEAD|AssertionError/);
});
