/** A00-only evidence compiler, no DB reads/writes or network actions.
 * Validates every isolated batch's exact pinned source and TAP/Playwright count.
 */
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
const PINNED='793b38b99362e08629e9afe7e7357e5c5c49d308';
const dir='/data/pos/a00-039-final-qa-'+PINNED.slice(0,12);
const results={sha:PINNED,origin:'A00 independent isolated PG18 exact-SHA final regression',
   native:{},browser:{},sources:[]};
for(const kind of ['native','browser']){
 const files=readdirSync(dir).filter(x=>new RegExp('^a00-'+kind+'-\\d+-\\d+\\.json$').test(x)).sort();
 const batches=new Map();
 for(const file of files){
  const data=JSON.parse(readFileSync(join(dir,file),'utf8'));
  assert.equal(data.sha,PINNED,'different tested SHA in '+file);
  assert.equal(data.kind,kind);
  assert.equal(data.failed,0);
  for(const entry of data.entries){
   assert.equal(entry.exitCode,0,'failed process '+entry.log);
   assert.equal(entry.summary?.status,'PASS','missing PASS summary');
   assert.equal(entry.summary?.batch,entry.batch);
   assert.ok(!batches.has(entry.batch),'duplicate batch '+entry.batch);
   batches.set(entry.batch,entry);
  }
  results.sources.push(file);
 }
  // Preserve the manifest of the exact product SHA tested: later review-only
  // tests cannot mutate the historical 73-file native evidence set.
  const directory=kind==='native'?'tests':'browser-tests';
  const extension=kind==='native'?'.test.ts':'.spec.ts';
  const pinnedManifest=execFileSync('git',
    ['ls-tree','-r','--name-only',PINNED,directory],{encoding:'utf8'})
    .split(/\r?\n/).filter(name=>name.startsWith(directory+'/')&&
      name.split('/').length===2&&name.endsWith(extension))
    .map(name=>name.slice(directory.length+1)).sort();
  const discovered=pinnedManifest.length;
  const batchCount=Math.ceil(discovered/2);
 assert.equal(batches.size,batchCount,kind+' incomplete isolated matrix');
 const ordered=[...batches].sort((a,b)=>a[0]-b[0]);
 let total=0,pass=0,skip=0;
 for(let i=0;i<ordered.length;i++){
  const [index,entry]=ordered[i];
  assert.equal(index,i+1,'missing batch');
   assert.deepEqual(entry.files,pinnedManifest.slice(i*2,i*2+2),
     'batch file list differs from exact frozen product SHA');
  if(kind==='native'){
   total+=entry.summary.tests;pass+=entry.summary.pass;skip+=entry.summary.skipped;
   assert.equal(entry.summary.fail,0);assert.equal(entry.summary.todo,0);
   assert.equal(entry.summary.pass+entry.summary.skipped,entry.summary.tests);
  }else{
   pass+=entry.summary.casesPassed;skip+=entry.summary.casesSkipped;
   total+=entry.summary.casesPassed+entry.summary.casesSkipped;
  }
 }
 results[kind]={files:discovered,batches:batchCount,total,pass,fail:0,skip,
    completed:true};
}
assert.equal(results.native.files,73);
assert.equal(results.browser.files,44);
assert.equal(results.native.total,300);
assert.equal(results.native.pass,295);
assert.equal(results.native.skip,5);
assert.equal(results.browser.total,81);
assert.equal(results.browser.pass,81);
assert.equal(results.browser.skip,0);
const output='docs/pos-next-agents-20261109/a00-039-final-regression-summary.json';
writeFileSync(output,JSON.stringify(results,null,2)+'\n');
console.log(JSON.stringify({status:'A00_FINAL_EXACT_SHA_MATRIX_VERIFIED',summary:output,
   native:results.native,browser:results.browser}));
