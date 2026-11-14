import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const code=readFileSync(fileURLToPath(new URL(
  '../scripts/verify-production-copy-preflight.mjs',import.meta.url)),'utf8');
test('production-copy preflight derives immutable manifest from checked-in TS text without missing JS import',()=>{
  assert.doesNotMatch(code,/import\s+\{MIGRATION_FILES\}\s+from\s+'\.\.\/src\/migration-manifest\.js'/);
  assert.match(code,/assertDealerRecoveryLineage\(candidateFiles\)/);
  assert.match(code,/verifyRestoredArchiveMigrationPrefix/);
  assert.match(code,/verifyMigrationLedger/);
});
test('production-copy restored ACL reflects 060 deny of generic consent INSERT, but keeps COGS append',()=>{
  assert.match(code,/ag\.consent_ins\|\|!ag\.opening_ins/);
  assert.doesNotMatch(code,/!ag\.consent_ins\|\|!ag\.opening_ins/);
  assert.match(code,/ag\.consent_del\|\|ag\.consent_upd/);
  assert.match(code,/FORCE RLS/);
});
