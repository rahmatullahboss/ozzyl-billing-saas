/** A13 production operator-source audit: READ-ONLY. No secrets, R2, DB, cron writes. */
import {readFile,lstat,realpath} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {extractScheduledBackupRoot,inspectBackupExecutorLineage,joinedBackupFreshness}
  from './a13-backup-executor-policy.mjs';

if(process.env.A13_BACKUP_EXECUTOR_READONLY!=='YES')
 throw Error('A13_BACKUP_EXECUTOR_EXPLICIT_READONLY_OPT_IN_REQUIRED');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const run=(command,args,cwd=root)=>{
 const r=spawnSync(command,args,{cwd,encoding:'utf8',timeout:15000,maxBuffer:512*1024});
 if(r.error||r.status!==0)throw Error('A13_BACKUP_OPERATOR_READONLY_METADATA_UNAVAILABLE');
 return r.stdout.trim();
};
const cron=run('crontab',['-l']);
const scheduledRoot=extractScheduledBackupRoot(cron);
if(await realpath(scheduledRoot)!==scheduledRoot||
   !(await lstat(scheduledRoot)).isDirectory())
 throw Error('A13_BACKUP_SCHEDULED_ROOT_NOT_CANONICAL');
const safeSource=async(base,path)=>{
 const file=join(base,'scripts',path);
 const stat=await lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size<100||stat.size>512*1024)
   throw Error('A13_BACKUP_SCRIPT_NOT_REGULAR_OR_UNEXPECTED_SIZE');
 return readFile(file,'utf8');
};
const [scheduledBackupSource,scheduledRestoreSource,
       candidateBackupSource,candidateRestoreSource]=await Promise.all([
 safeSource(scheduledRoot,'backup-offsite.mjs'),
 safeSource(scheduledRoot,'pilot-restore-check.mjs'),
 safeSource(root,'backup-offsite.mjs'),
 safeSource(root,'pilot-restore-check.mjs')
]);
const state=inspectBackupExecutorLineage({
 scheduledBackupSource,scheduledRestoreSource,
 candidateBackupSource,candidateRestoreSource
});
const scheduledGitSha=run('git',['rev-parse','HEAD'],scheduledRoot);
const candidateGitSha=run('git',['rev-parse','HEAD'],root);
const logPath=join(scheduledRoot,'logs','offsite-backup.log');
const logStat=await lstat(logPath);
if(!logStat.isFile()||logStat.isSymbolicLink()||logStat.size>4*1024*1024)
 throw Error('A13_BACKUP_LOG_PATH_UNSAFE');
const logText=await readFile(logPath,'utf8');
const markers=[...logText.matchAll(/OFFSITE BACKUP PASS ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm bytes \d+ R2 download checksum MATCH; (?:isolated )?PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+)/g)];
const last=markers.at(-1);
const timestamp=last?.[1]?.replace(/T(\d{2})-(\d{2})-(\d{2})\./,'T$1:$2:$3.');
const epoch=timestamp?Date.parse(timestamp):NaN;
const stage=/at file:\/\/[^\n]+\/scripts\/backup-offsite\.mjs:39:16/.test(logText)
 ? 'POST_R2_DB_PILOT_RESTORE_CHECK_EXIT_NONZERO':'UNDETERMINED_BY_PROTECTED_LOG';
const freshness=joinedBackupFreshness(Number.isFinite(epoch)?new Date(epoch).toISOString():null);
const outcome={
 status:state.sourceDrift?'SCHEDULED_SOURCE_DRIFT_HOLD':
    freshness.fresh?'SCHEDULED_SOURCE_MATCH':'SCHEDULED_BACKUP_STALE_HOLD',
 observedAtUtc:new Date().toISOString(),
 scheduledGitSha,
 inspectedCandidateGitSha:candidateGitSha,
 scheduledRootName:scheduledRoot.split('/').at(-1),
 ...state,
 lastCompletedJoinedMarkerUtc:Number.isFinite(epoch)?new Date(epoch).toISOString():null,
 lastCompletedMarkerMediaObjects:last?Number(last[2]):null,
 lastCompletedMarkerDbReferences:last?Number(last[3]):null,
  latestJoinedBackupFresh:freshness.fresh,
  lastScheduledBackupDueSinceUtc:freshness.requiredSinceUtc,
 has14NovCompleteJoinedMarker:markers.some(m=>m[1].startsWith('2026-11-14')),
 failureStage:stage,
 deepestPgRestoreErrorTextUnavailable:true,
 staticCompatibilityRootCauseProven:state.hasConfirmedSourceLevelMigrationIncompatibility,
 actualPgRestoreExceptionMessageCaptured:false,
 actualIndependentR2RecoveryCertified:false,
 activeCronModified:false,protectedCredentialsRead:false
};
console.log(JSON.stringify(outcome));
if(state.sourceDrift||!outcome.latestJoinedBackupFresh)process.exitCode=2;