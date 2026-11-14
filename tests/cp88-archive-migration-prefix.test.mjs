import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyRestoredArchiveMigrationPrefix} from '../scripts/cp88-archive-migration-prefix.mjs';
import {readFile} from 'node:fs/promises';
import {expectedManifestFiles,expectedMigrationChecksum} from '../scripts/cp87-backup-evidence.mjs';

async function fixture(){
 const source=await readFile(new URL('../src/migration-manifest.ts',import.meta.url),'utf8');
 const files=expectedManifestFiles(source);
 const checksums=await Promise.all(files.map(async f=>
   expectedMigrationChecksum(await readFile(new URL('../sql/'+f,import.meta.url),'utf8'))));
 const rows=files.slice(0,61).map((filename,i)=>({filename,checksum:checksums[i]}));
 return {files,checksums,rows};
}
test('CP88 restored archive has exact immutable 061-entry prefix through Coupon 065',async()=>{
 const {files,checksums,rows}=await fixture();
 const v=verifyRestoredArchiveMigrationPrefix(rows,files,checksums);
 assert.deepEqual(v,{preUpgradeArchiveLedgerEntries:61,
   preUpgradeArchivePrefixSha256Parity:true,
   preUpgradeCoupon065Verified:true,sourceWasIndependentlyRestoredArchive:true,
    preUpgradeBarcode080EarlyVerified:false});
});
test('CP88 rejects stale 51 archive and missing Coupon 065 before any upgrade',async()=>{
 const {files,checksums,rows}=await fixture();
 assert.throws(()=>verifyRestoredArchiveMigrationPrefix(rows.slice(0,51),files,checksums),
   /CP88_ARCHIVE_LEDGER_TOO_OLD_OR_UNEXPECTED/);
 assert.throws(()=>verifyRestoredArchiveMigrationPrefix(rows.slice(0,60),files,checksums),
   /CP88_ARCHIVE_LEDGER_TOO_OLD_OR_UNEXPECTED/);
});
test('CP88 refuses tampered checksum, wrong namespace, reordered and duplicate rows',async()=>{
 const {files,checksums,rows}=await fixture();
 const cases=[
   rows.map((r,i)=>i===60?{...r,checksum:'a'.repeat(64)}:r),
   rows.map((r,i)=>i===60?{...r,filename:'065_unapproved.sql'}:r),
   [...rows.slice(0,59),rows[60],rows[59]],
   [...rows,rows[60]]
 ];
 for(const example of cases)assert.throws(
   ()=>verifyRestoredArchiveMigrationPrefix(example,files,checksums),
   /CP88_ARCHIVE_LEDGER_PREFIX_OR_SHA256_MISMATCH|CP88_ARCHIVE_LEDGER_TOO_OLD_OR_UNEXPECTED/
 );
});
test('CP88 recognizes only checksum-exact 065 then early-080 in restored production copy, without release GO',async()=>{
  const {files,checksums,rows}=await fixture();
  const early=[...rows,{filename:files[65],checksum:checksums[65]}];
  const result=verifyRestoredArchiveMigrationPrefix(early,files,checksums);
  assert.equal(result.preUpgradeArchiveLedgerEntries,62);
  assert.equal(result.preUpgradeBarcode080EarlyVerified,true);
  assert.equal(result.sourceWasIndependentlyRestoredArchive,true);
  // The normal 065→066 prefix is also valid; distinguish it from early 080.
  const ordinary=verifyRestoredArchiveMigrationPrefix(
    [...rows,{filename:files[61],checksum:checksums[61]}],files,checksums);
  assert.equal(ordinary.preUpgradeBarcode080EarlyVerified,false);
  // Recognition is read-only, not canonical migrator authorization.
  for(const tampered of [
    [...rows,{...early[61],checksum:'f'.repeat(64)}],
    [...rows,{filename:'080_rogue.sql',checksum:checksums[65]}],
    [...rows.slice(0,60),early[61],rows[60]]
  ])assert.throws(
    ()=>verifyRestoredArchiveMigrationPrefix(tampered,files,checksums),
    /CP88_ARCHIVE_LEDGER_PREFIX_OR_SHA256_MISMATCH/
  );
});

test('CP88 rejects unreviewed 066–069, 080–081 and 082–085 courier source before any archive upgrade',async()=>{
  const {files,checksums,rows}=await fixture();
  for(const index of [35,49,57,61,62,63,64,65,66,67,68,69,70]){
    const modified=[...files];
    modified[index]='999_unapproved_sql.sql';
    assert.throws(
      ()=>verifyRestoredArchiveMigrationPrefix(rows,modified,checksums),
      /CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED/
    );
  }
});

test('CP88 refuses unrelated or truncated candidate source manifest',async()=>{
 const {files,checksums,rows}=await fixture();
 assert.throws(()=>verifyRestoredArchiveMigrationPrefix(rows,files.slice(0,61),
   checksums.slice(0,61)),/CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED/);
 const bad=[...files];bad[60]='065_rewritten.sql';
 assert.throws(()=>verifyRestoredArchiveMigrationPrefix(rows,bad,checksums),
   /CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED/);
});
