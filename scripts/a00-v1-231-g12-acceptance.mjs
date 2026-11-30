/**
 * A00 full proposed 231 G12 real PostgreSQL18 Held Cart acceptance.
 * Reuses original 18 G12 assertions and documented exclusion of obsolete
 * unrelated G10 synthetic stub from reviewed A00 230 runner unchanged.
 */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {resolve,join} from 'node:path';
assert.equal(process.env.A00_G12_231_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[k],'Existing database not permitted: '+k);
const root=resolve(new URL('..',import.meta.url).pathname);
let source=readFileSync(join(root,'scripts/a00-v1-230-g12-acceptance.mjs'),'utf8');
assert.equal(source.split('scripts/agent6-entire-v1-migration-package.mjs').length,2);
assert.equal(source.split('assert.equal(m.forward.length,143);').length,2);
assert.equal(source.split('A00_G12_FULL_NUMBERED_230_SESSION_BOUND_PG18_PASS').length,2);
assert.ok((source.match(/230/g)||[]).length>=12,'Original 230-based source has changed');
source=source.replaceAll('230','231')
 .replace('scripts/agent6-entire-v1-migration-package.mjs',
  'scripts/a00-g11-g16-231-review-package.mjs')
 .replace('assert.equal(m.forward.length,143);','assert.equal(m.forward.length,144);');
assert.match(source,/assert.equal\(m.forward.length,144\)/);
const temp=join(root,'scripts','.a00-g12-231-wrapper-'+randomBytes(7).toString('hex')+'.mjs');
try{
 writeFileSync(temp,source);
 const r=spawnSync(process.execPath,[temp],{
  cwd:root,encoding:'utf8',timeout:120000,maxBuffer:20*1024*1024,
  env:{...process.env,A00_G12_NUMBERED_231_QA:'YES'}});
 const output=String(r.stdout||'')+'\n'+String(r.stderr||'');
 for(const line of output.split('\n').filter(x=>/PASS|FAIL|Error|A00_G12/.test(x)).slice(-26))
  console.log(line.slice(0,1900));
 assert.equal(r.status,0,'231 G12 original 18 checks failed '+output.slice(-13000));
 assert.match(output,/A00_G12_FULL_NUMBERED_231_SESSION_BOUND_PG18_PASS/);
 assert.match(output,/"sqlLedger":231/);
 assert.match(output,/"actualG12Checks":18/);
 assert.match(output,/"g10SyntheticStub":"EXCLUDED_NOT_CERTIFIED"/);
 console.log('A00_V1_231_G12_ALL_ORIGINAL_18_ACCEPTANCE_PASS');
}catch(e){process.exitCode=1;console.error('A00_V1_231_G12_QA_FAIL '+String(e).slice(0,14500))}
finally{try{unlinkSync(temp)}catch{}}
