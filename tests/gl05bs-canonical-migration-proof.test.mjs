import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {canonicalMigrationFiles,verifyCanonicalMigrationReceipts,
 AP_SOURCE_READONLY_MIGRATION} from '../scripts/gl05bs-canonical-migration-proof.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const files=canonicalMigrationFiles(readFileSync(resolve(root,'src/migration-manifest.ts'),'utf8'));
const sql=file=>readFileSync(resolve(root,'sql',file));
const receipt=file=>({filename:file,checksum:createHash('sha256').update(sql(file)).digest('hex')});
const sources=files.slice(0,299).map(receipt);
const prove=(rows,count=rows.length,manifest=files,reader=sql)=>
 verifyCanonicalMigrationReceipts({manifestFiles:manifest,receipts:rows,
  reportedCount:String(count),sqlTextByFile:reader});

test('GL05BS manifest includes 286 mandatory AP source and 299 canonical source files',()=>{
 assert.equal(files.length,299);
 assert.equal(files.indexOf(AP_SOURCE_READONLY_MIGRATION),285);
 assert.equal(files.at(-1),'313_pharmacy_reference_binding_suggestions.sql');
 assert.equal(new Set(files).size,files.length);
});
test('GL05BS validates actual checked-in SHA256 receipts 286/286 and 299/299',()=>{
 for(const count of [286,299]){
  const result=prove(sources.slice(0,count));
  assert.equal(result.verified,true);
  assert.equal(result.verifiedCount,count);
  assert.equal(result.currentMigrationFile,files[count-1]);
 }
});
test('GL05BS authentic future manifest append is admitted only with matching new SQL receipt',()=>{
 const extra='314_gl05bs_fixture_future.sql';
 const data='-- isolated fixture only; never used in production\n';
 const manifest=[...files,extra];
 const receiptExtra={filename:extra,checksum:createHash('sha256').update(data).digest('hex')};
 const result=prove([...sources,receiptExtra],300,manifest,file=>
  file===extra?data:sql(file));
 assert.equal(result.verified,true);
 assert.equal(result.verifiedCount,300);
});
test('GL05BS pre-300 source is never mistaken for AP source admission',()=>{
 const result=prove(sources.slice(0,285));
 assert.equal(result.verified,false);
 assert.equal(result.sourceSchemaReason,'SCHEMA_LEDGER_COUNT_OR_AP_PREREQUISITE_MISMATCH');
});
test('GL05BS does not admit a wrong, missing, extra or duplicate installed migration',()=>{
 const invalid=[
  [...sources.slice(0,9),{...sources[9],checksum:'0'.repeat(64)},...sources.slice(10)],
  [...sources.slice(0,9),...sources.slice(10)],
  [...sources.slice(0,298),{filename:'314_rogue.sql',checksum:'f'.repeat(64)}],
  [...sources.slice(0,298),sources[0]],
  [...sources.slice(0,298),{filename:'not-a-sql-name',checksum:'f'.repeat(64)}],
  [...sources.slice(0,298),{filename:files[298],checksum:'not-a-sha'}]
 ];
 for(const rows of invalid)assert.equal(prove(rows,299).verified,false);
});
test('GL05BS detects missing SQL source, wrong ledger count and unsafe receipt shapes',()=>{
 assert.equal(prove(sources,298).verified,false);
 assert.equal(prove(sources,299,files,file=>{
  if(file===files[8])throw Error('SOURCE_SQL_MISSING');
  return sql(file);
 }).sourceSchemaReason,'MISSING_SOURCE_SQL_FILE');
 assert.equal(prove([...sources.slice(0,298),{filename:{fake:'name'},checksum:'f'.repeat(64)}],299).verified,false);
 assert.equal(verifyCanonicalMigrationReceipts({
  manifestFiles:files,receipts:sources,reportedCount:'299.0',sqlTextByFile:sql
 }).verified,false);
});
test('GL05BS altered/duplicated/unsupported manifest refuses schema source proof',()=>{
 const source=readFileSync(resolve(root,'src/migration-manifest.ts'),'utf8');
 assert.throws(()=>canonicalMigrationFiles(source.replace('export const MIGRATION_FILES=[','const MIGRATION_FILES=[')),/GL05BS_MANIFEST/);
 assert.throws(()=>canonicalMigrationFiles(source.replace("'313_pharmacy_reference_binding_suggestions.sql'", "'300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql'")),/GL05BS_CANONICAL_MANIFEST_INVALID/);
 assert.equal(prove(sources,299,files.slice(0,280)).verified,false);
});
