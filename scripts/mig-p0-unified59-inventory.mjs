/** Pinned owner extensions to the unified 56 A00 sequence. QA only. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {unified54} from './mig-p0-unified54-inventory.mjs';
import {pendingBytes} from './mig-p0-pending-agent-batches.mjs';
const B='1151ea1aefca1e1ecb42099dea5c7473f0aa5380',D='a3610e7ac52436560c214528e8ef9138edd98085',F='06f8ff9663e148dd8f26bef307c1cf98f3152f42',C='fabd640ab02eb874af86210f941a990692635cd7';
const show=(r,p)=>execFileSync('git',['show',r+':'+p],{maxBuffer:20*1024*1024});
export function unified59(){
 const prev=unified54(), base=prev.unified, m=JSON.parse(show(B,'docs/coordination/tasks/AGENT-B-WARRANTY-58-QA-MANIFEST-20261121.json'));
 assert.equal(m.candidates.length,58);
 assert.deepEqual(m.candidates.slice(0,56).map(x=>[x.path.split('/').at(-1),x.sha256]),base.slice(2).map(x=>[x.filename,x.sha256]));
 const expected=['5f072efd48a86a21e3aea867b9861d2172a67619de7fa0b6c01a196f8137c63b','dc3e1ab61234cd81fcc01a92a639f3ae4db1823047a6468c418c537758c7b7dd'];
 const warranty=m.candidates.slice(56).map((x,i)=>{assert.equal(x.order,57+i);assert.equal(x.admission,'NOT_ADMITTED');assert.equal(x.sha256,expected[i]);return {source:B,filename:x.path.split('/').at(-1),sha256:x.sha256,admitted:false};});
 const procurement={source:D,filename:'g16_historical_procurement_proof_read_UNNUMBERED.sql',sha256:'0ae083a8e599b6573f341a33ba6d4755f0ecdbd97c2bb791d886bbf4b0b34897',admitted:false};
 const appended=[...warranty,procurement];
 for(const x of appended)assert.doesNotMatch(pendingBytes(x).toString(),/^(BEGIN|COMMIT|ROLLBACK);$/m);
 assert.doesNotMatch(pendingBytes(procurement).toString(),/CREATE (OR REPLACE )?FUNCTION|GRANT (INSERT|UPDATE|DELETE|ALL)/i);
 const sequence=[...base,...appended];assert.equal(new Set(sequence.map(x=>x.filename)).size,61);
 const next='4bb0c49ccb07d9a1bf2bcb90937f04f18dd6c5e6';
 const nextManifest=JSON.parse(show(next,'docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json'));
 assert.equal(nextManifest.candidates.length,57);
 assert.deepEqual(nextManifest.candidates.slice(0,56).map(x=>[x.path.split('/').at(-1),x.sha256]),base.slice(2).map(x=>[x.filename,x.sha256]));
 const release={source:next,filename:'a00_pack_inspected_release_custody_UNNUMBERED.sql',sha256:'88e14458776ba47191d0b26067d65a9561d07ed60f323df8eee8fdcf6bc0032e',admitted:false};
 assert.deepEqual(nextManifest.candidates[56],{order:57,path:'sql/candidates/'+release.filename,sha256:release.sha256,admission:'NOT_ADMITTED'});
 pendingBytes(release);
 const extended=[...base,release,...appended];assert.equal(new Set(extended.map(x=>x.filename)).size,62);
 const historicalF=show('5a46482936c00e71fb2fa162cc7f9567825aad27','docs/coordination/tasks/AGENT-F-SHIFT-ORIGIN-SEC-P0-20261121.md').toString();
 assert.ok(historicalF.includes('d5d7f9877225d3e5e91293ba881141ecf6aad9ee'));
 const fReport='docs/coordination/tasks/AGENT-F-INDEPENDENT-56-CANDIDATE-20261121.md', cReport='docs/coordination/tasks/FIN-P0-G16-AGENT-C-CASH-RACE-COHORT-20261121.md';
 assert.ok(show(F,fReport).toString().includes(prev.unifiedSource));
 assert.ok(show(F,fReport).toString().includes('final release HOLD'));
 assert.ok(show(C,cReport).toString().includes('19/19'));
 return {decision:'HOLD',source:prev.unifiedSource,B,D,F,C,registered:87,sequence,appended,next,release,extended,historicalF:{source:'5a46482936c00e71fb2fa162cc7f9567825aad27',scope:'older d5d7f987; subsequently denied in independent 56 scope, not evidence of a new current bypass'},independent:{report:fReport,scope:'56 candidate delta, scoped PASS, no final approval'},finance:{report:cReport,scope:'19/19 reported HTTP groups, ACTIVE exchange HOLD'},note:'59 A00/owner candidates + two G10 QA-only entries. Pending B and D not integrated by A00; no final admission.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(unified59(),null,2));
