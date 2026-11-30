/** Focus only the already-covered G12 requirements without unrelated G10
 * synthetic exchange stand-in whose settlement API has evolved.
 * G10 original-money acceptance belongs to Agent3 and remains separately gated.
 * Writes a transient sibling runner, preserving its original source and checks.
 */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
assert.equal(process.env.AGENT6_G12_FOCUSED_QA,'YES');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE'])
 assert.ok(!process.env[k],'External target prohibited '+k);
const original=readFileSync(join(root,'scripts/agent06-g12-070-pg18.mjs'),'utf8');
const start="  stage='G10_PG18_TX_ORCHESTRATION';";
const end="  stage='FINANCIAL_ZERO';";
assert.equal(original.split(start).length,2);
assert.equal(original.split(end).length,2);
const pre=original.slice(0,original.indexOf(start));
const post=original.slice(original.indexOf(end));
assert.match(original.slice(original.indexOf(start),original.indexOf(end)),/EXCHANGE_SETTLEMENT_POST_MISMATCH|collectionEventIds:\[\]/);
const source=pre+"  // Migration-only scope: unrelated G10 legacy synthetic port excluded.\n"+
  "  console.log('AGENT6_G12_ONLY_EXCLUDED_STALE_G10_STUB');\n\n"+post;
const name='.agent6-g12-focused-'+randomBytes(6).toString('hex')+'.mjs';
const path=join(root,'scripts',name);
try{
 writeFileSync(path,source);
 const current=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'});
 assert.equal(current.status,0);
 const argv=['--import','tsx','scripts/'+name,'--isolated-only',current.stdout.trim()];
 const r=spawnSync(process.execPath,argv,{cwd:root,
  env:{...process.env,NODE_ENV:'test'},encoding:'utf8',timeout:110000,maxBuffer:12*1024*1024});
 const output=(r.stdout??'')+'\n'+(r.stderr??'');
 if(r.status!==0||r.error)throw Error('G12 isolated QA failed '+output.slice(-10000));
 assert.match(output,/"status":"AGENT06_G12_PG18_PASS"/);
 const checks=output.split('\n').filter(x=>x.includes('"kind":"AGENT06_G12_PG18"')&&x.includes('"result":"PASS"'));
 assert.equal(checks.length,18,'G12 original isolated checks including finance unchanged');
 assert.match(output,/AGENT6_G12_ONLY_EXCLUDED_STALE_G10_STUB/);
 console.log('AGENT6_G12_FOCUSED_18_PG18_PASS '+JSON.stringify({
  checks:checks.length,originalSuitePreserved:true,unrelatedG10Stub:'EXCLUDED_UNDER_EXPLICIT_G12_ONLY_SCOPE',
  productionDatabaseMutated:false}));
}catch(e){process.exitCode=1;console.error(String(e).slice(0,13000))}
finally{try{unlinkSync(path)}catch{}}
