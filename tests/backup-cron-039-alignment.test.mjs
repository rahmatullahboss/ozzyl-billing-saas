import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcile039Backup} from '../scripts/align-billing-039-backup-cron.mjs';
const backupMarker='# ozzyl-billing-production-offsite-backup';
const watchMarker='# OZZYL-BILLING-WATCHDOG-20261105';
const suffix=' && mkdir -p logs && chmod 700 logs && PATH=/home/user/.local/bin:/usr/bin:/bin /usr/bin/node --env-file=.env.production scripts/backup-offsite.mjs >> logs/offsite-backup.log 2>&1';
const old='25 3 * * * cd /data/pos/ozzyl-billing-live-20261106'+suffix;
const next='25 3 * * * cd /data/pos/ozzyl-billing-release-039-20261110'+suffix;
const watch='10 */2 * * * cd /data/pos/ozzyl-billing-discount-live-20261106 && umask 077 && BILLING_ALERT_TO=contact@ozzyl.com /usr/bin/node --env-file=.env.production /data/pos/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs >> logs/backup-watchdog.log 2>&1';
const unrelated='* * * * * /usr/bin/python3 /home/user/.local/bin/hms-search-watchdog.py --run';
const fixture=[unrelated,backupMarker,old,watchMarker,watch,''].join('\n');
test('old canonical cron is updated only in Billing backup checkout path',()=>{
 const x=reconcile039Backup(fixture);
 assert.equal(x.changed,true);assert.ok(x.content.includes(next));
 assert.ok(x.content.includes(watch));assert.ok(x.content.includes(unrelated));
 assert.ok(!x.content.includes(old));
});
test('already aligned cron is an idempotent no-op',()=>{
 const x=reconcile039Backup(fixture);
 const y=reconcile039Backup(x.content);
 assert.equal(y.changed,false);assert.equal(y.content,x.content);
});
test('duplicate Billing backup marker fails closed',()=>{
 assert.throws(()=>reconcile039Backup(fixture+'\n'+backupMarker),/missing or duplicated/i);
});
test('unknown/tampered backup schedule fails closed',()=>{
 assert.throws(()=>reconcile039Backup(fixture.replace('25 3 * * *','*/5 * * * *')),/Unexpected Billing backup job/);
});
test('unknown backup checkout fails closed',()=>{
 assert.throws(()=>reconcile039Backup(fixture.replace('ozzyl-billing-live-20261106','ozzyl-billing-wrong-20261106')),/Unexpected Billing backup job/);
});
test('missing watchdog fails closed',()=>{
 assert.throws(()=>reconcile039Backup(fixture.replace(watch,'')),/Unexpected\/duplicate Billing watchdog/);
});
test('modified watchdog recipient fails closed',()=>{
 assert.throws(()=>reconcile039Backup(fixture.replace('BILLING_ALERT_TO=contact@ozzyl.com','BILLING_ALERT_TO=attacker@example.com')),/Unexpected\/duplicate Billing watchdog/);
});
test('duplicate watchdog marker fails closed',()=>{
 assert.throws(()=>reconcile039Backup(fixture+'\n'+watchMarker),/missing or duplicated/i);
});
test('invalid crontab types fail closed',()=>{
 assert.throws(()=>reconcile039Backup(null),/Invalid crontab/);
});
