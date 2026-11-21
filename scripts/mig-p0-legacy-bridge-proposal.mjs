/** Synthetic divergent-lineage proof. No production registry or migration numbering. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {inspectAdmission} from './mig-p0-candidate-admission.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const show=(ref,path)=>execFileSync('git',['show',ref+':'+path],{maxBuffer:20*1024*1024});
export function legacyBridgeProposal(){
 const r=inspectAdmission(), mapped=new Set(r.legacyCollisions.map(x=>x.proposed));
 const prefix=r.registered.slice(0,72).map(x=>({...x,source:r.source,sourceFilename:x.filename}));
 const legacy=r.legacyCollisions.map(x=>{
  assert.ok(x.byteEqual);assert.equal(x.sha256,x.proposedSha256);
  assert.equal(sha(show(r.historicalSource,'sql/'+x.filename)),x.sha256);
  return {filename:x.filename,sha256:x.sha256,source:r.historicalSource,sourceFilename:x.filename,equivalentCanonical:x.proposed};
 });
 const missing=r.registered.slice(72).filter(x=>!mapped.has(x.filename));
 assert.equal(missing.length,9);
 const forward=missing.map((x,i)=>({filename:String(800+i)+'_qa_bridge_'+x.filename.slice(4),sha256:x.sha256,source:r.source,sourceFilename:x.filename,admitted:false}));
 const sequence=[...prefix,...legacy,...forward];
 assert.equal(new Set(sequence.map(x=>x.filename.slice(0,3))).size,87);
 assert.equal(new Set(sequence.map(x=>x.filename)).size,87);
 assert.deepEqual(sequence.map(x=>x.sha256).sort(),r.registered.map(x=>x.sha256).sort());
 return {decision:'HOLD',scope:'Synthetic exact 78-entry historical lineage only; private 800-series identifiers NOT production allocations',prefix,legacy,forward,sequence,required:['authorized installed ledger with original immutable rows','reviewed schema and data evidence','operator-approved distinct lineage manifest and permanent unused numbering','A00/F approval and exact final-runtime migration tests']};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(legacyBridgeProposal(),null,2));
