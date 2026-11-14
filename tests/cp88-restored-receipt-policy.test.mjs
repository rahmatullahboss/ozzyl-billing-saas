import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {expectedManifestFiles} from '../scripts/cp87-backup-evidence.mjs';
import {assertJoinedRestoredDbReceipt} from '../scripts/cp88-restored-receipt-policy.mjs';

async function fixture(){
 const source=await readFile(new URL('../src/migration-manifest.ts',import.meta.url),'utf8');
 const manifest=expectedManifestFiles(source);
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
test('CP88 joined receipt derives exact 66 count and 0/66 replay from immutable source',async()=>{
 const {manifest,backup,db}=await fixture();
 const result=assertJoinedRestoredDbReceipt(db,backup,manifest);
 assert.equal(result.manifestEntriesVerified,66);
 assert.equal(result.archiveEntriesVerified,61);
 assert.equal(result.forwardMigrationsApplied,5);
 assert.equal(result.replaySkipped,66);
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
   {...db,preUpgradeArchiveLedgerEntries:67},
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
test('CP88 authentic 62-row live Barcode080 archive expects 4 forward migrations',async()=>{
  const {manifest,backup,db}=await fixture();
  const live={...db,preUpgradeArchiveLedgerEntries:62,
    preUpgradeBarcode080EarlyVerified:true,firstRunApplied:4};
  const result=assertJoinedRestoredDbReceipt(live,backup,manifest);
  assert.equal(result.archiveEntriesVerified,62);
  assert.equal(result.forwardMigrationsApplied,4);
  assert.equal(result.replaySkipped,66);
});
test('CP88 joined receipt works on post-080 archive without assumed missing migrations',async()=>{
 const {manifest,backup,db}=await fixture();
 const alreadyUpdated={...db,preUpgradeArchiveLedgerEntries:66,firstRunApplied:0};
 const actual=assertJoinedRestoredDbReceipt(alreadyUpdated,backup,manifest);
 assert.equal(actual.forwardMigrationsApplied,0);
 assert.equal(actual.replaySkipped,66);
});
