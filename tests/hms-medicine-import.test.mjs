import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,symlinkSync,truncateSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {makeSyntheticHmsRightsReview} from './helpers/hms-rights-fixture.mjs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const importer=resolve(fileURLToPath(new URL('../scripts/import-hms-medicines.mjs',import.meta.url)));
const approved=(id,price='15.25')=>({
 id,brand_name:'Example Brand',generic_name:'Example generic',
 strength:'500 mg',form:'Tablet',company_name:'Example Ltd',
 pack_size:'10',price
});
function run(rows,mode='--dry-run',other=[],envOverride={},signedRights=false){
 const dir=mkdtempSync(join(tmpdir(),'hms-nonphi-'));
 const input=join(dir,'approved.ndjson');
 try{
  const content=rows.map(x=>JSON.stringify(x)).join('\n')+'\n';
   writeFileSync(input,content,{mode:0o600});
   const signed=signedRights?makeSyntheticHmsRightsReview(
     createHash('sha256').update(content).digest('hex'),rows.length):null;
   const manifest=join(dir,'signed-rights.json');
   if(signed)writeFileSync(manifest,JSON.stringify(signed.manifest),{mode:0o600});
   const rowsManifest=join(dir,'signed-row-provenance.json');
   const trustFile=join(dir,'signed-reviewer-trust.json');
   if(signed)writeFileSync(trustFile,JSON.stringify(signed.trustRegistry.manifest),{mode:0o600});
   if(signed){
    let proof;
    try{proof=signed.signRowProvenance(rows);}
    catch{proof=signed.signRowProvenance(rows.map((_,i)=>approved(i+1)));}
    writeFileSync(rowsManifest,JSON.stringify(proof),{mode:0o600});
   }
  return spawnSync(process.execPath,[importer,input,mode,...other,...(signed?['--signed-rights-manifest='+manifest,'--signed-row-provenance='+rowsManifest,'--signed-reviewer-registry='+trustFile]:[])],{
   env:{...process.env,DATABASE_OWNER_URL:'',OZZYL_HMS_MEDICINE_IMPORT_APPROVED:'',
     ...(signed?{OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64:signed.trustRegistry.rootSpkiBase64,
       OZZYL_HMS_REVIEWER_TRUST_SHA256:signed.trustRegistry.sha256}:{}),
     ...envOverride},
   encoding:'utf8'
  });
 }finally{rmSync(dir,{recursive:true,force:true})}
}
test('strict dry-run reports but rejects repeated identical HMS IDs',()=>{
 const p=run([approved(1),approved(2),approved(1)]);
 assert.equal(p.status,1,p.stderr);
 const v=JSON.parse(p.stdout);
 assert.deepEqual([v.exportRows,v.uniqueApprovedRows,v.duplicateSourceKeys,v.importedRows],
 [3,2,1,0]);
 assert.equal(v.dgdaVerified,false);
 assert.match(v.exportSha256,/^[a-f0-9]{64}$/);
});
test('disallowed patient or prescription keys reject the entire row',()=>{
 const p=run([{...approved(1),patient_id:'PRIVATE'},approved(2)]);
 assert.equal(p.status,1);
 const v=JSON.parse(p.stdout);
 assert.equal(v.rejectedRows,1);
 assert.equal(v.uniqueApprovedRows,1);
 assert.doesNotMatch(p.stdout+p.stderr,/PRIVATE/);
});
test('conflicting duplicate HMS IDs fail closed',()=>{
 const p=run([approved(1),{...approved(1),strength:'250 mg'}]);
 assert.equal(p.status,1);
 assert.equal(JSON.parse(p.stdout).conflictingSourceKeys,1);
});
test('invalid money precision and missing identity are rejected',()=>{
 const p=run([approved(1,'1.234'),{...approved(2),generic_name:''},approved(3)]);
 assert.equal(p.status,1);
 assert.equal(JSON.parse(p.stdout).rejectedRows,2);
});
test('dry-run enforces provided approved SHA and expected source row count',()=>{
 const wrongHash=run([approved(1)],'--dry-run',['--approved-export-sha256='+'0'.repeat(64)]);
 assert.equal(wrongHash.status,1);
 assert.match(wrongHash.stderr,/EXPORT_SHA256_MISMATCH/);
 const wrongCount=run([approved(1)],'--dry-run',['--expect-source-rows=2']);
 assert.equal(wrongCount.status,1);
 assert.match(wrongCount.stderr,/SOURCE_COUNT_MISMATCH/);
 const missingApproval=run([approved(1)],'--dry-run',['--expect-source-rows=1']);
 assert.equal(missingApproval.status,0,missingApproval.stderr);
});
test('duplicate CLI attestations and modes are rejected before input or database access',()=>{
 const p=run([approved(1)],'--dry-run',['--dry-run']);
 assert.equal(p.status,2);
 assert.match(p.stderr,/Usage:/);
 const dupe=run([approved(1)],'--dry-run',['--expect-source-rows=1','--expect-source-rows=1']);
 assert.equal(dupe.status,2);
});
test('refuses symlinked source exports, including on dry-run',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hms-nonphi-link-'));
 try{
  const actual=join(dir,'actual.ndjson'),linked=join(dir,'link.ndjson');
  writeFileSync(actual,JSON.stringify(approved(1))+'\n',{mode:0o600});
  symlinkSync(actual,linked);
  const p=spawnSync(process.execPath,[importer,linked,'--dry-run'],{encoding:'utf8',
   env:{...process.env,DATABASE_OWNER_URL:'',OZZYL_HMS_MEDICINE_IMPORT_APPROVED:''}});
  assert.equal(p.status,1);
  assert.match(p.stderr,/INVALID_HMS_EXPORT_FILE/);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('oversized source is rejected before reading its data',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hms-oversized-'));
 try{
  const file=join(dir,'oversized.ndjson');
  writeFileSync(file,'',{mode:0o600});
  truncateSync(file,32*1024*1024+1);
  const result=spawnSync(process.execPath,[importer,file,'--dry-run'],{encoding:'utf8',
    env:{...process.env,DATABASE_OWNER_URL:'',OZZYL_HMS_MEDICINE_IMPORT_APPROVED:''}});
  assert.equal(result.status,1);
  assert.match(result.stderr,/INVALID_HMS_EXPORT_FILE/);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('apply rejects identical duplicated IDs before attempting a database connection',()=>{
 const rows=[approved(11),approved(11)];
 const source=rows.map(x=>JSON.stringify(x)).join('\n')+'\n';
 const sha=createHash('sha256').update(source).digest('hex');
 const result=run(rows,'--apply',['--expect-source-rows=2','--approved-export-sha256='+sha],
  {DATABASE_OWNER_URL:'postgres://invalid:invalid@127.0.0.1:1/no_db',
   OZZYL_HMS_MEDICINE_IMPORT_APPROVED:'yes'},true);
 assert.equal(result.status,1);
 assert.match(result.stderr,/EXPORT_VALIDATION_FAILED/);
 assert.doesNotMatch(result.stderr,/ECONNREFUSED/);
});
test('apply fails before database connection without explicit owner approval and source count',()=>{
 const p=run([approved(1)],'--apply');
 assert.equal(p.status,2);
 assert.match(p.stderr,/APPLY_BLOCKED/);
});

test('apply requires SHA-256 exact export attestation before DB connection',()=>{
 const p=run([approved(1)],'--apply',[
  '--expect-source-rows=1','--approved-export-sha256='+'0'.repeat(64)],
  {DATABASE_OWNER_URL:'postgres://invalid:invalid@127.0.0.1:1/no_db',
   OZZYL_HMS_MEDICINE_IMPORT_APPROVED:'yes'},true);
 assert.equal(p.status,1,p.stderr);
 assert.match(p.stderr,/EXPORT_SHA256_MISMATCH/);
 assert.doesNotMatch(p.stderr,/ECONNREFUSED/);
});
test('owner approval and matching hash alone cannot bypass missing independent signed rights review',()=>{
 const rows=[approved(1)];
 const content=rows.map(r=>JSON.stringify(r)).join('\n')+'\n';
 const sha=createHash('sha256').update(content).digest('hex');
 const p=run(rows,'--apply',['--expect-source-rows=1','--approved-export-sha256='+sha],
  {DATABASE_OWNER_URL:'postgres://invalid:invalid@127.0.0.1:1/no_db',
   OZZYL_HMS_MEDICINE_IMPORT_APPROVED:'yes'},false);
 assert.equal(p.status,2);
 assert.match(p.stderr,/APPLY_BLOCKED/);
 assert.doesNotMatch(p.stderr,/ECONNREFUSED/);
});
