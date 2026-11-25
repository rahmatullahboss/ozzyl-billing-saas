/** Agent 6 deterministic forward-only QA/admission package. Never opens a database.
 * Does not mutate historical SQL, the active migration manifest, or production.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join,resolve,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const src=path=>join(root,path);
const parse=path=>JSON.parse(readFileSync(src(path),'utf8'));
const bytes=path=>readFileSync(src(path));
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const original=parse('docs/coordination/tasks/AGENT6-A00-078202FA-MIGRATION-ADMISSION-PACKAGE-20261124.json');
const candidates=parse('docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json');
const overlay=parse('docs/coordination/tasks/A00-WARRANTY-87-110-24-QA-ORDER-20261125.json');
const successorPath='sql/candidates/agent6_g16_post_funding_refund_guard_forward_successor_UNNUMBERED.sql';
const outputPath='docs/coordination/tasks/AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json';
assert.equal(original.registeredHistory.count,87);
assert.equal(original.registeredHistory.files.length,87);
assert.equal(candidates.baselineLedgerEntries,87);
assert.equal(candidates.status,'QA_ONLY_NOT_ADMITTED');
assert.equal(candidates.candidates.length,110);
assert.equal(overlay.entries.length,24);
assert.equal(overlay.uniqueOverlaySources,23);
assert.equal(overlay.productionSqlAuthorized,false);
assert.equal(overlay.decision,'ADMISSION_HOLD');
const strong19=bytes(overlay.entries[18].path).toString('utf8');
assert.ok(strong19.includes('CREATE OR REPLACE FUNCTION public.g16_tracked_refund_allocation_complete_guard()'));
assert.ok(strong19.includes('G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED'));
const successor=Buffer.from(
  '-- AGENT 6 explicit forward successor after original overlay steps 20-22.\n'+
  '-- Restores complete original step-19 refund guard after step-20 issuer replacement.\n'+
  '-- SHA-pinned original 19 remains immutable; this is a separate reviewed migration.\n'+
  '-- QA_ONLY_NOT_ADMITTED: A00 authorizes final numbering and release.\n'+
  'DO $agent6_forward$ BEGIN\n'+
  " IF to_regprocedure('public.g16_original_cash_warranty_source_proof(uuid,uuid,text,uuid,uuid)') IS NULL\n"+
  " OR to_regprocedure('public.g16_post_funded_claim_original_g10_pair(uuid,uuid,uuid,uuid,uuid,text,bigint)') IS NULL\n"+
  " THEN RAISE EXCEPTION 'AGENT6_WARRANTY_REFUND_SUCCESSOR_PREDECESSORS_REQUIRED'; END IF;\n"+
  'END $agent6_forward$;\n'+
  strong19
);
if(existsSync(src(successorPath)))assert.equal(hash(bytes(successorPath)),hash(successor),'reviewed forward successor changed');
else if(process.argv.includes('--build')){writeFileSync(src(successorPath),successor);console.log('FORWARD_SUCCESSOR_CREATED '+successorPath);}
else throw Error('Forward successor missing; run reviewed --build mode');
const registered=original.registeredHistory.files.map((r,i)=>{
 assert.equal(r.ordinal,i+1);
 const b=bytes('sql/'+r.filename);
 assert.equal(hash(b),r.sha256,'original historical checksum mismatch: '+r.filename);
 assert.equal(b.length,r.bytes);
 return {order:i+1,filename:r.filename,path:'sql/'+r.filename,sha256:r.sha256,bytes:r.bytes,registered:true};
});
const ns=new Set(registered.map(x=>Number(x.filename.slice(0,3))));
assert.equal(ns.size,87);
const staged=[],seen=new Set();
function packagedBytes(path,b){
 const sql=b.toString('utf8');
 const begins=(sql.match(/^BEGIN;\s*$/gm)||[]).length;
 const commits=(sql.match(/^COMMIT;\s*$/gm)||[]).length;
 assert.equal(begins,commits,'transaction boundary source mismatch '+path);
 if(!begins)return b;
 assert.equal(begins,1,'unexpected nested transaction source '+path);
 // Canonical src/migrate.ts owns the advisory-locked transaction.
 // Strip ONLY the pinned source's top-level BEGIN/COMMIT from its NEW forward
 // derivative. Original QA candidates remain unmodified with original checksums.
 return Buffer.from(sql.replace(/^BEGIN;\s*\r?\n/m,'').replace(/^COMMIT;\s*(?:\r?\n|$)/m,''));
}
function record(kind,order,path,expectedHash){
 const sourceBytes=path===successorPath?successor:bytes(path);
 assert.equal(hash(sourceBytes),expectedHash,'source checksum mismatch '+path);
 const b=packagedBytes(path,sourceBytes);
 assert.ok(!seen.has(path),'repeated SQL source '+path);
 seen.add(path);
 const ordinal=staged.length+1,number=101+ordinal;
 assert.ok(!ns.has(number),'forward namespace occupied '+number);
 const stem=basename(path,'.sql').replace(/^\d{3}_/,'').replace(/_UNNUMBERED$/,'').toLowerCase().replace(/[^a-z0-9_]/g,'_');
 const filename=String(number).padStart(3,'0')+'_agent6_forward_'+stem+'.sql';
 assert.ok(filename.length<160);
 staged.push({order:87+ordinal,forwardOrder:ordinal,proposedNumber:number,proposedFilename:filename,sourcePath:path,
   sha256:hash(b),gitBlob:blob(b),bytes:b.length,sourceSha256:hash(sourceBytes),
   strippedSourceTransaction:!b.equals(sourceBytes),sourceKind:kind,admission:'A00_REVIEW_REQUIRED_NOT_ADMITTED'});
}
for(const [i,c] of candidates.candidates.entries()){
 assert.equal(c.order,i+1);
 assert.equal(c.admission,'NOT_ADMITTED');
 record('PINNED_110',i+1,c.path,c.sha256);
}
for(const [i,e] of overlay.entries.entries()){
 assert.equal(e.step,i+1);
 assert.equal(e.status,'QA_ONLY_NOT_ADMITTED');
 assert.equal(e.productionNumber,null);
 const originalBytes=bytes(e.path);
 assert.equal(hash(originalBytes),e.sha256);
 assert.equal(blob(originalBytes),e.blob);
 if(e.step===23){
  assert.equal(e.repeatOf,19);
  assert.equal(e.path,overlay.entries[18].path);
  record('EXPLICIT_POST_22_FORWARD_SUCCESSOR',e.step,successorPath,hash(successor));
 }else{
  assert.equal(e.repeatOf,null);
  record('PINNED_24_OVERLAY',e.step,e.path,e.sha256);
 }
}
assert.equal(staged.length,134);
assert.equal(staged.filter(x=>x.sourceKind==='PINNED_110').length,110);
assert.equal(staged.filter(x=>x.sourceKind!=='PINNED_110').length,24);
assert.equal(new Set(staged.map(x=>x.proposedNumber)).size,134);
assert.equal(new Set(staged.map(x=>x.proposedFilename)).size,134);
const full={schemaVersion:1,baseSha:'67a8c3e1a1eb7abcc3d609f804176d29475e7a70',
 reviewDate:'2026-11-25',decision:'ADMISSION_HOLD',productionSqlAuthorized:false,
 a00NumberReservationApproved:false,registeredCount:87,pinnedOriginalCandidates:110,
 distinctOverlaySources:24,originalDistinctOverlaySources:23,
 repeatEliminated:{rehearsalStep:23,wasStep:19,successorPath,successorSha256:hash(successor)},
 targetRange:{first:102,last:235},
 sourceManifests:{registered:'docs/coordination/tasks/AGENT6-A00-078202FA-MIGRATION-ADMISSION-PACKAGE-20261124.json',
 candidates:'docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json',
 overlay:'docs/coordination/tasks/A00-WARRANTY-87-110-24-QA-ORDER-20261125.json'},
 instructions:'Proposal only. Do not add numbered SQL to sql/ or src/migration-manifest.ts before A00 written admission and all installation history reconciliation.',
 registered,forward:staged};
const rendered=JSON.stringify(full,null,2)+'\n';
if(process.argv.includes('--build'))writeFileSync(src(outputPath),rendered);
else if(existsSync(src(outputPath)))assert.equal(readFileSync(src(outputPath),'utf8'),rendered,'manifest was not regenerated');
else throw Error('Package not built. Run node scripts/agent6-final-migration-package.mjs --build');
const stageArg=process.argv.find(x=>x.startsWith('--stage='));
if(stageArg){
 if(process.env.NODE_ENV==='production')throw Error('Production staging denied');
 const dir=resolve(stageArg.slice('--stage='.length));
 assert.ok(dir.startsWith('/tmp/ozzyl-agent6-'),'must stage only to isolated /tmp/ozzyl-agent6-*');
 mkdirSync(join(dir,'sql'),{recursive:true});
 for(const r of registered)writeFileSync(join(dir,'sql',r.filename),bytes(r.path));
 for(const r of staged)writeFileSync(join(dir,'sql',r.proposedFilename),packagedBytes(r.sourcePath,bytes(r.sourcePath)));
 writeFileSync(join(dir,'ordered-manifest.json'),rendered);
 console.log('STAGED_QA_ONLY '+JSON.stringify({dir,sqlFiles:registered.length+staged.length,productionAdmitted:false}));
}
console.log('AGENT6_FINAL_FORWARD_SOURCE_PASS '+JSON.stringify({original:87,pinned:110,
 forward:134,uniqueTotal:221,overlay:24,step23SuccessorSha256:hash(successor),
 proposalRange:'102-235',productionSqlAuthorized:false}));
