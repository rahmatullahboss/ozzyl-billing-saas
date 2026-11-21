/** Exact canonical sequence and separately pinned pending A/B extensions. QA only. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {inspectAdmission} from './mig-p0-candidate-admission.mjs';
import {inspectPending,pendingBytes} from './mig-p0-pending-agent-batches.mjs';
const source='e845609e6830de98d1ed33ac5bb9bbb88dfd6a43';
const A='667c9ca9260570c2c9354e8d8299ca22208f3114', B='1aa90b8781f483ed446d0e64b825fa960fdcfbc2';
const manifestPath='docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json';
const sha=b=>createHash('sha256').update(b).digest('hex');
const show=(ref,path)=>execFileSync('git',['show',ref+':'+path],{maxBuffer:20*1024*1024});
const manifest=ref=>JSON.parse(show(ref,manifestPath));
const excluded=['serial_p0_sealed_sale_custody_UNNUMBERED.sql','a00_sealed_loose_return_compat_UNNUMBERED.sql','g16_original_manual_drawer_authority_UNNUMBERED.sql'];
export function canonicalExpanded(){
 const prev=inspectAdmission(), older=inspectPending(), m=manifest(source);
 assert.equal(sha(show(source,manifestPath)),'31f8fcd4377595d2f645e9102b2cce0175dc1ab22304594de4bffe0f47289d84');
 assert.equal(m.status,'QA_ONLY_NOT_ADMITTED');assert.equal(m.baselineLedgerEntries,87);assert.equal(m.candidates.length,36);
 const seen=new Set();
 const canonical=m.candidates.map((x,i)=>{
  assert.equal(x.order,i+1);assert.equal(x.admission,'NOT_ADMITTED');assert.match(x.path,/^sql\/candidates\/[a-z0-9_]+_UNNUMBERED\.sql$/);
  const filename=x.path.split('/').at(-1);assert.ok(!seen.has(filename)&&!excluded.includes(filename));seen.add(filename);
  const item={source,filename,sha256:x.sha256,admitted:false};pendingBytes(item);
  return item;
 });
 for(const x of [...prev.candidates.slice(2),...older.items]){
  assert.equal(canonical.find(y=>y.filename===x.filename)?.sha256,x.sha256,x.filename+' prior candidate drift');
 }
 for(const x of prev.registered)assert.equal(sha(show(source,'sql/'+x.filename)),x.sha256,x.filename+' registered drift');
 const g10=prev.candidates.slice(0,2).map(x=>({...x,source}));
 for(const x of g10)pendingBytes(x);
 const aManifest=manifest(A);
 assert.deepEqual(aManifest.candidates.slice(0,36),m.candidates);
 assert.equal(aManifest.candidates.length,38);
 const am=aManifest.candidates.slice(36).map((x,i)=>{
  assert.equal(x.order,37+i);assert.equal(x.admission,'NOT_ADMITTED');
  const item={source:A,filename:x.path.split('/').at(-1),sha256:x.sha256,admitted:false};pendingBytes(item);return item;
 });
 const bm=[
 ['serial_p0_g16_exact_partial_return_UNNUMBERED.sql','27845e6383668b96a38042c77fa974a42083854c3e626bf9875c894818c8cdff'],
 ['serial_p0_g16_warranty_repair_UNNUMBERED.sql','b43505e4355e63ab9b019dd52aa0c8509adde51530061023a0b5957e8c32a1e5']
 ].map(([filename,sha256])=>{const item={source:B,filename,sha256,admitted:false};pendingBytes(item);return item;});
 const replacements=items=>new Set(items.flatMap(i=>[...pendingBytes(i).toString().matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m=>m[1])));
 const aa=replacements(am),bb=replacements(bm),overlap=[...aa].filter(n=>bb.has(n)).sort();
 assert.deepEqual(overlap,['g16_apply_original_partial_return','g16_serial_location_event_guard','g16_serial_unit_custody_guard','g16_serial_verify_location_event']);
 const variants={canonical:[...g10,...canonical],pack:[...g10,...canonical,...am],repair:[...g10,...canonical,...bm]};
 for(const arr of Object.values(variants)){assert.equal(new Set(arr.map(x=>x.filename)).size,arr.length);assert.ok(arr.every(x=>!excluded.includes(x.filename)&&!x.admitted));}
 return {decision:'HOLD',source,A,B,registered:prev.registered.length,canonicalCandidateCount:36,g10,canonical,am,bm,excluded,overlappingFunctionReplacements:overlap,variants,
  reason:'G10 derivative only QA; pending A/B are alternative unreconciled extensions, not simultaneous admission.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(canonicalExpanded(),null,2));
