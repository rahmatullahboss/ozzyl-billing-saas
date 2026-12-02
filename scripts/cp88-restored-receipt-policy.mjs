import {assertDealerRecoveryLineage} from './cp88-candidate-recovery-lineage.mjs';
import {loadCP88ReviewPlan} from './cp88-review232-plan.mjs';

/**
 * CP88 independent joined-restore policy for a verified disposable database
 * receipt. Source manifest is independently loaded from the exact Git SHA.
 * This is a structural acceptance policy only: never evidence of R2 access.
 */
const isInt=(x)=>Number.isSafeInteger(x)&&x>=0;
export function assertJoinedRestoredDbReceipt(db,backup,manifest,{review232=false,review234=false}={}){
  if(review232&&review234)throw Error('CP88_JOINED_SOURCE_MANIFEST_INVALID');
  const reviewCount=review234?234:review232?232:0;
  // The outer R2 acceptance boundary must independently reject a swapped or
  // appended 066–069/080 migration, even when a forged receipt claims checksums.
  try{
    if(reviewCount){
      const pinned=loadCP88ReviewPlan(reviewCount).files;
      if(manifest.length!==reviewCount||manifest.some((name,i)=>name!==pinned[i]))throw Error('REVIEW_MANIFEST_IDENTITY');
    }
    assertDealerRecoveryLineage(reviewCount?manifest.slice(0,72):manifest);
  }
  catch{throw Error('CP88_JOINED_SOURCE_MANIFEST_INVALID');}
  const count=manifest.length;
  if(db?.status!=='PASS'||db.productionDatabaseMutated!==false||
     db.mediaObjectBytesCertified!==false||
     db.archiveSnapshotUtc!==backup?.archiveSnapshotUtc||
     db.verifiedMigrationLedgerEntries!==count||
     db.verifiedMigrationSha256Parity!==true||
     db.preUpgradeArchivePrefixSha256Parity!==true||
     db.preUpgradeCoupon065Verified!==true||
      typeof db.preUpgradeBarcode080EarlyVerified!=='boolean'||
      (db.preUpgradeBarcode080EarlyVerified&&db.preUpgradeArchiveLedgerEntries!==62)||
     db.sourceWasIndependentlyRestoredArchive!==true||
     !isInt(db.preUpgradeArchiveLedgerEntries)||
     db.preUpgradeArchiveLedgerEntries<61||
     db.preUpgradeArchiveLedgerEntries>count||
     !isInt(db.firstRunApplied)||
     db.firstRunApplied!==count-db.preUpgradeArchiveLedgerEntries||
     db.secondRunApplied!==0||
     db.secondRunSkipped!==count||
     db.restoredRestrictedNoLoginGroups!==6||
     db.restrictedRoleMembershipsRestored!==0||
     db.restoredPrivilegedLoginsCertified!==false||
     !isInt(db.productMediaReferenceCount)||
     !isInt(backup.logReferences)||
     db.productMediaReferenceCount!==backup.logReferences||
     db.productMediaReferenceParityAfterMigration!==true||
     db.cashRefundExecutorAclRestored!==true||
     db.financeIntegrity?.allZero!==true||
     db.twoTenantRlsProbe!==true){
    throw Error('CP88_RESTORED_DB_RECEIPT_INVALID');
  }
  if(reviewCount&&((review232?db.reviewOnly232!==true:db.reviewOnly234!==true)||
      (review234&&db.reviewMigrationCount!==234)||(review232&&db.reviewOnly234===true)||
      (review234&&db.reviewOnly232===true)||db.preUpgradeArchiveLedgerEntries!==72||
      db.authenticatedRestoredFastify!==true||db.isolatedArchiveFailback!==true||
      db.restoredMedia?.independentWebpDiskRestore!==true||
      db.restoredMedia?.productMediaReferenceSha256!==db.productMediaReferenceSha256||
      !isInt(db.candidateRecoverySeconds)||!isInt(db.isolatedFailbackSeconds)))
    throw Error('CP88_REVIEW232_RESTORED_RUNTIME_OR_FAILBACK_INVALID');
  return Object.freeze({
    manifestEntriesVerified:count,
    archiveEntriesVerified:db.preUpgradeArchiveLedgerEntries,
    forwardMigrationsApplied:db.firstRunApplied,
    replaySkipped:db.secondRunSkipped,
    restrictedNoLoginGroupsVerified:6,
    joinedArchiveMediaBytesCertified:false,
    productionApproved:false
  });
}
