import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeSyntheticHmsRightsReview} from './helpers/hms-rights-fixture.mjs';
import {verifyHmsRightsReview} from '../src/pharmacy/hms-source-rights-review.mjs';
import {digestHmsProjectedRow,makeHmsRowProvenancePayload,verifyHmsRowProvenance,
 projectHmsProvenanceRows,readSignedHmsRowProvenanceFile} from '../src/pharmacy/hms-row-provenance.mjs';
const sample=[
 {id:'101',brand_name:'Local QA A',generic_name:'Generic',strength:'500 mg',form:'Tablet',company_name:'Sample Co',pack_size:'10',price:'15.00'},
 {id:'102',brand_name:'Local QA B',generic_name:'Generic',strength:'250 mg',form:'Capsule',company_name:'Sample Co',pack_size:'6',price:'8.75'}
];
const ndjson=rows=>Buffer.from(rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
const hash=buffer=>createHash('sha256').update(buffer).digest('hex');
function fixture(raw=sample,changes={}){
 const bytes=ndjson(raw),digest=hash(bytes);
 const owner=makeSyntheticHmsRightsReview(digest,raw.length,changes);
 const review=verifyHmsRightsReview(Buffer.from(JSON.stringify(owner.manifest)),digest,raw.length,owner.publicKeySpkiBase64);
 const rows=projectHmsProvenanceRows(bytes);
 const signed=owner.signRowProvenance(raw);
 return {owner,review,rows,signed,hash:digest};
}
const run=f=>verifyHmsRowProvenance(Buffer.from(JSON.stringify(f.signed)),f.rows,f.review,f.hash,f.owner.publicKeySpkiBase64);
test('signed row evidence binds every source identity and avoids regulatory approval claims',()=>{
 const f=fixture(),v=run(f);
 assert.equal(v.recordedRows,2);
 assert.equal(v.independentPrimaryRows,2);
 assert.equal(v.licensedThirdPartyRows,0);
 assert.equal(v.signedRowProvenanceVerified,true);
 assert.equal(v.commercialRightsIndependentlyConfirmedBySoftware,false);
 assert.match(v.provenanceDigest,/^[a-f0-9]{64}$/);
 assert.match(digestHmsProjectedRow(f.rows.get('101')),/^[a-f0-9]{64}$/);
});
test('missing, extra, duplicate and unordered row ledger entries are rejected',()=>{
 const f=fixture();
 const miss={...f.signed,records:f.signed.records.slice(0,1)};
 assert.throws(()=>run({...f,signed:miss}),/MANIFEST_INVALID/);
 const duplicate={...f.signed,records:[f.signed.records[0],f.signed.records[0]]};
 assert.throws(()=>run({...f,signed:duplicate}),/MANIFEST_INVALID/);
 const outOfOrder={...f.signed,records:[...f.signed.records].reverse()};
 assert.throws(()=>run({...f,signed:outOfOrder}),/MANIFEST_INVALID/);
 const extra={...f.signed,records:[...f.signed.records,{...f.signed.records[1],sourceKey:'103'}]};
 assert.throws(()=>run({...f,signed:extra}),/MANIFEST_INVALID/);
});
test('signed evidence must match each complete normalized medicine including price',()=>{
 const f=fixture();
 const changed=[{...sample[0],price:'18.00'},sample[1]];
 const signed=f.owner.signRowProvenance(changed);
 assert.throws(()=>run({...f,signed}),/ROW_MISMATCH/);
 assert.throws(()=>run({...f,signed:{...f.signed,records:[{...f.signed.records[0],recordSha256:'0'.repeat(64)},f.signed.records[1]]}}),/SIGNATURE_INVALID/);
 const other=fixture();
 assert.throws(()=>verifyHmsRowProvenance(Buffer.from(JSON.stringify(f.signed)),f.rows,f.review,f.hash,other.owner.publicKeySpkiBase64),/SIGNATURE_INVALID/);
 assert.throws(()=>verifyHmsRowProvenance(Buffer.from(JSON.stringify(f.signed)),f.rows,{...f.review,reviewDigest:'0'.repeat(64)},f.hash,f.owner.publicKeySpkiBase64),/SCOPE_MISMATCH/);
});
test('third-party records require a specifically signed direct commercial grant',()=>{
 const f=fixture();
 const licensed=f.signed.records.map((r,i)=>i===0?{...r,originType:'LICENSED_THIRD_PARTY_RECORD',originName:'MedEx licensed synthetic only'}:r);
 const attempted=f.owner.signRowProvenance(sample,{records:licensed});
 assert.throws(()=>run({...f,signed:attempted}),/THIRD_PARTY_GRANT_REQUIRED/);
 const allowed=fixture(sample,{rightsBasis:'DIRECT_WRITTEN_COMMERCIAL_GRANT'});
 const records=allowed.signed.records.map((r,i)=>i===0?{...r,originType:'LICENSED_THIRD_PARTY_RECORD',originName:'Third Party synthetic QA'}:r);
 const signed=allowed.owner.signRowProvenance(sample,{records});
 const result=run({...allowed,signed});
 assert.equal(result.licensedThirdPartyRows,1);
 assert.equal(result.independentPrimaryRows,1);
 assert.equal(result.commercialRightsIndependentlyConfirmedBySoftware,false);
 const spoof=f.signed.records.map(r=>({...r,originName:'WSAyan/medicinedb'}));
 assert.throws(()=>f.owner.signRowProvenance(sample,{records:spoof}),/THIRD_PARTY_NOT_PRIMARY/);
});
test('strict row source projection refuses clinical data, duplicates, invalid price and truncation',()=>{
 assert.throws(()=>projectHmsProvenanceRows(ndjson([sample[0],sample[0]])),/EXPORT_INVALID/);
 assert.throws(()=>projectHmsProvenanceRows(ndjson([{...sample[0],patient_id:7}])),/EXPORT_INVALID/);
 assert.throws(()=>projectHmsProvenanceRows(ndjson([{...sample[0],price:'0.001'}])),/EXPORT_INVALID/);
 assert.throws(()=>projectHmsProvenanceRows(Buffer.from([0xff,0xfd])),/EXPORT_INVALID/);
 assert.throws(()=>makeHmsRowProvenancePayload({...fixture().signed,signature:undefined}),/MANIFEST_INVALID/);
});
test('provenance evidence path cannot be a symlink',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ops04-row-provenance-'));
 try{
  const file=join(dir,'evidence.json'),link=join(dir,'link.json');
  writeFileSync(file,JSON.stringify(fixture().signed),{mode:0o600});
  symlinkSync(file,link);
  await assert.rejects(readSignedHmsRowProvenanceFile(link),/FILE_INVALID/);
  const contents=await readSignedHmsRowProvenanceFile(file);
  assert.ok(contents.length>100);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
