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
test('CP88 authentic archive can contain already-applied Barcode 080 after Coupon 065',async()=>{
  const {files,checksums,rows}=await fixture();
  const early=[...rows,{filename:files[65],checksum:checksums[65]}];
  const accepted=verifyRestoredArchiveMigrationPrefix(early,files,checksums);
  assert.equal(accepted.preUpgradeArchiveLedgerEntries,62);
  assert.equal(accepted.preUpgradeBarcode080EarlyVerified,true);
  assert.throws(()=>verifyRestoredArchiveMigrationPrefix(
    [...rows,{...early[61],checksum:'f'.repeat(64)}],files,checksums),
    /CP88_ARCHIVE_LEDGER_PREFIX_OR_SHA256_MISMATCH/);
  assert.throws(()=>verifyRestoredArchiveMigrationPrefix(
    [...rows,early[61],{filename:files[61],checksum:checksums[61]}],files,checksums),
    /CP88_ARCHIVE_LEDGER_PREFIX_OR_SHA256_MISMATCH/);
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
test('CP88 refuses unrelated or truncated candidate source manifest',async()=>{
 const {files,checksums,rows}=await fixture();
 assert.throws(()=>verifyRestoredArchiveMigrationPrefix(rows,files.slice(0,61),
   checksums.slice(0,61)),/CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED/);
 const bad=[...files];bad[60]='065_rewritten.sql';
  for(const index of [49,61,62,63,64,65]){
    const rogue=[...files];rogue[index]='999_unapproved.sql';
    assert.throws(()=>verifyRestoredArchiveMigrationPrefix(rows,rogue,checksums),
      /CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED/,
      'unreviewed migration index '+index+' must fail before apply');
  }
 assert.throws(()=>verifyRestoredArchiveMigrationPrefix(rows,bad,checksums),
   /CP88_ARCHIVE_SOURCE_MANIFEST_UNREVIEWED/);
});
