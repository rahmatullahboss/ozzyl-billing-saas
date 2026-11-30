/**
 * A00 source-owned original Finance period: disposal/transit/operating projections
 * on the same 232 candidate, local isolated PostgreSQL 18 only.
 * NODE_ENV=test A00_232_DISPOSAL_TRANSIT_ORIGINAL_QA=YES
 *   node scripts/a00-232-finance-loss-original-qa.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';

assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.A00_232_DISPOSAL_TRANSIT_ORIGINAL_QA,'YES');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 assert.ok(!process.env[key],'External PostgreSQL target prohibited: '+key);
const root=resolve(new URL('..',import.meta.url).pathname);
const tag=randomBytes(7).toString('hex');
const temp=join(root,'scripts','.a00-232-finance-loss-wrapper-'+tag+'.mjs');
let packageSource=readFileSync(join(root,'scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'),'utf8');
function replaceOnce(from,to){
 assert.equal(packageSource.split(from).length,2,'Original local stage contract changed: '+from.slice(0,80));
 packageSource=packageSource.replace(from,to);
}
replaceOnce('scripts/agent6-entire-v1-migration-package.mjs','scripts/a00-g11-owner-232-review-package.mjs');
replaceOnce('assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,145);');
const start=packageSource.indexOf(" const original=readFileSync(join(root,'scripts/agent-a-sealed-sales-pg18-qa.ts'),'utf8');");
const end=packageSource.indexOf('\n}catch(e){',start);
assert.ok(start>=0&&end>start,'Cannot locate original authenticated execution boundary');
const insert=String.raw`
 const name='.a00-232-finance-loss-'+token+'.ts';
 const file=join(root,'scripts',name);
 const original=readFileSync(join(root,'scripts/agent-c-g16-finance-period-http-qa.ts'),'utf8');
 const from='assert.equal(proof.ledger,87);';
 assert.equal(original.split(from).length,2,'Original finance HTTP fixture ledger contract changed');
 try{
  writeFileSync(file,original.replace(from,'assert.equal(proof.ledger,232);'),{flag:'wx'});
  const result=spawnSync(process.execPath,['--import','tsx','scripts/'+name],{
   cwd:root,encoding:'utf8',maxBuffer:18*1024*1024,timeout:108000,
   env:{...process.env,NODE_ENV:'test',G16_QA_PORT:String(dbPort),
    A00_COMBINED_DISPOSABLE_QA:'YES',A00_FINAL_COMBINED_QA:'YES',
    AGENT_C_DISPOSAL_WAC_QA:'YES',AGENT_C_IMMEDIATE_ALLOCATION_QA:'YES',
    AGENT_C_IMMEDIATE_REFUND_COST_QA:'YES',
    AGENT_C_TRANSFER_LOSS_WAC_QA:'YES',
    AGENT_C_PHARMACY_DAMAGED_SUPPLIER_QA:'YES'}
  });
  const output=(result.stdout??'')+'\n'+(result.stderr??'');
  for(const line of output.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-45))
   console.log(line.slice(0,2100));
  assert.equal(result.status,0,'Original Finance period authenticated source failed: '+output.slice(-15000));
  assert.match(output,/PASS original ordinary PCS disposal consumes verified WAC once/);
  assert.match(output,/PASS native original transfer dispatch neutral, accepted one and loss two exact WAC 67/);
  assert.match(output,/AGENT_C_FINANCE_PERIOD_HTTP PASS/);
  console.log('A00_232_ORIGINAL_FINANCE_DISPOSAL_TRANSIT_PERIOD_AUTHENTICATED_PASS');
 }finally{try{unlinkSync(file)}catch{}}
`;
packageSource=packageSource.slice(0,start)+insert+packageSource.slice(end);
try{
 writeFileSync(temp,packageSource,{flag:'wx'});
 const result=spawnSync(process.execPath,[temp],{
  cwd:root,encoding:'utf8',maxBuffer:18*1024*1024,timeout:110000,
  env:{...process.env,NODE_ENV:'test',AGENT6_G16_232_FULL_RETURN_QA:'YES'}
 });
 const output=(result.stdout??'')+'\n'+(result.stderr??'');
 for(const line of output.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-45))
  console.log(line.slice(0,2000));
 assert.equal(result.status,0,'Authenticated original 232 finance loss failed: '+output.slice(-19000));
 assert.match(output,/A00_232_ORIGINAL_FINANCE_DISPOSAL_TRANSIT_PERIOD_AUTHENTICATED_PASS/);
 assert.match(output,/AGENT6_G16_232_DISPOSABLE_CLEANUP PASS/);
 console.log('A00_232_FINANCE_DISPOSAL_TRANSIT_ORIGINAL_PG18_PASS');
}catch(error){
 console.error('A00_232_FINANCE_DISPOSAL_TRANSIT_ORIGINAL_FAIL '+String(error).slice(0,21000));
 process.exitCode=1;
}finally{try{unlinkSync(temp)}catch{}}
