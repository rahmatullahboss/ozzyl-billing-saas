/** Agent 6 R10 source-only admission inventory preflight.
 * No database access, DDL, SQL execution, migration numbering or feature activation.
 * Intentionally fails if any currently reviewed A00 candidate source changes.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const cwd=process.cwd();
const expected='880b1356cc84faa90bc50b075269f4c8c0c03446';
const repoPath=process.env.AGENT6_R10_MANIFEST_PATH||
 resolve(cwd,'docs/coordination/tasks/AGENT6-A00-880B-87-110-13-PROVISIONAL-20261125.json');
const data=JSON.parse(readFileSync(repoPath,'utf8'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
assert.equal(data.reviewedSourceSha,expected);
assert.equal(data.productionSqlAuthorized,false);
assert.equal(data.currentProposals.registered,87);
assert.equal(data.currentProposals.pinnedOriginal110,110);
assert.equal(data.currentProposals.stagedUnnumberedA00,13);
assert.equal(data.a00OriginalSuccessors.count,10);
assert.equal(data.a00AddedWarranty.count,3);
assert.equal(data.a00AddedWarranty.approvedProductionNumber,null);
assert.equal(data.fundedWarranty.provenPositive,false);
const git=spawnSync('git',['merge-base','--is-ancestor',expected,'HEAD'],{cwd,timeout:10000});
assert.equal(git.status,0,'current checkout is not an A00 880b descendant');
const original=spawnSync(process.execPath,['scripts/agent6-a00-0782-admission-readonly-preflight.mjs'],{
 cwd,encoding:'utf8',timeout:20000});
assert.equal(original.status,0,'prior 87 + 110 + 10 source preflight failed: '+(original.stderr||original.stdout).slice(0,700));
assert.match(original.stdout,/AGENT6_0782_ADMISSION_SOURCE_PIN_PASS/);
const seen=new Set(data.a00OriginalSuccessors.files.map(v=>v.path));
for(const [i,entry] of data.a00AddedWarranty.files.entries()){
 assert.equal(entry.order,i+11);
 assert.equal(entry.status,'QA_ONLY_UNNUMBERED_NOT_ADMITTED');
 assert.ok(!seen.has(entry.path));
 assert.match(entry.path,/^sql\/candidates\/.*_UNNUMBERED\.sql$/);
 for(const dep of entry.deps){
  if(dep.startsWith('external:'))continue;
  assert.ok(seen.has(dep),'missing predecessor '+dep);
 }
 const b=readFileSync(resolve(cwd,entry.path));
 assert.equal(sha(b),entry.sha256,'candidate bytes modified '+entry.path);
 assert.equal(blob(b),entry.blob,'candidate Git blob modified '+entry.path);
 assert.equal(b.length,entry.bytes);
 seen.add(entry.path);
}
const e=data.unadmittedExternalG10;
assert.equal(e.admitted,false);
assert.equal(e.sourceFileNameNotProductionNumber,true);
const b=readFileSync(resolve(cwd,e.path));
assert.equal(sha(b),e.sha256,'G10 source byte drift');
assert.equal(blob(b),e.blob,'G10 source blob drift');
console.log('AGENT6_R10_87_110_13_QA_SOURCE_PASS '+JSON.stringify({
 reviewedSource:expected,registered:87,qaOriginalCandidates:110,
 a00Prior:10,a00WarrantyAdded:3,externalUnadmittedG10:1,
 fundedPositive:false,decision:'ADMISSION_HOLD',productionSqlAuthorized:false
}));
