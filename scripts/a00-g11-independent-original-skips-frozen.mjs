/**
 * Execute Agent5's ORIGINAL four G11 skipped-test scripts on an exact current
 * application SHA, changing only their historical source-SHA pin inside a
 * disposable temporary copy. Original 87 + 3 isolated G11 candidates used by
 * the legacy Agent5 acceptance are unchanged. Not a full 231 certification.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
assert.equal(process.env.A00_G11_INDEPENDENT_ORIGINAL_SKIPS,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[name],'An external SQL target is prohibited: '+name);
const root=resolve(new URL('..',import.meta.url).pathname);
const sha=process.argv[2];
assert.match(sha??'',/^[a-f0-9]{40}$/);
assert.equal(process.argv.length,3);
function git(args){
 const r=spawnSync('git',args,{cwd:root,encoding:'utf8',timeout:10000});
 assert.equal(r.status,0,r.stderr);
 return r.stdout.trim();
}
assert.equal(git(['rev-parse','HEAD']),sha);
assert.equal(git(['status','--porcelain','--untracked-files=normal']),'');
const originalFile=join(root,'scripts','agent5-g11-original-skips-independent-pg18.mjs');
const tempName='.a00-g11-original-four-'+randomBytes(7).toString('hex')+'.mjs';
const temp=join(root,'scripts',tempName);
let code=readFileSync(originalFile,'utf8');
const historical='cbf4bb0a1f86c259b0f574e31e6f5ecf82fe5dae';
assert.equal(code.split(historical).length,2,'Original Agent5 SHA pin has changed');
code=code.replace(historical,sha);
try{
 writeFileSync(temp,code,{flag:'wx',mode:0o600});
 const r=spawnSync(process.execPath,['scripts/'+tempName],{
  cwd:root,env:{...process.env,AGENT5_G11_DISPOSABLE_QA:'YES'},
  encoding:'utf8',maxBuffer:15*1024*1024,timeout:115000});
 const out=(r.stdout??'')+'\n'+(r.stderr??'');
 for(const line of out.split('\n').filter(x=>/AGENT5_G11_|Error|FAIL/.test(x)).slice(-22))
  console.log(line.slice(0,1600));
 assert.equal(r.status,0,out.slice(-14000));
 const receipts=[...out.matchAll(/AGENT5_G11_ORIGINAL_TEST_PASS (\{[^\n]*\})/g)]
   .map(x=>JSON.parse(x[1]));
 assert.equal(receipts.length,4);
 assert.ok(receipts.every(x=>x.fail===0&&x.skipped===0));
 assert.ok(receipts.reduce((n,x)=>n+x.pass,0)>=32);
 assert.match(out,/AGENT5_G11_ALL_FOUR_ORIGINAL_SKIPS_PASS/);
 assert.match(out,/AGENT5_G11_OWNED_CONTAINER_CLEANED/);
 console.log('A00_G11_FROZEN_SHA_ALL_FOUR_ORIGINAL_AGENT5_SKIPS_PASS '+JSON.stringify({
  applicationSha:sha,schema:'ORIGINAL_87_PLUS_3_G11_QA_ONLY',
  suites:receipts.length,originalAssertions:receipts.reduce((n,x)=>n+x.pass,0),
  proposed231Certified:false,finalIndependentOwnerCertified:false,
  prodDbTouched:false,productionSqlAuthorized:false}));
}catch(e){process.exitCode=1;console.error('A00_G11_FROZEN_INDEPENDENT_ERROR '+String(e).slice(0,15000))}
finally{try{unlinkSync(temp)}catch{}}
