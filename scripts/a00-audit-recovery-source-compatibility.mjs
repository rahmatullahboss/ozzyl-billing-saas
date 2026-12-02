/**
 * A00 recovery source compatibility audit. READ-ONLY local repository files.
 * NO R2 requests, no production credentials, no Postgres, no backup writes.
 * This audit is deliberately not an independent media restore certificate.
 */
import {readFile} from 'node:fs/promises';
import {expectedManifestFiles} from './cp87-backup-evidence.mjs';
import {restrictedRestoreRoleBootstrapSql} from './cp88-restored-role-bootstrap.mjs';

export function auditRecoverySourceCompatibility(
  manifest,cp88,restoredCopy
){
  const files=expectedManifestFiles(manifest);
  const cp88Match=/db\.verifiedMigrationLedgerEntries\s*!==\s*(\d+)/.exec(cp88);
  const cp88Replay=/db\.secondRunSkipped\s*!==\s*(\d+)/.exec(cp88);
  const copyMatch=/MIGRATION_FILES\.length\s*!==\s*(\d+)/.exec(restoredCopy);
  const cp88Count=cp88Match?Number(cp88Match[1]):null;
  const replayCount=cp88Replay?Number(cp88Replay[1]):null;
  const copyCount=copyMatch?Number(copyMatch[1]):null;
  const pending=[];
  if(cp88Count!==null&&cp88Count!==files.length)
    pending.push('CP88_STATIC_RESTORED_LEDGER_COUNT_MISMATCH');
  if(replayCount!==null&&replayCount!==files.length)
    pending.push('CP88_STATIC_REPLAY_SKIP_MISMATCH');
  if(copyCount!==null&&copyCount!==files.length)
    pending.push('RESTORED_COPY_LEGACY_MANIFEST_GUARD');
  const hasLegacyJoined=cp88.includes('assertJoinedRestoredDbReceipt(db,backup,candidateFiles)');
  const hasReviewJoined=cp88.includes('assertJoinedRestoredDbReceipt(db,backup,candidateFiles,{review232:reviewCount===232,review234:reviewCount===234})');
  const hasReviewSource=cp88.includes('candidateFiles=reviewMode?loadCP88ReviewPlan(reviewCount).files:expectedManifestFiles(');
  if(!hasLegacyJoined||!hasReviewJoined||!hasReviewSource)
    pending.push('RESTORED_JOINED_RECEIPT_POLICY_MISSING');
  if(!restoredCopy.includes('assertDealerRecoveryLineage(historicalFiles)')||
     !restoredCopy.includes('historicalFiles=reviewMode?candidateFiles.slice(0,72):candidateFiles'))
    pending.push('RESTORED_COPY_LINEAGE_GUARD_MISSING');
  if(!hasLegacyJoined||!hasReviewJoined||
     !restoredCopy.includes('verifyRestoredArchiveMigrationPrefix(')||
     !restoredCopy.includes('verifyMigrationLedger(')||
     !restoredCopy.includes('assertMigrationCommandResults('))
    pending.push('RESTORE_CHECKSUM_OR_REPLAY_GUARD_MISSING');
  const requiredRoles=[
    'ozzyl_cash_refund_executor',
    'ozzyl_dealer_platform',
    'ozzyl_auth_session_writer',
    'ozzyl_auth_control_writer',
    'ozzyl_consent_writer',
    'ozzyl_coupon_writer'
  ];
  // Roles are cluster globals, so pg_dump cannot restore their CREATE ROLE
  // definitions. The recovery script must create *restricted* NOLOGIN groups
  // and independently audit effective grants before restoring the archive.
  const hasGuardedBootstrap=restoredCopy.includes('restrictedRestoreRoleBootstrapSql()')&&
    restoredCopy.includes('verifyRestrictedRestoreRoleEvidence(client)');
  const bootstrapSql=hasGuardedBootstrap?restrictedRestoreRoleBootstrapSql():'';
  const missingRoles=requiredRoles.filter(role=>
    !new RegExp('CREATE ROLE\\s+'+role+'\\s+NOLOGIN','i').test(bootstrapSql));
  if(missingRoles.length||!hasGuardedBootstrap)
    pending.push('RESTORE_ROLE_BOOTSTRAP_INCOMPLETE');
  // Source audit is never a live R2/media restore. Retain an explicit
  // unresolved evidence gate even after all source drifts are fixed.
  pending.push('INDEPENDENT_R2_PRIVATE_MEDIA_RESTORE_NOT_PROVEN');
  return {
    status:'A00_RECOVERY_RELEASE_HOLD',
    sourceOnly:true,independentR2Read:false,productionChanged:false,
    canonicalCandidateMigrations:files.length,
    historicalCoupon065Index:files.indexOf('065_g11_coupon_financial_ledger.sql'),
    candidateSuffix:files.slice(files.indexOf('065_g11_coupon_financial_ledger.sql')+1),
    cp88HardcodedLedger:cp88Count,
    cp88HardcodedReplay:replayCount,
    preflightHardcodedManifest:copyCount,
    restrictedRestoreGroupsNotProven:missingRoles,
    blockingChecks:pending,
    requiredBeforeRelease:[
      'EXACT_ARCHIVE_LEDGER_SHA256_PREFIX_AND_AFTER_UPGRADE',
      'RESTORED_NONLOGIN_ROLE_AND_EFFECTIVE_ACL_RLS_PARITY',
      'ACTUAL_PRIVATE_R2_MEDIA_BYTES_AND_FINANCE_READBACK',
      'MEASURED_RPO_RTO_FAILBACK_WITH_APPROVED_OPERATOR'
    ],
    productionGo:false
  };
}

if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
  const read=path=>readFile(new URL(path,import.meta.url),'utf8');
  const report=auditRecoverySourceCompatibility(
    await read('../src/migration-manifest.ts'),
    await read('./cp88-r2-joined-media-restore-qa.mjs'),
    await read('./verify-production-copy-preflight.mjs')
  );
  console.log(JSON.stringify(report));
  // This is an audit of unresolved release work; do not present an exit 0 as
  // a release certificate even if the static source blockers disappear.
  if(report.blockingChecks.length)process.exitCode=2;
}
