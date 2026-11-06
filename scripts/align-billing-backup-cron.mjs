// Narrow and opt-in: move only the existing daily Billing backup cron to
// the already production-tested live checkout; keep schedule, logs, env and
// all unrelated crontab lines exactly unchanged.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync,lstatSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const oldRoot='/data/pos/ozzyl-billing-discount-live-20261106';
const liveRoot='/data/pos/ozzyl-billing-live-20261106';
const suffix=' && mkdir -p logs && chmod 700 logs && PATH=/home/user/.local/bin:/usr/bin:/bin /usr/bin/node --env-file=.env.production scripts/backup-offsite.mjs >> logs/offsite-backup.log 2>&1';
const oldJob='25 3 * * * cd '+oldRoot+suffix;
const newJob='25 3 * * * cd '+liveRoot+suffix;
const watchdog='10 */2 * * * cd '+oldRoot+' && umask 077 && BILLING_ALERT_TO=contact@ozzyl.com /usr/bin/node --env-file=.env.production /data/pos/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs >> logs/backup-watchdog.log 2>&1';

export function reconcileBackupCron(crontabText){
  if(typeof crontabText!=='string')throw Error('Invalid crontab input');
  const lines=crontabText.split('\n');
  if(lines.filter(x=>x==='# ozzyl-billing-production-offsite-backup').length!==1||
     lines.filter(x=>x==='# OZZYL-BILLING-WATCHDOG-20261105').length!==1)
    throw Error('Billing backup/watchdog markers missing or duplicated');
  const backupLines=lines.filter(x=>x.startsWith('25 3 * * * cd /data/pos/ozzyl-billing-'));
  if(backupLines.length!==1||![oldJob,newJob].includes(backupLines[0]))
    throw Error('Billing daily backup cron differs from expected safety contract');
  if(lines.filter(x=>x===watchdog).length!==1)
    throw Error('Existing two-hourly Billing watchdog must stay aligned');
  if(backupLines[0]===newJob)return {content:crontabText,changed:false};
  return {content:lines.map(x=>x===oldJob?newJob:x).join('\n'),changed:true};
}

function guardIdenticalDependencies(){
  // No production secrets are read. Only compare canonical real paths.
  for(const f of ['.env.production','logs']){
    const a=realpathSync(oldRoot+'/'+f),b=realpathSync(liveRoot+'/'+f);
    if(a!==b)throw Error('Backup cron '+f+' target changed; refusing new checkout');
  }
  for(const f of [
    'scripts/backup-offsite.mjs','scripts/pilot-backup.mjs',
    'scripts/pilot-restore-check.mjs','scripts/backup-media-offsite.mjs'
  ]){
    for(const root of [oldRoot,liveRoot]){
      const entry=lstatSync(root+'/'+f);
      if(!entry.isFile()||entry.isSymbolicLink())throw Error('Untrusted backup helper file');
    }
    const sha=root=>createHash('sha256').update(readFileSync(root+'/'+f)).digest('hex');
    if(sha(oldRoot)!==sha(liveRoot))throw Error('Backup helper content diverged: '+f);
  }
}
function runCron(args,input){
  const res=spawnSync('crontab',args,{input,encoding:'utf8',timeout:8000,maxBuffer:1024*1024});
  if(res.error||res.status!==0)throw Error('Crontab operation failed safely');
  return res.stdout;
}
async function main(){
  if(process.argv.length>3||(process.argv[2]&&process.argv[2]!=='--apply'))
    throw Error('Use only --apply to update existing daily Billing backup cron');
  const previous=runCron(['-l']);
  const change=reconcileBackupCron(previous);
  guardIdenticalDependencies();
  if(process.argv[2]!=='--apply'){
    console.log(JSON.stringify({status:change.changed?'DRY_RUN_CHANGE_READY':'ALREADY_ALIGNED',
      schedule:'03:25 UTC',watchdogPreserved:true,otherCronsPreserved:true,sharedEnvAndLog:true,identicalBackupHelpers:true}));
    return;
  }
  if(change.changed){
    if(runCron(['-l'])!==previous)throw Error('Concurrent cron edit detected; refusing overwrite');
    runCron(['-'],change.content);
  }
  if(runCron(['-l'])!==change.content)throw Error('Installed cron mismatch after update');
  console.log(JSON.stringify({status:change.changed?'APPLIED':'ALREADY_ALIGNED',
    schedule:'03:25 UTC',runnerRoot:liveRoot,watchdogPreserved:true,otherCronsPreserved:true,
    sharedEnvAndLog:true,identicalBackupHelpers:true}));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
