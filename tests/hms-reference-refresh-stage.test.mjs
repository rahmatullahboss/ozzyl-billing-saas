import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {stageHmsReferenceRefresh as stage} from '../src/pharmacy/hms-reference-refresh-stage.mjs';
import {parseMedicinePriceCsv} from '../src/pharmacy/price-refresh-csv.mjs';
const raw=(id,price='10.00',more={})=>({id,brand_name:'Example',generic_name:'Generic',strength:'500 mg',form:'Tablet',company_name:'Company',pack_size:'10 tablets',price,...more});
const stored=(id,price='1000',more={})=>({source:'HMS',source_key:String(id),brand_name:'Example',generic_name:'Generic',strength:'500 mg',dosage_form:'Tablet',manufacturer:'Company',pack_size:'10 tablets',mrp_minor:price,...more});
const bytes=rows=>Buffer.from(rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
const approved=(b,n)=>({expectedRows:n,approvedSha256:createHash('sha256').update(b).digest('hex')});
const run=(rows,current)=>{const b=bytes(rows);return stage(b,current,approved(b,rows.length));};
test('isolates price changes, unknown prices, new identities, missing upstream and identity drift',()=>{
 const current=[stored(1),stored(2),stored(3),stored(4),stored(5),stored(7),stored(8)];
 const result=run([raw(1,'12.00'),raw(2),raw(3,null),raw(4,'0'),raw(5,'12',{pack_size:'20 tablets'}),raw(6,'11'),raw(8,'12')],current);
 assert.deepEqual(result.manifest.counts,{newIdentity:1,identityDrift:1,missingUpstream:1,missingOrZeroPrice:2,unchanged:1,changedPrice:2});
 assert.equal(result.manifest.applied,false);assert.equal(result.manifest.publicationAuthorized,false);
 const changes=result.files.find(f=>f.name.endsWith('.csv'));
 assert.deepEqual(parseMedicinePriceCsv(changes.content).map(r=>[r.source_key,r.mrp_minor]),[['1','1200'],['8','1200']]);
 assert.ok(changes.previewSha256);
 assert.equal(JSON.parse(result.files.find(f=>f.name.startsWith('new-identities')).content).price,'11.00');
 assert.equal(current[0].mrp_minor,'1000');
 assert.match(result.files.find(f=>f.name.startsWith('manual')).content,/MISSING_UPSTREAM_NO_DELETE/);
});
test('reject hash mismatch, count mismatch, duplicate IDs and extra clinical fields',()=>{
 const b=bytes([raw(1)]);
 assert.throws(()=>stage(b,[],{...approved(b,1),approvedSha256:'0'.repeat(64)}),/APPROVAL_MISMATCH/);
 assert.throws(()=>stage(b,[],approved(b,2)),/COUNT_MISMATCH/);
 assert.throws(()=>run([raw(1),raw('1')],[]),/DUPLICATE_KEY/);
 assert.throws(()=>run([raw(1,'10',{patient_id:'x'})],[]),/INVALID_ROW/);
});
test('reject invalid prices, UTF-8 and current catalog duplicates',()=>{
 assert.throws(()=>run([raw(1,'10.001')],[]),/INVALID_ROW/);
 assert.throws(()=>run([raw(1)],[stored(1),stored(1)]),/INVALID_CURRENT_CATALOG_ROW/);
 const b=Buffer.from([0xff,0xfe,0x00]);
 assert.throws(()=>stage(b,[],approved(b,1)));
});
test('unchanged snapshot does not generate price files or authorize writes',()=>{
 const r=run([raw(1)],[stored(1)]);
 assert.equal(r.manifest.counts.unchanged,1);assert.deepEqual(r.files,[]);
});
test('CSV chunks respect row and byte limits, exact minor price and stable ordering',()=>{
 const incoming=Array.from({length:5002},(_,i)=>raw(i+1,'12.30'));
 const current=incoming.map(r=>stored(r.id));
 const r=run(incoming,current);
 assert.equal(r.files.filter(f=>f.name.endsWith('.csv')).length,2);
 assert.equal(r.manifest.counts.changedPrice,5002);
 for(const f of r.files){assert.ok(f.rows<=5000);assert.ok(Buffer.byteLength(f.content)<=900000);assert.equal(f.sha256,createHash('sha256').update(f.content).digest('hex'));}
 const reversed=run([...incoming].reverse(),[...current].reverse());
 assert.deepEqual(r.files,reversed.files);
});
test('formula-like CSV source values fail closed',()=>{
 assert.throws(()=>run([raw(1,'12',{brand_name:'=example'})],[stored(1,'1000',{brand_name:'=example'})]),/PRICE_CSV_FORMULA/);
});
