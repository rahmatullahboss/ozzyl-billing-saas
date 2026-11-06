import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileBackupCron} from '../scripts/align-billing-backup-cron.mjs';
import {reconcileWatchdogCron} from '../scripts/align-billing-watchdog-cron.mjs';
const old='/data/pos/ozzyl-billing-discount-live-20261106';
const live='/data/pos/ozzyl-billing-live-20261106';
const script='/data/pos/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs';
const backup='25 3 * * * cd '+old+' && mkdir -p logs && chmod 700 logs && PATH=/home/user/.local/bin:/usr/bin:/bin /usr/bin/node --env-file=.env.production scripts/backup-offsite.mjs >> logs/offsite-backup.log 2>&1';
const watch='10 */2 * * * cd '+old+' && umask 077 && BILLING_ALERT_TO=contact@ozzyl.com /usr/bin/node --env-file=.env.production '+script+' >> logs/backup-watchdog.log 2>&1';
const original=[
  '@reboot /bin/sh other-project',
  '# ozzyl-billing-production-offsite-backup',
  backup,
  '# OZZYL-BILLING-WATCHDOG-20261105',
  watch,
  '*/5 * * * * /usr/bin/python3 keep-original',
  ''
].join('\n');
test('move daily backup to current live checkout without touching schedule, watchdog, other crons',()=>{
  const result=reconcileBackupCron(original);
  assert.equal(result.changed,true);
  const prior=original.split('\n'),next=result.content.split('\n');
  assert.equal(next.length,prior.length);
  assert.equal(next.filter((x,i)=>x!==prior[i]).length,1);
  assert.equal(next[2],backup.replace(old,live));
  assert.equal(next[4],watch);
  assert.equal(next[5],prior[5]);
  assert.deepEqual(reconcileBackupCron(result.content),{changed:false,content:result.content});
  assert.deepEqual(reconcileWatchdogCron(result.content),{changed:false,content:result.content});
});
test('missing/duplicated or tampered Billing backup/watchdog cron fails closed',()=>{
  assert.throws(()=>reconcileBackupCron(original.replace(backup,'25 4 * * * cd '+old+' altered')));
  assert.throws(()=>reconcileBackupCron(original.replace(watch,'10 */2 * * * cd '+old+' changed')));
  assert.throws(()=>reconcileBackupCron(original+backup+'\n'));
  assert.throws(()=>reconcileBackupCron(original.replace('# ozzyl-billing-production-offsite-backup','')));
});
