import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('G20 operator --apply refuses CI before reading cron or protected production config',()=>{
  const source=fileURLToPath(new URL('../scripts/a13-g20-backup-operator-cutover.mjs',import.meta.url));
  const r=spawnSync(process.execPath,[source,'--apply'],{
    encoding:'utf8',timeout:15000,
    env:{...process.env,CI:'1',A13_G20_OPERATOR_APPROVED:'BACKUP_RESTORE_VERIFIED'}
  });
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/G20_NON_CI_AUTHORIZED_OPERATOR_REQUIRED/);
  assert.doesNotMatch(r.stdout,/PAIRED_BACKUP_AND_CRON_CUTOVER_PASS|OFFSITE BACKUP PASS/);
});
