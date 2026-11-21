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
const source='1a2ee720753e27a2ef364765137f3af497cf0674';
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
 ['g16_original_cycle_count_UNNUMBERED.sql',['g16_tracked_order_UNNUMBERED.sql','g16_original_supplier_return_UNNUMBERED.sql']]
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
    A:'80dae369bfde12d774360dd778c5ca33bbe6ceb0',
    B:'cf52bde94d4252f8aeabcd17b36ed01d17b3b585',
    C:'276442beb95c6091afbbfbe2d141eb1f34988619',
    D:'dca007a2d92b45c7af955b7dc7129e8dbb23f6db'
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
  return {decision:'HOLD',source:base,main:main,historicalSource:old,
    registered,legacyCollisions,candidates,agentRefs,combinedManifestSource:combined.sourceSha,
    unresolved:['all installation register and authorized ledgers','legacy branch additive bridge','G10 atomic derivative owner approval','final agent candidate hashes and security signoff','populated final-candidate business parity'],
    databaseAccess:'NONE',manifestChanged:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const report=inspectAdmission();
  console.log(JSON.stringify(report,null,2));
  if(process.argv.includes('--strict')) process.exitCode=2;
}
