/**
 * One-time narrow production operations switch:
 * use the independently tested 039 recovery-aware backup runner without
 * touching the working app container, watchdog job, other crons, or secrets.
 * --check is read-only. --apply requires an explicit owner release flag.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {realpathSync,lstatSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const oldRoot='/data/pos/ozzyl-billing-live-20261106';
const newRoot='/data/pos/ozzyl-billing-release-039-20261110';
const argsuffix=' && mkdir -p logs && chmod 700 logs && PATH=/home/user/.local/bin:/usr/bin:/bin /usr/bin/node --env-file=.env.production scripts/backup-offsite.mjs >> logs/offsite-backup.log 2>&1';
const oldJob='25 3 * * * cd '+oldRoot+argsuffix;
const newJob='25 3 * * * cd '+newRoot+argsuffix;
const backupMarker='# ozzyl-billing-production-offsite-backup';
const watchdogMarker='# OZZYL-BILLING-WATCHDOG-20261105';
const watchdogJob='10 */2 * * * cd /data/pos/ozzyl-billing-discount-live-20261106 && umask 077 && BILLING_ALERT_TO=contact@ozzyl.com /usr/bin/node --env-file=.env.production /data/pos/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs >> logs/backup-watchdog.log 2>&1';

export function reconcile039Backup(cron){
 if(typeof cron!=='string')throw Error('Invalid crontab text');
 const lines=cron.split('\n');
 if(lines.filter(x=>x===backupMarker).length!==1||
   lines.filter(x=>x===watchdogMarker).length!==1)
  throw Error('Missing or duplicated Billing cron markers');
 const backup=lines.filter(x=>x.startsWith('25 3 * * * cd /data/pos/ozzyl-billing-'));
 if(backup.length!==1||![oldJob,newJob].includes(backup[0]))
  throw Error('Unexpected Billing backup job: fail closed');
 if(lines.filter(x=>x===watchdogJob).length!==1)
  throw Error('Unexpected/duplicate Billing watchdog: fail closed');
 return {content:lines.map(x=>x===oldJob?newJob:x).join('\n'),
  changed:backup[0]===oldJob};
}
function crontab(args,input){
 const r=spawnSync('crontab',args,{encoding:'utf8',input,timeout:10000,maxBuffer:512*1024});
 if(r.error||r.status!==0)throw Error('Crontab command failed, exit='+String(r.status));
 return r.stdout;
}
function guard(){
 const envPaths=[oldRoot+'/.env.production',newRoot+'/.env.production'];
 const logPaths=[oldRoot+'/logs',newRoot+'/logs',
  '/data/pos/ozzyl-billing-discount-live-20261106/logs'];
 assert.equal(new Set(envPaths.map(p=>realpathSync(p))).size,1,'env target diverged');
 assert.equal(new Set(logPaths.map(p=>realpathSync(p))).size,1,'watchdog/backup log target diverged');
 for(const p of envPaths){
  const info=lstatSync(realpathSync(p));
  assert.ok(info.isFile()&&(info.mode&0o077)===0,'environment secret permission unsafe');
 }
 for(const p of [oldRoot+'/scripts/backup-offsite.mjs',
  newRoot+'/scripts/backup-offsite.mjs',newRoot+'/scripts/pilot-restore-check.mjs',
  newRoot+'/scripts/backup-media-offsite.mjs']){
  const info=lstatSync(p);
  assert.ok(info.isFile()&&!info.isSymbolicLink(),'untrusted backup script');
 }
 assert.ok(readFileSync(newRoot+'/scripts/pilot-restore-check.mjs','utf8')
   .includes('app-grants PASS'),'reviewed ACL-aware restore guard missing');
 const checkout=spawnSync('git',['-C',newRoot,'rev-parse','HEAD'],{encoding:'utf8',timeout:10000});
 assert.equal(checkout.status,0);
 assert.ok(/^[a-f0-9]{40}$/.test(checkout.stdout.trim()),'release source not pinned');
 const ancestry=spawnSync('git',['-C',newRoot,'merge-base','--is-ancestor',
  '32892053065347872641549ddc9a68df629022c8','HEAD'],{timeout:10000});
 assert.equal(ancestry.status,0,'not a certified release-source descendant');
}
async function main(){
 assert.deepEqual(process.argv.slice(2).filter(x=>x!=='--apply'&&x!=='--check'),[],
  'Only --check/--apply');
 const update=process.argv.includes('--apply');
 if(update)assert.equal(process.env.OZZYL_BILLING_CRON_039_OWNER_APPROVED,'true');
 const original=crontab(['-l']);
 const planned=reconcile039Backup(original);
 guard();
 if(!update){
  console.log(JSON.stringify({status:planned.changed?'READY_TO_MOVE_BACKUP_CRON':'ALREADY_ALIGNED',
   schedule:'03:25 UTC',backupSource:newRoot,watchdogUnchanged:true,
   sharedLogs:true,sharedEnv:true,unrelatedCronPreserved:true,liveDatabaseChanged:false}));
  return;
 }
 if(crontab(['-l'])!==original)throw Error('Concurrent crontab edit');
 if(planned.changed)crontab(['-'],planned.content);
 const updated=crontab(['-l']);
 if(updated!==planned.content){
  // Do not overwrite someone else's intervening change.
  if(updated!==original)throw Error('Cron postcheck mismatch: manual reconciliation required');
  throw Error('Cron update was not applied');
 }
 console.log(JSON.stringify({status:planned.changed?'APPLIED':'ALREADY_ALIGNED',
   schedule:'03:25 UTC',backupSource:newRoot,watchdogUnchanged:true,
   sharedLogs:true,sharedEnv:true,unrelatedCronPreserved:true,
   liveDatabaseChanged:false}));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
 await main();
