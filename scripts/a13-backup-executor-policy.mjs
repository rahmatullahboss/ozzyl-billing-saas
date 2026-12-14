/** A13 read-only backup executor lineage policy, no R2/database/cron mutation. */
import {createHash} from 'node:crypto';

const sha = source=>createHash('sha256').update(source,'utf8').digest('hex');
const PATH=/^\/data\/pos\/ozzyl-billing-[A-Za-z0-9_-]+$/;
export function extractScheduledBackupRoot(cron){
  if(typeof cron!=='string')throw Error('A13_BACKUP_CRON_INPUT_INVALID');
  const active=cron.split(/\r?\n/).map(x=>x.trim())
    .filter(x=>x!==''&&!x.startsWith('#')&&
      x.includes('scripts/backup-offsite.mjs'));
  if(active.length!==1)throw Error('A13_BACKUP_CRON_MISSING_OR_AMBIGUOUS');
  const match=/\bcd\s+(\/data\/pos\/ozzyl-billing-[A-Za-z0-9_-]+)\s*&&/.exec(active[0]);
  if(!match||!PATH.test(match[1])||
    !/\b25\s+3\s+\*\s+\*\s+\*/.test(active[0])||
    !active[0].includes('--env-file=.env.production'))
    throw Error('A13_BACKUP_CRON_UNEXPECTED_SCHEDULE_OR_PATH');
  return match[1];
}
export function inspectBackupExecutorLineage({
  scheduledBackupSource,scheduledRestoreSource,
  candidateBackupSource,candidateRestoreSource
}){
  const sources=[scheduledBackupSource,scheduledRestoreSource,
    candidateBackupSource,candidateRestoreSource];
  if(sources.some(s=>typeof s!=='string'||s.length<100))
    throw Error('A13_BACKUP_SOURCE_INPUT_INVALID');
  const couponRole="'ozzyl_coupon_writer'";
  const secureRestore=s=>s.includes("'pg_restore'")&&
    s.includes("'--exit-on-error'")&&
    !/['"]--no-acl['"]\s*,/.test(s);
  const joined=s=>s.includes('G11_PAIRED_R2_BACKUP_V2')&&
    s.includes('MEDIA RESTORE PASS')&&
    s.includes('mediaMetadataReconciled')&&
    s.includes("r2','object','put")&&
    s.includes("r2','object','get");
  const status={
    scheduledBackupSourceSha256:sha(scheduledBackupSource),
    scheduledRestoreSourceSha256:sha(scheduledRestoreSource),
    candidateBackupSourceSha256:sha(candidateBackupSource),
    candidateRestoreSourceSha256:sha(candidateRestoreSource),
    scheduledHasCoupon065Role:scheduledRestoreSource.includes(couponRole),
    candidateHasCoupon065Role:candidateRestoreSource.includes(couponRole),
    scheduledRestoreRetainsAclAndExitOnError:secureRestore(scheduledRestoreSource),
    candidateRestoreRetainsAclAndExitOnError:secureRestore(candidateRestoreSource),
    scheduledJoinedDbMediaReceipt:joined(scheduledBackupSource),
    candidateJoinedDbMediaReceipt:joined(candidateBackupSource),
    scheduledAndCandidateBackupIdentical:sha(scheduledBackupSource)===sha(candidateBackupSource),
    scheduledAndCandidateRestoreIdentical:sha(scheduledRestoreSource)===sha(candidateRestoreSource)
  };
  if(!status.candidateHasCoupon065Role||
    !status.candidateRestoreRetainsAclAndExitOnError||
    !status.candidateJoinedDbMediaReceipt)
    throw Error('A13_CANDIDATE_BACKUP_SECURITY_REGRESSED');
  return {
    ...status,
    sourceDrift:!status.scheduledAndCandidateBackupIdentical||
      !status.scheduledAndCandidateRestoreIdentical,
    missing065RestoreRole:!status.scheduledHasCoupon065Role,
    missingJoinedDbMediaReceipt:!status.scheduledJoinedDbMediaReceipt,
    hasConfirmedSourceLevelMigrationIncompatibility:
      !status.scheduledHasCoupon065Role&&
      status.candidateHasCoupon065Role&&
      status.scheduledRestoreRetainsAclAndExitOnError,
    archiveRestoredInThisCheck:false,
    backupRunInThisCheck:false,
    productionChanged:false
  };
}

/** Daily 03:25 UTC cadence; only a complete paired DB+private media marker
 * after the most recently due run (+45m grace) counts as fresh.
 */
export function joinedBackupFreshness(markerUtc,now=Date.now()){
  const instant=Date.parse(markerUtc??'');
  if(!Number.isFinite(now)||!Number.isFinite(instant)||instant>now+5*60_000)
    return Object.freeze({fresh:false,latestUtc:null,requiredSinceUtc:null});
  const due=new Date(now);due.setUTCHours(3,25,0,0);
  const required=now<due.getTime()+45*60_000?due.getTime()-86400_000:due.getTime();
  return Object.freeze({fresh:instant>=required,
    latestUtc:new Date(instant).toISOString(),
    requiredSinceUtc:new Date(required).toISOString()});
}

/** Never leak protected stderr or command arguments. */
export function safeBackupFailureCategory(stderr){
  const s=typeof stderr==='string'?stderr:'';
  if(/role\s+(?:"[^"]+"|'[^']+')\s+does not exist/i.test(s))
    return 'PG_RESTORE_ACL_ROLE_MISSING';
  if(/GL04_RESTORE_(?:SCHEMA_OR_ACL_INVALID|DOCUMENT_HASH_OR_REFERENCE_MISMATCH|OWNER_ASSERTION_MISMATCH|PROOF_[A-Z_]+|COUNT_INVALID|SCHEMA_INVALID)\b/.test(s))
    return 'GL04_OPENING_EVIDENCE_RECOVERY_FAILED';
  if(/pg_restore:\s*error:/i.test(s))
    return 'PG_RESTORE_ERROR_UNCLASSIFIED';
  if(/permission denied|EACCES/i.test(s))
    return 'PERMISSION_DENIED';
  if(/No space left on device|ENOSPC/i.test(s))
    return 'STORAGE_FULL';
  if(/connection refused|ECONNREFUSED/i.test(s))
    return 'DB_CONNECTION_REFUSED';
  if(/Docker restore check failed/i.test(s))
    return 'PG_RESTORE_INNER_FAILURE';
  return 'CHILD_EXIT_REASON_NOT_PROVEN';
}