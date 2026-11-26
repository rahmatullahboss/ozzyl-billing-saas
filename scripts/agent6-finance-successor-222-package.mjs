/**
 * Source-only 236 successor proposal. Reuses the exact 221 manifest generator;
 * does NOT modify the 87 historical migrations or the canonical migrator.
 * --build writes a deterministic review-only 222 manifest; --stage writes ONLY
 * to /tmp/ozzyl-agent6-* for the disposable canonical migrator.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {basename,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const basePath='docs/coordination/tasks/AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json';
const outputPath='docs/coordination/tasks/AGENT6-FINANCE-CORRECTED-FORWARD-MANIFEST-20261126.json';
const successorPath='sql/candidates/agent6_g16_manual_partial_refund_select_successor_UNNUMBERED.sql';
const bytes=path=>readFileSync(join(root,path));
const sha=b=>createHash('sha256').update(b).digest('hex');
const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
assert.notEqual(process.env.NODE_ENV,'production','Production admission prohibited');
const previous=JSON.parse(bytes(basePath).toString('utf8'));
assert.equal(previous.registeredCount,87);
assert.equal(previous.registered.length,87);
assert.equal(previous.forward.length,134);
assert.equal(previous.targetRange.first,102);
assert.equal(previous.targetRange.last,235);
assert.equal(previous.decision,'ADMISSION_HOLD');
assert.equal(previous.productionSqlAuthorized,false);
assert.equal(previous.a00NumberReservationApproved,false);
const original=bytes(successorPath);
const sql=original.toString('utf8');
assert.match(sql,/CREATE OR REPLACE FUNCTION public\.g16_apply_original_partial_return/);
assert.match(sql,/f\.amount_minor=r\.refund_minor/);
assert.match(sql,/ORDER BY CASE WHEN method='EXCHANGE_CREDIT'/);
assert.match(sql,/AGENT6_MANUAL_REFUND_236_DEPENDENCY_MISSING/);
assert.doesNotMatch(sql,/^BEGIN;\s*$/m);
assert.doesNotMatch(sql,/^COMMIT;\s*$/m);
for(const i of previous.registered)assert.equal(sha(bytes(i.path)),i.sha256,'Historical SQL checksum changed '+i.filename);
for(const i of previous.forward){
  const b=bytes(i.sourcePath);
  assert.equal(sha(b),i.sourceSha256,'Earlier source checksum changed '+i.sourcePath);
}
const stem=basename(successorPath,'.sql').replace(/_UNNUMBERED$/,'');
const filename='236_agent6_forward_'+stem+'.sql';
const record={
  order:222,forwardOrder:135,proposedNumber:236,proposedFilename:filename,
  sourcePath:successorPath,sha256:sha(original),gitBlob:gitBlob(original),
  bytes:original.length,sourceSha256:sha(original),
  strippedSourceTransaction:false,sourceKind:'AGENT3_REVIEW_REQUIRED_MANUAL_REFUND_SUCCESSOR',
  admission:'A00_REVIEW_REQUIRED_NOT_ADMITTED'
};
assert(!previous.registered.some(x=>x.filename===filename));
assert(!previous.forward.some(x=>x.proposedNumber===236||x.proposedFilename===filename));
const manifest={...previous,
  schemaVersion:1,
  baseSha:'005b9e16ab17ae34946c086d095d519479102acb',
  reviewDate:'2026-11-26',
  reviewStatus:'AGENT3_FINANCE_OWNER_REVIEW_AND_A00_ADMISSION_REQUIRED',
  targetRange:{first:102,last:236},
  derivedFrom:basePath,
  addedSuccessor:{proposedNumber:236,after:235,reason:'Fix final manual paid partial-return refund selection after funded cash guard',sourcePath:successorPath},
  registered:previous.registered,
  forward:[...previous.forward,record],
  decision:'ADMISSION_HOLD',productionSqlAuthorized:false,
  a00NumberReservationApproved:false,
  instructions:'Proposal only. Preserve 87 original checksums and all 134 earlier proposed forward hashes. Agent3 owns Finance semantic approval, A00 alone can reserve/admit/deploy.'
};
assert.equal(manifest.forward.length,135);
assert.equal(manifest.forward.at(-1).proposedNumber,236);
assert.equal(new Set(manifest.forward.map(x=>x.proposedFilename)).size,135);
assert.equal(manifest.forward.every((x,i)=>x.proposedNumber===102+i&&x.forwardOrder===i+1),true);
const output=JSON.stringify(manifest,null,2)+'\n';
if(process.argv.includes('--build'))writeFileSync(join(root,outputPath),output);
else if(existsSync(join(root,outputPath)))
  assert.equal(bytes(outputPath).toString('utf8'),output,'222 manifest changed without regenerated source');
else throw Error('222 manifest missing; run --build in a disposable QA checkout');
const arg=process.argv.find(s=>s.startsWith('--stage='));
if(arg){
 const dir=resolve(arg.slice('--stage='.length));
 assert.ok(dir.startsWith('/tmp/ozzyl-agent6-'),'Stage outside owned QA path denied');
 const command=spawnSync(process.execPath,['scripts/agent6-final-migration-package.mjs','--stage='+dir],
   {cwd:root,env:{...process.env,NODE_ENV:'test'},encoding:'utf8',timeout:30000});
 assert.equal(command.status,0,command.stderr||command.stdout);
 const current=JSON.parse(readFileSync(join(dir,'ordered-manifest.json'),'utf8'));
 assert.equal(current.forward.length,134);
 for(const x of current.registered)assert.equal(x.sha256,previous.registered[x.order-1].sha256);
 for(let i=0;i<134;i++)assert.equal(current.forward[i].sha256,previous.forward[i].sha256);
 writeFileSync(join(dir,'sql',filename),original);
 writeFileSync(join(dir,'ordered-manifest.json'),output);
 console.log('AGENT6_222_DISPOSABLE_STAGE_ONLY '+JSON.stringify({dir,sqlFiles:222,newNumber:236,admission:'HOLD'}));
}
console.log('AGENT6_222_FINANCE_SUCCESSOR_MANIFEST_PASS '+JSON.stringify({
 original:87,oldForward:134,newForward:135,total:222,
 predecessorStep:235,successorStep:236,successorSha256:record.sha256,
 admission:'HOLD',productionSqlAuthorized:false
}));
