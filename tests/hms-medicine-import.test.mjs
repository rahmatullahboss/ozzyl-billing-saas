import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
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
function run(rows,mode='--dry-run',other=[],envOverride={}){
 const dir=mkdtempSync(join(tmpdir(),'hms-nonphi-'));
 const input=join(dir,'approved.ndjson');
 try{
  writeFileSync(input,rows.map(x=>JSON.stringify(x)).join('\n')+'\n',{mode:0o600});
  return spawnSync(process.execPath,[importer,input,mode,...other],{
   env:{...process.env,DATABASE_OWNER_URL:'',OZZYL_HMS_MEDICINE_IMPORT_APPROVED:'',...envOverride},
   encoding:'utf8'
  });
 }finally{rmSync(dir,{recursive:true,force:true})}
}
test('strict dry-run counts unique approved HMS rows without touching DB',()=>{
 const p=run([approved(1),approved(2),approved(1)]);
 assert.equal(p.status,0,p.stderr);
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
test('apply fails before database connection without explicit owner approval and source count',()=>{
 const p=run([approved(1)],'--apply');
 assert.equal(p.status,2);
 assert.match(p.stderr,/APPLY_BLOCKED/);
});

test('apply requires SHA-256 exact export attestation before DB connection',()=>{
 const p=run([approved(1)],'--apply',[
  '--expect-source-rows=1','--approved-export-sha256='+'0'.repeat(64)],
  {DATABASE_OWNER_URL:'postgres://invalid:invalid@127.0.0.1:1/no_db',
   OZZYL_HMS_MEDICINE_IMPORT_APPROVED:'yes'});
 assert.equal(p.status,1,p.stderr);
 assert.match(p.stderr,/EXPORT_SHA256_MISMATCH/);
 assert.doesNotMatch(p.stderr,/ECONNREFUSED/);
});
