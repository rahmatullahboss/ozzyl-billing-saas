/** Pinned A00 parallel 54-candidate sources, not release admission. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {canonicalExpanded} from './mig-p0-canonical-expanded-inventory.mjs';
import {finalExtensions} from './mig-p0-final-extension-inventory.mjs';
import {pendingBytes} from './mig-p0-pending-agent-batches.mjs';
import {inspectAdmission} from './mig-p0-candidate-admission.mjs';
const refs={opened:'23bfef2df1a879a57d4ef13fa715b757e69e7f57',quarantine:'31ad479cb02d1172e1feb07a45bf2b36f5b074a3'};
const hashes={opened:'8e71c02dcc8e8a321bd30eb84e1842698d09a74799c06aa1c91ef6c30f3b5e3a',quarantine:'b186f0aa8c9218627fcd85783c743c1fc822f0f1d488ff4ff6e405ac9283a618'};
const path='docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json';
const sha=b=>createHash('sha256').update(b).digest('hex');
const show=(r,p)=>execFileSync('git',['show',r+':'+p],{maxBuffer:20*1024*1024});
export function unified54(){
 const old=canonicalExpanded(), ext=finalExtensions(), reg=inspectAdmission().registered;
 const manifests={};
 const variants={};
 for(const [key,source] of Object.entries(refs)){
  const raw=show(source,path);assert.equal(sha(raw),hashes[key]);
  const m=JSON.parse(raw);assert.equal(m.status,'QA_ONLY_NOT_ADMITTED');assert.equal(m.baselineLedgerEntries,87);assert.equal(m.candidates.length,54);
  for(const x of reg)assert.equal(sha(show(source,'sql/'+x.filename)),x.sha256);
  const seen=new Set();
  const items=m.candidates.map((x,i)=>{
   assert.equal(x.order,i+1);assert.equal(x.admission,'NOT_ADMITTED');assert.match(x.path,/^sql\/candidates\/[a-z0-9_]+_UNNUMBERED\.sql$/);
   const filename=x.path.split('/').at(-1);assert.ok(!seen.has(filename)&&!old.excluded.includes(filename));seen.add(filename);
   const item={source,filename,sha256:x.sha256,admitted:false};pendingBytes(item);return item;
  });
  for(const x of [...old.canonical,...old.am,old.bm[1],...ext.common]){
   assert.equal(items.find(y=>y.filename===x.filename)?.sha256,x.sha256,x.filename+' previous source drift');
  }
  assert.ok(!seen.has(old.bm[0].filename)&&!seen.has(ext.nonstock.filename));
  for(const x of old.g10)pendingBytes({...x,source});
  manifests[key]=m;
  variants[key]=[...old.g10.map(x=>({...x,source})),...items];
 }
 assert.deepEqual(manifests.opened.candidates.slice(0,53),manifests.quarantine.candidates.slice(0,53));
 assert.equal(variants.opened.at(-1).filename,'a00_opened_pack_loose_transfer_UNNUMBERED.sql');
 assert.equal(variants.quarantine.at(-1).filename,'a00_sealed_pack_quarantine_UNNUMBERED.sql');
 const replace=item=>new Set([...pendingBytes(item).toString().matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m=>m[1]));
 const a=replace(variants.opened.at(-1)),b=replace(variants.quarantine.at(-1));
 const shared=[...a].filter(n=>b.has(n)).sort();
 const unifiedSource='dae6ea19044584e57c6514b2a9a4890f93f89d2f';
 const unifiedRaw=show(unifiedSource,path);
 assert.equal(sha(unifiedRaw),'9d9c8b7dd0589fa5e7dc3caaeabd9d2b1f67e00fda1d1f513f8be3ca213348ff');
 const united=JSON.parse(unifiedRaw);
 assert.equal(united.status,'QA_ONLY_NOT_ADMITTED');assert.equal(united.baselineLedgerEntries,87);assert.equal(united.candidates.length,56);
 assert.deepEqual(united.candidates.slice(0,54),manifests.opened.candidates);
 assert.deepEqual({...united.candidates[54],order:54},manifests.quarantine.candidates[53]);
 assert.equal(united.candidates[55].path,'sql/candidates/a00_pack_quarantine_opened_loose_compat_UNNUMBERED.sql');
 for(const x of reg)assert.equal(sha(show(unifiedSource,'sql/'+x.filename)),x.sha256);
 const uItems=united.candidates.map((x,i)=>{
  assert.equal(x.order,i+1);assert.equal(x.admission,'NOT_ADMITTED');assert.match(x.path,/^sql\/candidates\/[a-z0-9_]+_UNNUMBERED\.sql$/);
  const item={source:unifiedSource,filename:x.path.split('/').at(-1),sha256:x.sha256,admitted:false};pendingBytes(item);return item;
 });
 const finalReplacements=replace(uItems.at(-1));
 assert.ok(shared.every(n=>finalReplacements.has(n)));
 const unified=[...old.g10.map(x=>({...x,source:unifiedSource})),...uItems];
 for(const x of unified)pendingBytes(x);
 assert.equal(new Set(unified.map(x=>x.filename)).size,58);
 return {decision:'HOLD',unifiedSource,unified,refs,hashes,registered:87,commonA00:53,variants,sharedFinalFunctionReplacements:shared,excluded:[...old.excluded,old.bm[0].filename,ext.nonstock.filename],
 note:'Exact alternative 54-candidate sequences plus G10 atomic derivative only for QA. Parallel branches retained as evidence; unified A00 successor identified and separately rehearsed.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(unified54(),null,2));
