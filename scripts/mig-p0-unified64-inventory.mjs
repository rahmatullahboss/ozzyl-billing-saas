import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {unified61} from './mig-p0-unified61-inventory.mjs';
import {pendingBytes} from './mig-p0-pending-agent-batches.mjs';
const A='990bfdacd46fef41aa5955f560b6d8b8b55b0ffa', B='15345d5d1b24ef336b30775effbc9828e31c06f1', D='82269a8d7a8ea668b66e36e553d619ae866d5ea8', C='d8d414cefb0fd3cbb90b4b88417e00d2c35433e5';
const show=(r,p)=>execFileSync('git',['show',r+':'+p],{maxBuffer:20*1024*1024});
export function unified64(){
 const old=unified61();
 const additions=[
 {source:A,filename:'agent_a_damaged_pack_nonstock_return_UNNUMBERED.sql',sha256:'42ec36354ac9daef9d932350ea09faa5bc5adfd2399389421608e784d828a1e9',admitted:false},
 {source:B,filename:'serial_p0_historical_release_metadata_reconciliation_UNNUMBERED.sql',sha256:'d00abb0e6e64a482a567c221869013cdd4dd4e1662e14f5f88d01a4805bb470f',admitted:false},
 {source:D,filename:'g16_historical_cycle_count_proof_read_UNNUMBERED.sql',sha256:'2733cad66753158a17b96066b3d7418c765be8e5de1c40a14940bd2ed6a02608',admitted:false}];
 const a=JSON.parse(show(A,'docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json'));
 const b=JSON.parse(show(B,'docs/coordination/tasks/AGENT-B-SERIAL-60-QA-MANIFEST-20261121.json'));
 const base=JSON.parse(show(old.source,'docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json'));
 assert.deepEqual(a.candidates.slice(0,57),base.candidates);assert.deepEqual(b.candidates.slice(0,57),base.candidates);
 assert.equal(a.candidates.at(-1).sha256,additions[0].sha256);assert.equal(b.candidates.at(-1).sha256,additions[1].sha256);
 assert.equal(a.candidates.length,58);assert.equal(b.candidates.length,60);
 for(const x of additions)assert.doesNotMatch(pendingBytes(x).toString(),/^(BEGIN|COMMIT|ROLLBACK);$/m);
 const names=x=>[...pendingBytes(x).toString().matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m=>m[1]);
 assert.deepEqual(names(additions[0]).filter(n=>names(additions[1]).includes(n)),[]);
 assert.match(pendingBytes(additions[2]).toString(),/GRANT SELECT\([\s\S]+ON public.inventory_cycle_counts TO ozzyl_g16_executor;/);
 assert.doesNotMatch(pendingBytes(additions[2]).toString(),/GRANT (UPDATE|INSERT|DELETE|ALL)|CREATE FUNCTION/i);
 const sequence=[...old.sequence,...additions];assert.equal(new Set(sequence.map(x=>x.filename)).size,66);
 return {decision:'HOLD',source:old.source,registered:87,A,B,D,C,F:old.F,sequence,additions,note:'57 canonical + seven unadmitted owner proposal SQL + G10 QA pair. No joint runtime approval; exact alternate historical lineage tested separately.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(unified64(),null,2));
