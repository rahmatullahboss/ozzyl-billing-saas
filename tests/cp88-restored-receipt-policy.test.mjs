import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {expectedManifestFiles} from '../scripts/cp87-backup-evidence.mjs';
import {assertJoinedRestoredDbReceipt} from '../scripts/cp88-restored-receipt-policy.mjs';
import {cp88ReviewCount,loadCP88ReviewPlan} from '../scripts/cp88-review232-plan.mjs';

async function fixture(){
 const source=await readFile(new URL('../src/migration-manifest.ts',import.meta.url),'utf8');
 const registered=expectedManifestFiles(source);
  assert.equal(registered.length,87);
  const manifest=registered.slice(0,72); // historic legacy-recovery contract only
 const backup={archiveSnapshotUtc:'2026-11-14T03:25:00.000Z',logReferences:1};
 const db={status:'PASS',productionDatabaseMutated:false,
   mediaObjectBytesCertified:false,archiveSnapshotUtc:backup.archiveSnapshotUtc,
   verifiedMigrationLedgerEntries:manifest.length,
   verifiedMigrationSha256Parity:true,
   preUpgradeArchivePrefixSha256Parity:true,preUpgradeCoupon065Verified:true,
    preUpgradeBarcode080EarlyVerified:false,
   sourceWasIndependentlyRestoredArchive:true,
   preUpgradeArchiveLedgerEntries:61,
   firstRunApplied:manifest.length-61,
   secondRunApplied:0,secondRunSkipped:manifest.length,
   restoredRestrictedNoLoginGroups:6,restrictedRoleMembershipsRestored:0,
   restoredPrivilegedLoginsCertified:false,
   productMediaReferenceCount:1,productMediaReferenceParityAfterMigration:true,
   cashRefundExecutorAclRestored:true,financeIntegrity:{allZero:true},
   twoTenantRlsProbe:true};
 return {manifest,backup,db};
}
test('CP88 joined receipt derives exact 72 count and 0/72 replay from immutable source',async()=>{
 const {manifest,backup,db}=await fixture();
 const result=assertJoinedRestoredDbReceipt(db,backup,manifest);
 assert.equal(result.manifestEntriesVerified,72);
 assert.equal(result.archiveEntriesVerified,61);
 assert.equal(result.forwardMigrationsApplied,11);
 assert.equal(result.replaySkipped,72);
 assert.equal(result.productionApproved,false);
 assert.equal(result.joinedArchiveMediaBytesCertified,false);
});
test('CP88 joined receipt rejects stale 51-ledger hardcodes and fake first-run count',async()=>{
 const {manifest,backup,db}=await fixture();
 for(const modified of [
   {...db,verifiedMigrationLedgerEntries:51},
   {...db,secondRunSkipped:51},
   {...db,firstRunApplied:0},
   {...db,preUpgradeArchiveLedgerEntries:51},
   {...db,preUpgradeArchiveLedgerEntries:72},
   {...db,preUpgradeArchiveLedgerEntries:'61'},
   {...db,secondRunApplied:1}
 ])assert.throws(()=>assertJoinedRestoredDbReceipt(modified,backup,manifest),
   /CP88_RESTORED_DB_RECEIPT_INVALID/);
});
test('CP88 joined receipt denies source drift, missing prefix, rogue role and tenant/finance/media mismatch',async()=>{
 const {manifest,backup,db}=await fixture();
 for(const modified of [
   {...db,preUpgradeArchivePrefixSha256Parity:false},
   {...db,preUpgradeCoupon065Verified:false},
   {...db,verifiedMigrationSha256Parity:false},
   {...db,sourceWasIndependentlyRestoredArchive:false},
   {...db,restoredRestrictedNoLoginGroups:5},
   {...db,restrictedRoleMembershipsRestored:1},
   {...db,restoredPrivilegedLoginsCertified:true},
   {...db,financeIntegrity:{allZero:false}},
   {...db,twoTenantRlsProbe:false},
   {...db,productMediaReferenceCount:2},
   {...db,productMediaReferenceParityAfterMigration:false},
   {...db,archiveSnapshotUtc:'2026-11-01T00:00:00.000Z'},
   {...db,productionDatabaseMutated:true},
   {...db,mediaObjectBytesCertified:true}
 ])assert.throws(()=>assertJoinedRestoredDbReceipt(modified,backup,manifest),
   /CP88_RESTORED_DB_RECEIPT_INVALID/);
 const changedSuffix=[...manifest];
 [changedSuffix[63],changedSuffix[64]]=[changedSuffix[64],changedSuffix[63]];
 assert.throws(()=>assertJoinedRestoredDbReceipt(db,backup,changedSuffix),
   /CP88_JOINED_SOURCE_MANIFEST_INVALID/);
 assert.throws(()=>assertJoinedRestoredDbReceipt(db,backup,
   [...manifest,'070_unapproved.sql']),/CP88_JOINED_SOURCE_MANIFEST_INVALID/);
 const forged066=[...manifest];forged066[61]='066_duplicate_writer.sql';
 assert.throws(()=>assertJoinedRestoredDbReceipt(db,backup,forged066),
   /CP88_JOINED_SOURCE_MANIFEST_INVALID/);
 const reordered=[...manifest];[reordered[59],reordered[60]]=[reordered[60],reordered[59]];
 assert.throws(()=>assertJoinedRestoredDbReceipt(db,backup,reordered),
   /CP88_JOINED_SOURCE_MANIFEST_INVALID|CP88_RESTORED_DB_RECEIPT_INVALID/);
 assert.throws(()=>assertJoinedRestoredDbReceipt(db,backup,manifest.slice(0,60)),
   /CP88_JOINED_SOURCE_MANIFEST_INVALID/);
});
test('CP88 genuine 62-row 065→080 archive expects exactly ten reviewed catch-up SQL files, never approves production',async()=>{
  const {manifest,backup,db}=await fixture();
  const early={...db,preUpgradeArchiveLedgerEntries:62,
    preUpgradeBarcode080EarlyVerified:true,firstRunApplied:10};
  const receipt=assertJoinedRestoredDbReceipt(early,backup,manifest);
  assert.equal(receipt.archiveEntriesVerified,62);
  assert.equal(receipt.forwardMigrationsApplied,10);
  assert.equal(receipt.replaySkipped,72);
  assert.equal(receipt.productionApproved,false);
  assert.throws(()=>assertJoinedRestoredDbReceipt(
    {...early,firstRunApplied:8},backup,manifest),/CP88_RESTORED_DB_RECEIPT_INVALID/);
  // A 62-row archive with ordinary 066 as row 62 is also a valid prefix,
  // but claiming early 080 on a 61-row archive must always be denied.
  assert.throws(()=>assertJoinedRestoredDbReceipt(
    {...db,preUpgradeArchiveLedgerEntries:61,preUpgradeBarcode080EarlyVerified:true},
    backup,manifest),/CP88_RESTORED_DB_RECEIPT_INVALID/);
});
test('CP88 joined receipt works on complete post-086 archive without assumed missing migrations',async()=>{
 const {manifest,backup,db}=await fixture();
 const alreadyUpdated={...db,preUpgradeArchiveLedgerEntries:72,firstRunApplied:0};
 const actual=assertJoinedRestoredDbReceipt(alreadyUpdated,backup,manifest);
 assert.equal(actual.forwardMigrationsApplied,0);
 assert.equal(actual.replaySkipped,72);
});

test('CP88 234 plan pins original 232 unchanged plus both exact forward SQL checksums',()=>{
 const a=loadCP88ReviewPlan(232),b=loadCP88ReviewPlan(234);
 assert.equal(a.files.length,232);assert.equal(b.files.length,234);
 assert.deepEqual(b.files.slice(0,232),a.files);
 assert.deepEqual(b.checksums.slice(0,232),a.checksums);
 assert.deepEqual(b.files.slice(-2),[
   '247_a00_pg247_pharmacy_original_return_after_refund_236.sql',
   '248_a00_pg248_serial_partial_return_trusted_writer.sql']);
 assert.deepEqual(b.checksums.slice(-2),[
   'efc33db06db5629bd97b5275d1d5e6316a0c303c5fe0254b4384047f7dcea58f',
   'd1483898ccb843c07482ade8a86c2f5372d480cf42578093db6ae663fa3ade15']);
 assert.equal(b.packet.productionSqlAuthorized,false);
 assert.equal(cp88ReviewCount({CP88_REVIEW_234_QA:'YES'}),234);
 assert.throws(()=>cp88ReviewCount({CP88_REVIEW_232_QA:'YES',CP88_REVIEW_234_QA:'YES'}));
});

test('CP88 234 demands exact 162 forward and 234 replay, authenticated media and failback',async()=>{
 const {backup,db}=await fixture(), plan=loadCP88ReviewPlan(234);
 const valid={...db,verifiedMigrationLedgerEntries:234,preUpgradeArchiveLedgerEntries:72,
   firstRunApplied:162,secondRunSkipped:234,reviewOnly232:false,reviewOnly234:true,reviewMigrationCount:234,
   authenticatedRestoredFastify:true,isolatedArchiveFailback:true,
   candidateRecoverySeconds:40,isolatedFailbackSeconds:20,productMediaReferenceSha256:'a'.repeat(64),
   restoredMedia:{independentWebpDiskRestore:true,productMediaReferenceSha256:'a'.repeat(64)}};
 const receipt=assertJoinedRestoredDbReceipt(valid,backup,plan.files,{review234:true});
 assert.equal(receipt.forwardMigrationsApplied,162);
 assert.equal(receipt.replaySkipped,234);
 assert.equal(receipt.productionApproved,false);
 for(const patch of [
   {reviewOnly234:false},{reviewOnly232:true},{reviewMigrationCount:232},
   {firstRunApplied:160},{secondRunSkipped:232},{preUpgradeArchiveLedgerEntries:71},
   {isolatedArchiveFailback:false},{authenticatedRestoredFastify:false},
   {restoredMedia:{independentWebpDiskRestore:false,productMediaReferenceSha256:'a'.repeat(64)}}
 ])assert.throws(()=>assertJoinedRestoredDbReceipt({...valid,...patch},backup,plan.files,{review234:true}));
 const swapped=[...plan.files];[swapped[232],swapped[233]]=[swapped[233],swapped[232]];
 assert.throws(()=>assertJoinedRestoredDbReceipt(valid,backup,swapped,{review234:true}),/SOURCE_MANIFEST_INVALID/);
 assert.throws(()=>assertJoinedRestoredDbReceipt(valid,backup,loadCP88ReviewPlan(232).files,{review234:true}),/SOURCE_MANIFEST_INVALID/);
 assert.throws(()=>assertJoinedRestoredDbReceipt(valid,backup,plan.files,{review232:true,review234:true}),/SOURCE_MANIFEST_INVALID/);
});
