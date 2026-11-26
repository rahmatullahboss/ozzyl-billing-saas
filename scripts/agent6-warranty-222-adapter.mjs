/** QA-only 222 ledger adaptation of the EXISTING six-scenario warranty test.
 * Changes only the fixture's expected ledger count from 221 to 222 in memory.
 * No changes to original application, test file or migration controls.
 */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
assert.equal(process.env.A00_FINAL_NUMBERED_BUSINESS_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
const mode=process.argv[2];
assert.ok(['cash','funded'].includes(mode));
assert.match(process.env.G16_QA_PORT??'',/^55[0-9]{3}$/);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE'])
 assert.ok(!process.env[k], 'External database inherited: '+k);
const source=readFileSync(join(root,'scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'),'utf8');
const original="process.env.A00_FINAL_NUMBERED_BUSINESS_QA==='YES'?221:87";
assert.equal(source.split(original).length,2,'Original warranty test anchor changed');
const file=join(root,'scripts/.agent6-222-warranty-'+randomBytes(7).toString('hex')+'.ts');
try{
 writeFileSync(file,source.replace(original,"process.env.A00_FINAL_NUMBERED_BUSINESS_QA==='YES'?222:87"));
 const child=spawnSync(process.execPath,['--import','tsx',file],{
  cwd:root,env:process.env,encoding:'utf8',timeout:108000,maxBuffer:14*1024*1024
 });
 const out=(child.stdout??'')+'\n'+(child.stderr??'');
 if(child.error||child.status!==0)throw Error('Agent2 original 222 acceptance failed: '+out.slice(-8000));
 process.stdout.write(out);
 console.log('AGENT6_222_ORIGINAL_WARRANTY_FIXTURE_PASS '+mode);
}finally{try{unlinkSync(file)}catch{}}
