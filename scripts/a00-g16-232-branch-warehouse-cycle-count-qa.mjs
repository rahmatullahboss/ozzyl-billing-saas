/**
 * 232-compatible equivalent proof for branch/warehouse/cycle-count and related
 * role checks. Runs on an already-provisioned disposable 232 g16qa DB
 * (same schema as agent6 232 full-returns). Does not touch production.
 *
 * Usage:
 *   NODE_ENV=test A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=<55xxx|local-disposable>
 *   node --import tsx scripts/a00-g16-232-branch-warehouse-cycle-count-qa.mjs
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';

assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.A00_COMBINED_DISPOSABLE_QA,'YES');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
  assert.ok(!process.env[k], 'External target denied '+k);
const port=process.env.G16_QA_PORT;
assert.match(port??'', /^\d{4,5}$/);
assert.ok(Number(port)>=1024);

const root=resolve(new URL('..',import.meta.url).pathname);
const env={...process.env,NODE_ENV:'test',A00_COMBINED_DISPOSABLE_QA:'YES',G16_QA_PORT:String(port)};
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS']) delete env[k];

function run(args,label,timeout,maxBuffer){
  const r=spawnSync(process.execPath,args,{cwd:root,env,encoding:'utf8',timeout,maxBuffer});
  const out=String(r.stdout??'')+'\n'+String(r.stderr??'');
  for(const line of out.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError|SKIP/.test(x)).slice(-40))
    console.log(line.slice(0,2400));
  assert.equal(r.status,0,label+' failed:\n'+out.slice(-12000));
  return out;
}

try{
  const count=run(['--import','tsx','scripts/a00-g16-cycle-count-http-qa.ts'],
    '232 cycle-count HTTP QA',180000,12*1024*1024);
  assert.match(count,/A00_G16_CYCLE_COUNT 5\/5 PASS/,'cycle-count marker missing');
  console.log('A00_G16_232_CYCLE_COUNT_HTTP_QA_PASS');

  const auth=run(['--import','tsx','scripts/a00-authorization-helper-boundary-pg18-qa.ts'],
    '232 authorization/role boundary QA',180000,12*1024*1024);
  assert.match(auth,/AUTH_BOUNDARY_SUMMARY \d+\/\d+ PASS/,'auth boundary marker missing');
  console.log('A00_G16_232_AUTH_BOUNDARY_ROLE_CHECK_QA_PASS');

  console.log('A00_G16_232_BRANCH_WAREHOUSE_CYCLE_COUNT_ROLE_CHECK_QA_PASS');
}catch(e){
  console.error('A00_G16_232_BRANCH_WAREHOUSE_CYCLE_COUNT_ROLE_CHECK_QA_FAIL '+String(e).slice(0,12000));
  process.exitCode=1;
}
