/** Pinned, nonadmitted agent batches. Source-only; never contacts a DB. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {inspectAdmission} from './mig-p0-candidate-admission.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const show=(r,p)=>execFileSync('git',['show',r+':'+p],{maxBuffer:10*1024*1024});
export const heads={
 A:'34920a27ef1c43ac7669d5a16d9a6fb49b6bc5fb',
 B:'a08d338aa13e298923e8bb8bdc70af5ce0c3075f',
 C:'9e0d82288337fc76890eb1cb4fefca0cadbcbaa0',
 D:'c004629b940594b4e8719b874c442233c7dcdfd5',
 F:'4d11779b440be3777f96244e10df535e81d69345'
};
const inputs={
 B:[
 ['serial_p0_g16_exact_full_return_UNNUMBERED.sql','c382e350e691b620da5e393291ae48f0e28f8c39950191db33fbefd97a771f97',['serial_p0_g16_exact_transfer_UNNUMBERED.sql','g16_original_full_tracked_return_UNNUMBERED.sql']],
 ['serial_p0_g16_exact_supplier_return_UNNUMBERED.sql','e13c2c8f62678403c88fe5483d394136c5c4e57673f344e3f3ab75801ddc82eb',['serial_p0_g16_exact_full_return_UNNUMBERED.sql']],
 ['serial_p0_g16_quarantine_release_UNNUMBERED.sql','3041cea04ed1ee617f84e6fe8140b731101fffad0cd6fd0dcc695e7972a16bab',['serial_p0_g16_exact_supplier_return_UNNUMBERED.sql']]],
 C:[['g16_original_supplier_cash_settlement_UNNUMBERED.sql','a90723b57014dddcc894f4dbee8a9e0afce3a292b2bcb3ca7e4893b9c215ce64',['g16_original_shift_authority_UNNUMBERED.sql']]],
 D:[['g16_pcs_quarantine_UNNUMBERED.sql','0df2885c826dbdbc1bbe376d36b30f7956f32b44d9691331967ec1adf7c5b1e0',['g16_original_cycle_count_UNNUMBERED.sql','serial_p0_g16_exact_transfer_UNNUMBERED.sql']]]
};
export function pendingBytes(item){
 const b=show(item.source,'sql/candidates/'+item.filename);
 assert.equal(sha(b),item.sha256,item.filename+' source hash drift');
 return b;
}
export function inspectPending(){
 const baseline=inspectAdmission();
 const a=JSON.parse(show(heads.A,'docs/coordination/tasks/AGENT-A-SEALED-COMBINED-MANIFEST-20261121.json'));
 assert.equal(a.status,'QA_ONLY_NOT_ADMITTED');
 assert.ok(baseline.source.startsWith(a.baseA00));
 assert.equal(a.prerequisiteCandidates,21);
 const excluded=a.excludedSuperseded.split('/').at(-1);
 assert.equal(excluded,'serial_p0_sealed_sale_custody_UNNUMBERED.sql');
 const superseded={filename:excluded,source:heads.A,sha256:sha(show(heads.A,a.excludedSuperseded)),admitted:false};
 assert.equal(superseded.sha256,'203c5c57fbaaf4706dae44bcd2e302b20f75df4cd47979ba3d095092b337d315');
 const aDeps=['serial_p0_g16_exact_transfer_UNNUMBERED.sql',...a.candidates.map(x=>x.path.split('/').at(-1))];
 const A=a.candidates.map((x,i)=>{
  assert.equal(x.order,22+i);assert.equal(x.admission,'NOT_ADMITTED');
  return [aDeps[i+1],x.sha256,[aDeps[i]]];
 });
 const map=(agent,arr)=>arr.map(([filename,sha256,dependsOn])=>{
  const item={agent,source:heads[agent],filename,sha256,dependsOn,admitted:false};
  const bytes=pendingBytes(item);
  assert.doesNotMatch(bytes.toString(),/^(BEGIN|COMMIT|ROLLBACK);$/m);
  return {...item,bytes:bytes.length,replacements:[...bytes.toString().matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m=>m[1])};
 });
 const items=[...map('A',A),...map('B',inputs.B),...map('C',inputs.C),...map('D',inputs.D)];
 assert.equal(items.length,10);
 const aFunctions=new Set(items.filter(i=>i.agent==='A').flatMap(i=>i.replacements));
 const bFunctions=new Set(items.filter(i=>i.agent==='B').flatMap(i=>i.replacements));
 const overlap=[...aFunctions].filter(x=>bFunctions.has(x)).sort();
 assert.deepEqual(overlap,['g16_restore_original_full_tracked_return','g16_serial_location_event_guard','g16_serial_unit_custody_guard','g16_serial_verify_location_event']);
 const batches={sealed:items.filter(i=>i.agent!=='B'),loose:items.filter(i=>i.agent!=='A')};
 for(const batch of Object.values(batches)){
  const seen=new Set(baseline.candidates.map(x=>x.filename));
  for(const item of batch){
   assert.ok(!seen.has(item.filename)&&item.filename!==excluded);
   for(const dep of item.dependsOn)assert.ok(seen.has(dep),item.filename+' dependency '+dep);
   seen.add(item.filename);
  }
 }
 return {decision:'HOLD',baseline:baseline.source,baselineCandidateCount:baseline.candidates.length,heads,items,superseded,
  overlappingFunctionReplacements:overlap,batches,
  excludedFromCombinedAdmission:true,
  independentSecurityBlocker:'SEC-P0-F-20261121-02: ACTIVE drawer manual adjustment provenance remains untrusted in reviewed 21-candidate schema',
  note:'Two separate QA batches; neither is a release manifest. No stale overlay or conflicting A/B final versions installed together.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(inspectPending(),null,2));
