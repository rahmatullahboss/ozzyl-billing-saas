/**
 * A00 QA-only: original G13 authenticated Fastify reconciliation on exact
 * proposed 231-schema, unchanged original API/business assertions.
 * Copies only 230->231 migration count and source stage into disposable runner.
 */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
assert.equal(process.env.A00_G13_FULL_231_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[key], 'Existing DB prohibited '+key);
const root=resolve(new URL('..',import.meta.url).pathname);
const source=readFileSync(join(root,'scripts/agent6-v1-230-auth-g13-qa.mjs'),'utf8');
let updated=source;
function once(from,to){
 assert.equal(updated.split(from).length,2,'Original G13 runner drifted: '+from);
 updated=updated.replace(from,to);
}
once('scripts/agent6-entire-v1-migration-package.mjs','scripts/a00-g11-g16-231-review-package.mjs');
once('assert.equal(m.registered.length+m.forward.length,230);','assert.equal(m.registered.length+m.forward.length,231);');
once('/"ledgerEntries":230/','/"ledgerEntries":231/');
once(")).rows[0].n,230);",")).rows[0].n,231);");
once("AGENT6_V1_230_AUTHENTICATED_G13_PASS ","A00_V1_231_AUTHENTICATED_G13_PASS ");
once('databaseLedger:230','databaseLedger:231');
const temp=join(root,'scripts','.a00-g13-231-'+randomBytes(6).toString('hex')+'.mjs');
try{
 writeFileSync(temp,updated);
 const result=spawnSync(process.execPath,[temp],{cwd:root,encoding:'utf8',
  maxBuffer:18*1024*1024,timeout:115000,
  env:{...process.env,AGENT6_V1_G13_AUTH_230_QA:'YES'}});
 const output=(result.stdout||'')+'\n'+(result.stderr||'');
 for(const line of output.split('\n').filter(x=>/G13|CLEANUP|Error|FAIL|pass 1/.test(x)).slice(-20))
  console.log(line.slice(0,2200));
 assert.equal(result.status,0,'Actual 231 G13 auth acceptance failure '+output.slice(-13500));
 assert.match(output,/A00_V1_231_AUTHENTICATED_G13_PASS/);
 assert.match(output,/"databaseLedger":231/);
 assert.match(output,/AGENT6_V1_G13_DOCKER_CLEANUP PASS/);
 console.log('A00_V1_231_G13_FULL_ORIGINAL_RECONCILIATION_PASS');
}catch(e){process.exitCode=1;console.error('A00_V1_231_G13_QA_FAIL '+String(e).slice(0,15000))}
finally{try{unlinkSync(temp)}catch{}}
