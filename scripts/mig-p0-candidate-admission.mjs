/**
 * Source-only migration admission inventory for A00. Never connects to a DB,
 * writes SQL, allocates migration numbers or authorizes a migration.
 */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parseManifest} from './a00-audit-electronics-mus-namespace.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const git=(...args)=>execFileSync('git',args,{maxBuffer:10*1024*1024});
const show=(ref,path)=>git('show',ref+':'+path);
const pin=ref=>git('rev-parse','--verify',ref+'^{commit}').toString().trim();
const source='29e1e96e399acfbd005eda6eb8609e09a2311cf0';
const priorSource='d5d7f9877225d3e5e91293ba881141ecf6aad9ee';
const pendingA='84036822cc6f80c303fa208ccceafbe1ebd4a688';
const combinedManifestPath='docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json';
const historical='bf792fff7ca4bcc079bc652b1770ef7f2d347340';
const legacy='4239a025faa9e9e6818e90a3f25969558723cbcf';
export const candidateOrder=[
 ['102_g10_non_cash_exchange_allocation.sql',[]],
 ['103_g10_physical_cash_split_evidence.sql',['102_g10_non_cash_exchange_allocation.sql']],
 ['g16_location_runtime_UNNUMBERED.sql',[]],
 ['g16_active_immediate_sale_UNNUMBERED.sql',['g16_location_runtime_UNNUMBERED.sql']],
 ['g16_finance_origin_guard_UNNUMBERED.sql',['g16_location_runtime_UNNUMBERED.sql','g16_active_immediate_sale_UNNUMBERED.sql']],
 ['g16_tracked_order_UNNUMBERED.sql',['g16_finance_origin_guard_UNNUMBERED.sql']],
 ['g16_original_grn_UNNUMBERED.sql',['g16_active_immediate_sale_UNNUMBERED.sql']],
 ['g16_opening_certification_UNNUMBERED.sql',['g16_location_runtime_UNNUMBERED.sql']],
 ['serial_p0_physical_membership_UNNUMBERED.sql',['g16_original_grn_UNNUMBERED.sql','g16_active_immediate_sale_UNNUMBERED.sql']],
 ['a00_mus_serial_piece_counts_UNNUMBERED.sql',['serial_p0_physical_membership_UNNUMBERED.sql']],
 ['serial_p0_original_loose_grn_UNNUMBERED.sql',['g16_original_grn_UNNUMBERED.sql','serial_p0_physical_membership_UNNUMBERED.sql','g16_finance_origin_guard_UNNUMBERED.sql']],
 ['serial_p0_original_sealed_grn_UNNUMBERED.sql',['serial_p0_original_loose_grn_UNNUMBERED.sql']],
 ['serial_p0_pack_operations_UNNUMBERED.sql',['serial_p0_original_sealed_grn_UNNUMBERED.sql']],
 ['serial_p0_g16_loose_sale_UNNUMBERED.sql',['serial_p0_original_loose_grn_UNNUMBERED.sql','g16_tracked_order_UNNUMBERED.sql']],
 ['g16_certified_opening_activation_UNNUMBERED.sql',['g16_opening_certification_UNNUMBERED.sql','serial_p0_g16_loose_sale_UNNUMBERED.sql']],
 ['g16_original_supplier_return_UNNUMBERED.sql',['g16_original_grn_UNNUMBERED.sql','g16_finance_origin_guard_UNNUMBERED.sql']],
 ['g16_original_cycle_count_UNNUMBERED.sql',['g16_tracked_order_UNNUMBERED.sql','g16_original_supplier_return_UNNUMBERED.sql']],
 ['g16_paid_unhanded_return_UNNUMBERED.sql',['g16_tracked_order_UNNUMBERED.sql','g16_finance_origin_guard_UNNUMBERED.sql']],
 ['g16_cash_shift_handover_UNNUMBERED.sql',['g16_location_runtime_UNNUMBERED.sql','g16_finance_origin_guard_UNNUMBERED.sql']],
 ['g16_count_trigger_acl_UNNUMBERED.sql',['g16_original_cycle_count_UNNUMBERED.sql']],
 ['g16_original_full_tracked_return_UNNUMBERED.sql',['g16_paid_unhanded_return_UNNUMBERED.sql']],
 ['serial_p0_g16_exact_transfer_UNNUMBERED.sql',['serial_p0_g16_loose_sale_UNNUMBERED.sql','serial_p0_pack_operations_UNNUMBERED.sql']],
 ['g16_original_shift_authority_UNNUMBERED.sql',['g16_cash_shift_handover_UNNUMBERED.sql']]
];
export function prepareAtomic103(bytes){
  const sql=bytes.toString('utf8');
  // This is a narrowly pinned derivative, not a generic SQL parser. Do not
  // normalize any future file or apply the derivative automatically.
  assert.equal(sha(bytes),'1e35d976c1379519cdb36a88bd56009572d07339253d3ac4f7b310ba5f662a96');
  assert.equal((sql.match(/^BEGIN;$/gm)||[]).length,1);
  assert.equal((sql.match(/^COMMIT;$/gm)||[]).length,1);
  return Buffer.from(sql.replace(/^BEGIN;\n/m,'').replace(/^COMMIT;\n/m,''));
}
export function inspectAdmission(){
  const base=pin(source),main=pin(historical),old=pin(legacy);
  const manifest=ref=>parseManifest(show(ref,'src/migration-manifest.ts').toString());
  const files=manifest(base),historic=manifest(main),alternate=manifest(old);
  assert.equal(files.length,87);assert.equal(historic.length,72);
  assert.equal(new Set(files.map(f=>f.slice(0,3))).size,87);
  assert.deepEqual(files.slice(0,72),historic);
  const registered=files.map((filename,i)=>{
    const bytes=show(base,'sql/'+filename),digest=sha(bytes);
    assert.equal(digest,sha(show(priorSource,'sql/'+filename)),filename+' registered drift since prior QA');
    if(i<72) assert.equal(digest,sha(show(main,'sql/'+filename)),filename+' historical drift');
    return {filename,sha256:digest,bytes:bytes.length};
  });
  const legacyCollisions=alternate.slice(72).map((filename,i)=>{
    const bytes=show(old,'sql/'+filename);
    const proposed=files.find(f=>f.slice(4)===filename.slice(4));
    assert.ok(proposed);
    const canonical=show(base,'sql/'+proposed);
    return {filename,sha256:sha(bytes),collisionWith:files.find(f=>f.slice(0,3)===filename.slice(0,3)),
      proposed,proposedSha256:sha(canonical),byteEqual:bytes.equals(canonical)};
  });
  assert.equal(legacyCollisions.length,6);
  const combined=JSON.parse(show(base,combinedManifestPath));
  assert.equal(combined.status,'QA_ONLY_NOT_ADMITTED');
  assert.deepEqual(combined.candidates.map(x=>x.path),candidateOrder.slice(2).map(([f])=>'sql/candidates/'+f));
  for(const [i,x] of combined.candidates.entries()){
    assert.equal(x.order,i+1);
    assert.equal(x.admission,'NOT_ADMITTED');
    assert.equal(sha(show(base,x.path)),x.sha256,x.path+' combined hash mismatch');
  }
  const agentRefs={
    A:'2a93850669e1eb4375af2e69577d9096d5a08347',
    B:'8f19b32fda4dc792fad43be90f3886c7c7073f1d',
    C:'cf36e1b692fd417d310784158f67ec89f74e4d29',
    D:'ba8f3fa0be4670ef81e23d1c79d2fadc2478bb4d'
  };
  for(const ref of Object.values(agentRefs))git('merge-base','--is-ancestor',ref,base);
  const seen=new Set();
  const candidates=candidateOrder.map(([filename,deps])=>{
    for(const dep of deps)assert.ok(seen.has(dep),filename+' dependency '+dep);
    assert.ok(!seen.has(filename));seen.add(filename);
    assert.ok(!files.includes(filename),'unexpected admission '+filename);
    const bytes=show(base,'sql/candidates/'+filename);
    const out={filename,sha256:sha(bytes),bytes:bytes.length,dependsOn:deps,
      // exact line-level wrapper detection only (not a proof of SQL safety)
      explicitTransactionBoundary:/^(?:BEGIN|COMMIT|ROLLBACK);$/m.test(bytes.toString()),admitted:false};
    if(filename.startsWith('103_')){
      const atomic=prepareAtomic103(bytes);
      out.atomicDerivative={sha256:sha(atomic),bytes:atomic.length,change:'remove only standalone BEGIN and COMMIT lines',approved:false};
    }
    return out;
  });
  const previous=JSON.parse(show(base,'docs/coordination/tasks/MIG-P0-A00-D5D7F987-MANIFEST-CANDIDATE-20261121.json'));
  for(const [i,item] of previous.candidates.entries()){
    assert.equal(candidates[i].filename,item.filename);
    assert.equal(candidates[i].sha256,item.sha256,item.filename+' prior candidate drift');
  }
  // Pending A is deliberately separate: two replacement functions overlap B.
  const pendingFiles=[
    ['serial_p0_sealed_invoice_groups_UNNUMBERED.sql','454fe55b81c1c1f6fc3185ff248c60888bdbf67a078c36f600faedc41852ad0a'],
    ['serial_p0_sealed_sale_custody_UNNUMBERED.sql','203c5c57fbaaf4706dae44bcd2e302b20f75df4cd47979ba3d095092b337d315']
  ].map(([filename,hash])=>{
    const bytes=show(pendingA,'sql/candidates/'+filename);
    assert.equal(sha(bytes),hash);
    assert.ok(!seen.has(filename));
    return {filename,sha256:hash,bytes:bytes.length,admitted:false};
  });
  const replacements=sql=>new Set([...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m=>m[1]));
  const a=replacements(show(pendingA,'sql/candidates/'+pendingFiles[1].filename).toString());
  const b=replacements(show(base,'sql/candidates/serial_p0_g16_exact_transfer_UNNUMBERED.sql').toString());
  const shared=[...a].filter(name=>b.has(name)).sort();
  assert.deepEqual(shared,['g16_serial_unit_custody_guard','g16_serial_verify_location_event']);
  const pendingAgentA={source:pendingA,candidates:pendingFiles,overlappingFunctionReplacements:shared,
    decision:'HOLD_RECONCILE_WITH_B_AND_A00',reason:'Applying either stale replacement last can discard the other custody invariant; joint forward-only overlay required.'};
  return {decision:'HOLD',source:base,main:main,historicalSource:old,
    priorSource,unchangedCandidateCount:previous.candidates.length,newCandidateCount:candidates.length-previous.candidates.length,
    registered,legacyCollisions,candidates,agentRefs,pendingAgentA,combinedManifestSource:combined.sourceSha,
    unresolved:['all installation register and authorized ledgers','legacy branch additive bridge','G10 atomic derivative owner approval','final agent candidate hashes and security signoff','populated final-candidate business parity'],
    databaseAccess:'NONE',manifestChanged:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const report=inspectAdmission();
  console.log(JSON.stringify(report,null,2));
  if(process.argv.includes('--strict')) process.exitCode=2;
}
