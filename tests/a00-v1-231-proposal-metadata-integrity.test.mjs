import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {validate231Proposal} from '../scripts/a00-v1-231-reconcile-installations-offline.mjs';

const root=resolve(new URL('..',import.meta.url).pathname);
const manifest=JSON.parse(readFileSync(join(root,'docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json'),'utf8'));
const readSource=path=>readFileSync(join(root,path));
function rejectFor(label,mutate,code){
 const changed=structuredClone(manifest);mutate(changed);
 const issues=validate231Proposal(changed,readSource);
 assert.ok(issues.some(x=>x.code===code),label+': '+JSON.stringify(issues.slice(0,3)));
}
test('actual immutable 87 + review-only 144 proposal metadata is consistent',()=>{
 assert.deepEqual(validate231Proposal(manifest,readSource),[]);
});
test('proposed staged sha256 drift is blocked even if sourceSha256 remains valid',()=>{
 rejectFor('staged sha256 mismatch',m=>{m.forward[0].sha256='f'.repeat(64);},'FINAL_231_STAGED_HASH_MISMATCH');
});
test('source byte and git blob drift are both blocked',()=>{
 rejectFor('bytes',m=>{m.forward[0].bytes++;},'FINAL_231_SOURCE_SIZE_MISMATCH');
 rejectFor('git blob',m=>{m.forward[0].gitBlob='f'.repeat(40);},'FINAL_231_SOURCE_GIT_BLOB_MISMATCH');
});
test('proposed order and admission are checked independently of sequence filename',()=>{
 rejectFor('global order',m=>{m.forward[0].order=231;},'FINAL_231_SOURCE_IDENTITY_INVALID');
 rejectFor('early admitted',m=>{m.forward[0].admission='APPROVED';},'FINAL_231_SOURCE_ADMISSION_INVALID');
 rejectFor('last reviewed admission',m=>{m.forward.at(-1).admission='APPROVED';},'FINAL_231_SOURCE_ADMISSION_INVALID');
});
test('historical registered bytes, path and review marker must not drift',()=>{
 rejectFor('historic bytes',m=>{m.registered[0].bytes++;},'FINAL_231_SOURCE_SIZE_MISMATCH');
 rejectFor('historic marker',m=>{m.registered[0].registered=false;},'FINAL_231_SOURCE_IDENTITY_INVALID');
 rejectFor('historic path',m=>{m.registered[0].path='sql/../sql/001_init.sql';},'FINAL_231_SOURCE_IDENTITY_INVALID');
});
test('source transformation flag may not mislabel direct staged SQL',()=>{
 rejectFor('stripped flag',m=>{m.forward[0].strippedSourceTransaction=true;},'FINAL_231_STAGED_HASH_MISMATCH');
});
test('transaction-stripped derived SQL must retain its exact staged hash and transformation flag',()=>{
 const i=manifest.forward.findIndex(x=>x.strippedSourceTransaction===true);
 assert.ok(i>=0,'Expected a derived transaction-stripped forward source');
 rejectFor('derived sha',m=>{m.forward[i].sha256='f'.repeat(64);},'FINAL_231_STAGED_HASH_MISMATCH');
 rejectFor('derived falsely marked direct',m=>{m.forward[i].strippedSourceTransaction=false;},'FINAL_231_STAGED_HASH_MISMATCH');
});
test('different proposed numbers cannot repeat an already staged SQL source',()=>{
 rejectFor('repeated source',m=>{
  const first=m.forward[0],second=m.forward[1];
  for(const key of ['sourcePath','sourceSha256','sha256','gitBlob','bytes','strippedSourceTransaction'])
   second[key]=first[key];
 },'FINAL_231_DUPLICATE_SOURCE_PATH');
});
test('different source paths cannot carry the same staged SQL bytes',()=>{
 const changed=structuredClone(manifest);
 const first=changed.forward[0],second=changed.forward[1],secondPath=second.sourcePath;
 for(const key of ['sourceSha256','sha256','gitBlob','bytes','strippedSourceTransaction'])second[key]=first[key];
 const issues=validate231Proposal(changed,path=>readSource(path===secondPath?first.sourcePath:path));
 assert.ok(issues.some(x=>x.code==='FINAL_231_DUPLICATE_STAGED_SQL'),JSON.stringify(issues.slice(0,3)));
});
test('hash format and source identity are constrained before any production admission',()=>{
 rejectFor('sha format',m=>{m.forward[0].sha256='not-a-sha';},'FINAL_231_SOURCE_IDENTITY_INVALID');
 rejectFor('blob format',m=>{m.forward[0].gitBlob='not-a-blob';},'FINAL_231_SOURCE_IDENTITY_INVALID');
});
