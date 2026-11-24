/* AGENT6 source-only, READ-ONLY migration admission preflight.
   Never opens DB, performs DDL, manages backups, or assigns migration numbers.
   Run from project root. Status PASS means source parity, never V1 GO.
*/
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const root=process.cwd();
const packageName='docs/coordination/tasks/AGENT6-A00-078202FA-MIGRATION-ADMISSION-PACKAGE-20261124.json';
const path=process.env.AGENT6_PACKAGE_PATH||resolve(root,packageName);
const pin='078202fa4bf704398343689b1052f10da1eda169';
const read=p=>readFileSync(resolve(root,p));
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const rev=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',timeout:10000});
assert.equal(rev.status,0,'git source unavailable');
const head=rev.stdout.trim();
if(head!==pin){
 const ancestor=spawnSync('git',['merge-base','--is-ancestor',pin,head],{cwd:root,encoding:'utf8',timeout:10000});
 assert.equal(ancestor.status,0,'source is not descended from reviewed A00 SHA');
}
const pack=JSON.parse(readFileSync(path,'utf8'));
assert.equal(pack.exactA00Sha,pin);
assert.equal(pack.productionSqlAuthorized,false);
assert.equal(pack.decision,'ADMISSION_HOLD');
assert.equal(pack.registeredHistory.count,87);
assert.equal(pack.candidateBaseline.count,110);
assert.equal(pack.stagedSuccessors.count,10);
assert.equal(pack.warrantyAdmission.approvedToStage.length,0,'Warranty dependency gate unexpectedly marked approved');
assert.equal(pack.approvals.agent2WarrantyFinalDependencies,false);
assert.equal(pack.approvals.a00ForwardMigration,false);
const origManifest=read('src/migration-manifest.ts').toString('utf8');
const region=origManifest.split('export const MIGRATION_FILES=[')[1]?.split('] as const;')[0];
assert.ok(region);
const exact=[...region.replace(/\/\/.*$/gm,'').matchAll(/'([^']+\.sql)'/g)].map(x=>x[1]);
assert.equal(exact.length,87);
const seen=new Set();
for(const [i,f] of pack.registeredHistory.files.entries()){
 assert.equal(f.ordinal,i+1);
 assert.equal(f.filename,exact[i],'registered filename/order drift');
 assert.ok(!seen.has('sql/'+f.filename),'registered duplication');seen.add('sql/'+f.filename);
 const b=read('sql/'+f.filename);
 assert.equal(sha(b),f.sha256,'registered bytes changed '+f.filename);
 assert.equal(b.length,f.bytes);
}
const manifestBytes=read(pack.candidateBaseline.manifestPath);
const manifest=JSON.parse(manifestBytes);
assert.equal(sha(manifestBytes),pack.candidateBaseline.manifestSha256);
assert.equal(sha(read('src/migration-manifest.ts')),pack.candidateBaseline.sourceManifestSha);
assert.equal(manifest.candidates.length,110);
for(const [i,f] of pack.candidateBaseline.files.entries()){
 assert.equal(f.qaOrder,i+1);assert.equal(f.path,manifest.candidates[i].path);
 assert.equal(f.sha256,manifest.candidates[i].sha256);
 assert.equal(f.status,'QA_ONLY_NOT_ADMITTED');
 assert.match(f.path,/_UNNUMBERED\.sql$/);
 assert.ok(!seen.has(f.path),'candidate duplicate');seen.add(f.path);
 const b=read(f.path);
 assert.equal(sha(b),f.sha256,'candidate bytes changed '+f.path);
 assert.equal(b.length,f.bytes);
}
const stage=new Set();
for(const [i,f] of pack.stagedSuccessors.files.entries()){
 assert.equal(f.qaOrder,i+1);
 assert.equal(f.productionNumber,null);
 assert.equal(f.status,'QA_ONLY_NOT_ADMITTED');
 assert.match(f.path,/_UNNUMBERED\.sql$/);
 assert.ok(!seen.has(f.path),'successor duplicate');seen.add(f.path);
 for(const dep of f.after)assert.ok(stage.has(dep),'successor dependency not already staged: '+dep);
 const b=read(f.path);
 assert.equal(sha(b),f.sha256,'successor bytes changed '+f.path);
 assert.equal(blob(b),f.gitBlobSha,'successor Git blob changed '+f.path);
 assert.equal(b.length,f.bytes);
 stage.add(f.path);
}
console.log('AGENT6_0782_ADMISSION_SOURCE_PIN_PASS '+JSON.stringify({
 pin,head,registered:87,baseline:110,staged:10,warrantyApproved:0,
 originalManifestSha:pack.candidateBaseline.sourceManifestSha,
 qaManifestSha:pack.candidateBaseline.manifestSha256,
 provenanceFixSha:pack.stagedSuccessors.files[9].sha256,
 decision:'ADMISSION_HOLD',productionSqlAuthorized:false
}));
