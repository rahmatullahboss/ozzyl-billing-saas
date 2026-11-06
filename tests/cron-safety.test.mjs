import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileWatchdogCron} from '../scripts/align-billing-watchdog-cron.mjs';
const old='/data/pos/ozzyl-billing-discount-live-20261106';
const backup='25 3 * * * cd '+old+' && mkdir -p logs && chmod 700 logs && PATH=/home/user/.local/bin:/usr/bin:/bin /usr/bin/node --env-file=.env.production scripts/backup-offsite.mjs >> logs/offsite-backup.log 2>&1';
const watchdog='10 */2 * * * cd '+old+' && umask 077 && BILLING_ALERT_TO=contact@ozzyl.com /usr/bin/node --env-file=.env.production scripts/backup-watchdog.mjs >> logs/backup-watchdog.log 2>&1';
const lines=['@reboot /bin/sh unrelated','# ozzyl-billing-production-offsite-backup',backup,
  '# OZZYL-BILLING-WATCHDOG-20261105',watchdog,'0 0 * * * /usr/local/bin/another-project',''];
const original=lines.join('\n');
test('replace only watchdog executable without changing backup or unrelated projects',()=>{
  const result=reconcileWatchdogCron(original);
  assert.equal(result.changed,true);
  assert.ok(result.content.includes(backup));
  assert.ok(result.content.includes('0 0 * * * /usr/local/bin/another-project'));
  assert.equal(result.content.split('\n').length,lines.length);
  const changed=result.content.split('\n').filter((x,i)=>x!==lines[i]);
  assert.equal(changed.length,1);
  assert.ok(changed[0].includes('/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs'));
  assert.deepEqual(reconcileWatchdogCron(result.content),{content:result.content,changed:false});
});
test('changed or duplicate Billing jobs fail closed instead of clobbering crontab',()=>{
  assert.throws(()=>reconcileWatchdogCron(original.replace(backup,'25 4 * * * changed')));
  assert.throws(()=>reconcileWatchdogCron(original.replace(watchdog,'10 */2 * * * cd '+old+' custom')));
  assert.throws(()=>reconcileWatchdogCron(original+watchdog+'\n'));
  assert.throws(()=>reconcileWatchdogCron('@reboot irrelevant\n'));
});
