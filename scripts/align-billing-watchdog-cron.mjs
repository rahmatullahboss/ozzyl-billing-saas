// Narrow, opt-in cron repair. Changes ONLY the existing Billing watchdog executable.
// No new cron jobs, no backup rescheduling, no changes to unrelated crontab lines.
import {spawnSync} from 'node:child_process';
import {lstatSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const checkout='/data/pos/ozzyl-billing-discount-live-20261106';
const monitoredScript='/data/pos/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs';
const watchdogOld='10 */2 * * * cd '+checkout+' && umask 077 && BILLING_ALERT_TO=contact@ozzyl.com /usr/bin/node --env-file=.env.production scripts/backup-watchdog.mjs >> logs/backup-watchdog.log 2>&1';
const watchdogNew='10 */2 * * * cd '+checkout+' && umask 077 && BILLING_ALERT_TO=contact@ozzyl.com /usr/bin/node --env-file=.env.production '+monitoredScript+' >> logs/backup-watchdog.log 2>&1';
const backupOld='25 3 * * * cd '+checkout+' && mkdir -p logs && chmod 700 logs && PATH=/home/user/.local/bin:/usr/bin:/bin /usr/bin/node --env-file=.env.production scripts/backup-offsite.mjs >> logs/offsite-backup.log 2>&1';
const backupNew=backupOld.replace(checkout,'/data/pos/ozzyl-billing-live-20261106');
export function reconcileWatchdogCron(crontab){
  if(typeof crontab!=='string'||!crontab.includes('# OZZYL-BILLING-WATCHDOG-20261105')||
      !crontab.includes('# ozzyl-billing-production-offsite-backup'))
    throw Error('Canonical billing cron markers not found');
  const lines=crontab.split('\n');
  if(lines.filter(x=>x===backupOld||x===backupNew).length!==1)
    throw Error('Backup schedule differs; refusing to modify crontab');
  const watchdogJobs=lines.filter(x=>x.startsWith('10 */2 * * * cd '+checkout));
  if(watchdogJobs.length!==1)throw Error('Watchdog job duplicate or missing');
  if(![watchdogOld,watchdogNew].includes(watchdogJobs[0]))throw Error('Unexpected watchdog command; refusing cron mutation');
  if(watchdogJobs[0]===watchdogNew)return {content:crontab,changed:false};
  const updated=lines.map(x=>x===watchdogOld?watchdogNew:x).join('\n');
  return {content:updated,changed:true};
}
function crontab(command,input){
  const result=spawnSync('crontab',command,{encoding:'utf8',input,timeout:8000,maxBuffer:1024*1024});
  if(result.error||result.status!==0)throw Error('Crontab command failed safely');
  return result.stdout;
}
async function main(){
  if(process.argv.length>3 || (process.argv[2]&&process.argv[2]!=='--apply'))
    throw Error('Only --apply is supported');
  const current=crontab(['-l']);
  const change=reconcileWatchdogCron(current);
  if(process.argv[2]!=='--apply'){
    console.log(JSON.stringify({status:change.changed?'DRY_RUN_CHANGE_READY':'ALREADY_ALIGNED',backupSchedulePreserved:true}));
    return;
  }
  const info=lstatSync(monitoredScript);
  if(!info.isFile()||info.isSymbolicLink())throw Error('Reviewed watchdog script is missing or not a regular file');
  if(change.changed){
    // Verify no competing crontab edit has occurred since initial review.
    if(crontab(['-l'])!==current)throw Error('Crontab changed concurrently; retry after review');
    crontab(['-'],change.content);
  }
  if(crontab(['-l'])!==change.content)throw Error('Installed crontab differs from expected review');
  console.log(JSON.stringify({status:change.changed?'APPLIED':'ALREADY_ALIGNED',backupSchedulePreserved:true,
    unrelatedCronLinesPreserved:true,watchdogScript:monitoredScript}));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
