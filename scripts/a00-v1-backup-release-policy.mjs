/**
 * Pure, fail-closed production-readiness predicate for an already-observed
 * joined encrypted R2 PostgreSQL + private-media RESTORE marker.
 * No backup creation, restore, production SQL, credentials, or I/O.
 */
export function qualifiesPairedBackupRestore(report, now=Date.now()){
 if(!report||typeof report!=='object'||report.changedProduction!==false||
  report.status!=='FRESH_DB_MEDIA_RESTORE_MARKER'||
  report.encryptedDbRestoreEvidence!==true||
  report.privateMediaJoinedRestoreEvidence!==true||
  !Number.isSafeInteger(report.mediaObjects)||report.mediaObjects<0||
  !Number.isSafeInteger(report.activeMetadataReferences)||
  report.activeMetadataReferences!==report.mediaObjects)return false;
 const seen=Date.parse(report.latestUtc),threshold=Date.parse(report.thresholdUtc);
 return Number.isFinite(seen)&&Number.isFinite(threshold)&&
   Number.isFinite(now)&&threshold<=seen&&seen<=now+5*60_000;
}
