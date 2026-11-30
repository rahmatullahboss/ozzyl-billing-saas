/** Isolated PostgreSQL 18 business acceptance using the ALREADY EXISTING
 * A00 funded-warranty runner, with only the reviewed step-23 forward successor
 * substituted in a temporary copy. Original pinned QA runner is unchanged.
 * Docker is disposable and forcibly torn down by the existing runner.
 */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {join,resolve} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.AGENT6_FINAL_PG18_QA,'YES','explicit disposable QA required');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','G10_EXCHANGE_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE']){
 assert.ok(!process.env[k],'Existing database target denied: '+k);
}
const pre=spawnSync(process.execPath,['scripts/agent6-final-migration-package.mjs'],{cwd:root,encoding:'utf8'});
assert.equal(pre.status,0,pre.stderr);
const original=readFileSync(join(root,'scripts/agent3-warranty-cash-pg18-qa.mjs'),'utf8');
const old="{name:'agent3_g16_warranty_funded_refund_commit_guard_UNNUMBERED.sql FINAL-SUCCESSOR',sql:readFileSync(join(root,'sql/candidates/agent3_g16_warranty_funded_refund_commit_guard_UNNUMBERED.sql'),'utf8')}";
const replacement="{name:'agent6_g16_post_funding_refund_guard_forward_successor_UNNUMBERED.sql',sql:readFileSync(join(root,'sql/candidates/agent6_g16_post_funding_refund_guard_forward_successor_UNNUMBERED.sql'),'utf8')}";
assert.equal(original.split(old).length,2,'Reviewed original QA runner changed');
const filename=join(root,'scripts/.agent6-disposable-runner-'+randomBytes(6).toString('hex')+'.mjs');
try{
 writeFileSync(filename,original.replace(old,replacement));
 const env={...process.env,A00_FUNDED_EXPLICIT_DISPOSABLE_QA:'YES'};
 const runner=spawnSync(process.execPath,[filename],{cwd:root,env,encoding:'utf8',timeout:240000,maxBuffer:32*1024*1024});
 const output=(runner.stdout||'')+'\n'+(runner.stderr||'');
 const evidence=output.split(/\r?\n/).filter(x=>/PASS|CANDIDATE|SHA|DISPOSABLE|FAILED|Error|error|successor/i.test(x));
 for(const line of evidence.slice(-65))console.log(line.slice(0,900));
 if(runner.status!==0)throw Error('Final successor PostgreSQL18 runner exit='+runner.status+' '+output.slice(-5000));
 assert.match(output,/A00_AUTHENTICATED_CHROMIUM_CASH_REAL_COMMIT_RECEIPT_REPLAY_PASS|AGENT3_ACTUAL_CASH_REFUND_POSITIVE_ROLLBACK_CONCURRENCY_PASS/);
 assert.match(output,/IMMUTABLE_87_LEDGER_AFTER_COMMITS_PASS/);
 assert.match(output,/DISPOSABLE_PG18_DESTROYED/);
 assert.match(output,/agent6_g16_post_funding_refund_guard_forward_successor_UNNUMBERED/);
 console.log('AGENT6_EXACT_FINAL_SUCCESSOR_PG18_PASS');
}finally{try{unlinkSync(filename)}catch{}}
