/** Read-only QA source admission inventory. Never executes SQL or contacts a DB. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const data=JSON.parse(readFileSync('docs/coordination/tasks/A00-WARRANTY-87-110-24-QA-ORDER-20261125.json','utf8'));
const hash=(algorithm,b)=>createHash(algorithm).update(b).digest('hex');
const blob=b=>hash('sha1',Buffer.concat([Buffer.from('blob '+b.length+'\0'),b]));
assert.equal(data.productionSqlAuthorized,false);
assert.equal(data.decision,'ADMISSION_HOLD');
assert.equal(data.originalRegistered,87);
assert.equal(data.originalPinnedCandidates,110);
assert.equal(data.provisionalOverlaySteps,24);
assert.equal(data.uniqueOverlaySources,23);
const base=spawnSync('git',['merge-base','--is-ancestor',data.reviewedApplicationSource,'HEAD'],{encoding:'utf8'});
assert.equal(base.status,0,'Unexpected source lineage');
const prior=spawnSync(process.execPath,['scripts/agent6-a00-880b-migration-readonly-preflight.mjs'],{encoding:'utf8',timeout:30000});
assert.equal(prior.status,0,prior.stderr);
assert.match(prior.stdout,/AGENT6_R10_87_110_13_QA_SOURCE_PASS/);
assert.equal(blob(readFileSync(data.sourceRunner)),data.sourceRunnerBlob,'QA runner changed; re-review manifest');
assert.equal(data.entries.length,24);
const seen=new Map();
for(const [i,entry] of data.entries.entries()){
 assert.equal(entry.step,i+1);
 assert.match(entry.path,/^sql\/candidates\/[a-zA-Z0-9_]+\.sql$/);
 assert.equal(entry.status,'QA_ONLY_NOT_ADMITTED');
 assert.equal(entry.productionNumber,null);
 assert.equal(entry.repeatOf,seen.get(entry.path)??null);
 if(entry.repeatOf!==null)assert.deepEqual([entry.step,entry.repeatOf],[23,19]);
 const b=readFileSync(entry.path);
 assert.equal(hash('sha256',b),entry.sha256,entry.path);
 assert.equal(blob(b),entry.blob,entry.path);
 if(!seen.has(entry.path))seen.set(entry.path,entry.step);
}
assert.equal(seen.size,23);
console.log('A00_WARRANTY_87_110_24_ORDER_SOURCE_PASS '+JSON.stringify({reviewedSource:data.reviewedApplicationSource,registered:87,pinned:110,overlaySteps:24,uniqueOverlayFiles:23,repeatStep:23,productionSqlAuthorized:false,decision:'ADMISSION_HOLD'}));
