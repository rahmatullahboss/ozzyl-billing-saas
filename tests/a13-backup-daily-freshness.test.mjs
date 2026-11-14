import test from 'node:test';
import assert from 'node:assert/strict';
import {joinedBackupFreshness} from '../scripts/a13-backup-executor-policy.mjs';
const at=x=>Date.parse(x);
test('G20 daily backup freshness follows every UTC 03:25 due run',()=>{
  const fresh='2026-11-15T03:25:03.000Z';
  assert.equal(joinedBackupFreshness(fresh,at('2026-11-15T08:00:00.000Z')).fresh,true);
  assert.equal(joinedBackupFreshness(fresh,at('2026-11-16T04:20:00.000Z')).fresh,false);
  assert.equal(joinedBackupFreshness(fresh,at('2026-11-16T03:40:00.000Z')).fresh,true);
  assert.equal(joinedBackupFreshness('2026-11-13T03:25:01.465Z',
    at('2026-11-14T09:56:00.000Z')).fresh,false);
});
test('G20 never counts invalid or future backup timestamps as fresh',()=>{
  assert.equal(joinedBackupFreshness('not-a-timestamp').fresh,false);
  assert.equal(joinedBackupFreshness('2027-01-01T00:00:00.000Z',
    at('2026-11-14T09:56:00.000Z')).fresh,false);
});
