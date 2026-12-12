import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {canonicalMigrationFiles,verifyCanonicalMigrationReceipts,
 AP_SOURCE_READONLY_MIGRATION} from '../scripts/gl05bs-canonical-migration-proof.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const sourceManifest=readFileSync(resolve(root,'src/migration-manifest.ts'),'utf8');
const files=canonicalMigrationFiles(sourceManifest);
const sql=file=>readFileSync(resolve(root,'sql',file));
const receipt=file=>({filename:file,checksum:createHash('sha256').update(sql(file)).digest('hex')});
const sources=files.map(receipt);
const sourceMinimum=files.indexOf(AP_SOURCE_READONLY_MIGRATION)+1;
const prove=(rows,count=rows.length,manifest=files,reader=sql)=>
 verifyCanonicalMigrationReceipts({manifestFiles:manifest,receipts:rows,
  reportedCount:String(count),sqlTextByFile:reader});

test('GL05BS manifest preserves mandatory AP prefix and accepts subsequent genuine migrations',()=>{
 assert.ok(files.length>=sourceMinimum);
 assert.equal(sourceMinimum,286);
 assert.equal(files[sourceMinimum-1],AP_SOURCE_READONLY_MIGRATION);
 assert.ok(files.includes('313_pharmacy_reference_binding_suggestions.sql'));
 assert.equal(new Set(files).size,files.length);
});
test('GL05BS validates exact checked-in source SHA256 receipts and latest canonical prefix',()=>{
 for(const count of [...new Set([sourceMinimum,files.length-1,files.length])]){
  const result=prove(sources.slice(0,count));
  assert.equal(result.verified,true);
  assert.equal(result.verifiedCount,count);
  assert.equal(result.currentMigrationFile,files[count-1]);
 }
});
test('GL05BS authentic future append is admitted only with matching new source SQL receipt',()=>{
 const next=String(Number(files.at(-1).slice(0,3))+1).padStart(3,'0');
 const extra=next+'_gl05bs_fixture_future.sql';
 const data='-- isolated fixture only; never used in production\n';
 const manifest=[...files,extra];
 const receiptExtra={filename:extra,checksum:createHash('sha256').update(data).digest('hex')};
 const result=prove([...sources,receiptExtra],files.length+1,manifest,file=>
  file===extra?data:sql(file));
 assert.equal(result.verified,true);
 assert.equal(result.verifiedCount,files.length+1);
 assert.equal(prove([...sources,receiptExtra],files.length+1,manifest).verified,false);
});
test('GL05BS original AP prerequisite cannot be bypassed with earlier migration receipts',()=>{
 const result=prove(sources.slice(0,sourceMinimum-1));
 assert.equal(result.verified,false);
 assert.equal(result.sourceSchemaReason,'SCHEMA_LEDGER_COUNT_OR_AP_PREREQUISITE_MISMATCH');
});
test('GL05BS rejects altered, missing, rogue or duplicated receipts on current full manifest',()=>{
 const invalid=[
  [...sources.slice(0,9),{...sources[9],checksum:'0'.repeat(64)},...sources.slice(10)],
  sources.slice(0,-1),
  [...sources.slice(0,-1),{filename:'999_rogue.sql',checksum:'f'.repeat(64)}],
  [...sources.slice(0,-1),sources[0]],
  [...sources.slice(0,-1),{filename:'not-a-sql-name',checksum:'f'.repeat(64)}],
  [...sources.slice(0,-1),{filename:files.at(-1),checksum:'not-a-sha'}]
 ];
 for(const rows of invalid)assert.equal(prove(rows,files.length).verified,false);
});
test('GL05BS rejects missing SQL, wrong count and malformed rows',()=>{
 assert.equal(prove(sources,files.length-1).verified,false);
 assert.equal(prove(sources,files.length,files,file=>{
  if(file===files[8])throw Error('SOURCE_SQL_MISSING');
  return sql(file);
 }).sourceSchemaReason,'MISSING_SOURCE_SQL_FILE');
 assert.equal(prove([...sources.slice(0,-1),
  {filename:{fake:'name'},checksum:'f'.repeat(64)}],files.length).verified,false);
 assert.equal(verifyCanonicalMigrationReceipts({
  manifestFiles:files,receipts:sources,
  reportedCount:files.length+'.0',sqlTextByFile:sql
 }).verified,false);
});
test('GL05BS altered/duplicated/unsupported source manifest refuses certification',()=>{
 assert.throws(()=>canonicalMigrationFiles(sourceManifest.replace(
  'export const MIGRATION_FILES=[','const MIGRATION_FILES=[')),/GL05BS_MANIFEST/);
 assert.throws(()=>canonicalMigrationFiles(sourceManifest.replace(
  "'"+files.at(-1)+"'","'"+AP_SOURCE_READONLY_MIGRATION+"'")),
  /GL05BS_CANONICAL_MANIFEST_INVALID/);
 assert.equal(prove(sources,files.length,files.slice(0,sourceMinimum-1)).verified,false);
});
