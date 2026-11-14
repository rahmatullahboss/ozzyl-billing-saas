import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {auditRecoverySourceCompatibility} from '../scripts/a00-audit-recovery-source-compatibility.mjs';

async function sources(){
  return Promise.all([
    readFile(new URL('../src/migration-manifest.ts',import.meta.url),'utf8'),
    readFile(new URL('../scripts/cp88-r2-joined-media-restore-qa.mjs',import.meta.url),'utf8'),
    readFile(new URL('../scripts/verify-production-copy-preflight.mjs',import.meta.url),'utf8')
  ]);
}
test('A00 source audit retains 51 archive blockers, removes 54 source assumption',async()=>{
  const report=auditRecoverySourceCompatibility(...await sources());
  assert.equal(report.status,'A00_RECOVERY_RELEASE_HOLD');
  assert.equal(report.canonicalCandidateMigrations,65);
  assert.equal(report.historicalCoupon065Index,60);
  assert.deepEqual(report.candidateSuffix,[
    '066_storefront_requests.sql',
    '067_warranty_management.sql',
    '068_g07_cycle_count.sql',
    '069_g08_product_variants.sql'
  ]);
  assert.equal(report.cp88HardcodedLedger,51);
  assert.equal(report.cp88HardcodedReplay,51);
  assert.equal(report.preflightHardcodedManifest,null);
  assert.equal(report.blockingChecks.includes('RESTORED_COPY_LINEAGE_GUARD_MISSING'),false);
  assert.equal(report.blockingChecks.includes('RESTORE_ROLE_BOOTSTRAP_INCOMPLETE'),false);
  assert.deepEqual(report.restrictedRestoreGroupsNotProven,[]);
  assert.equal(report.productionGo,false);
  assert.equal(report.independentR2Read,false);
});
test('A00 missing executable role-bootstrap readback fails closed',async()=>{
  const [manifest,cp88,copy]=await sources();
  const r=auditRecoverySourceCompatibility(manifest,cp88,
    copy.replace('verifyRestrictedRestoreRoleEvidence(client)','omittedRoleVerification'));
  assert.ok(r.blockingChecks.includes('RESTORE_ROLE_BOOTSTRAP_INCOMPLETE'));
  assert.equal(r.productionGo,false);
});
test('A00 missing exact Dealer lineage guard fails closed',async()=>{
  const [manifest,cp88,copy]=await sources();
  const r=auditRecoverySourceCompatibility(manifest,cp88,
    copy.replace('assertDealerRecoveryLineage(MIGRATION_FILES)',
      'removedDealerLineageGuard'));
  assert.ok(r.blockingChecks.includes('RESTORED_COPY_LINEAGE_GUARD_MISSING'));
  assert.equal(r.productionGo,false);
});
test('A00 requires archive prefix proof before any migration replay',async()=>{
  const [manifest,cp88,copy]=await sources();
  const r=auditRecoverySourceCompatibility(manifest,
    cp88.replace('db.preUpgradeArchivePrefixSha256Parity!==true','notChecked'),
    copy.replace('verifyRestoredArchiveMigrationPrefix(','omittedPrefix('));
  assert.ok(r.blockingChecks.includes('RESTORE_CHECKSUM_OR_REPLAY_GUARD_MISSING'));
  assert.equal(r.productionGo,false);
});
test('A00 checksum guard absence remains visible instead of green release',async()=>{
  const [manifest,cp88,copy]=await sources();
  const r=auditRecoverySourceCompatibility(
    manifest,cp88.replace('db.verifiedMigrationSha256Parity!==true','// absent'),
    copy.replace('verifyMigrationLedger(','// absent(')
  );
  assert.ok(r.blockingChecks.includes('RESTORE_CHECKSUM_OR_REPLAY_GUARD_MISSING'));
  assert.equal(r.productionGo,false);
});
test('A00 removing static count mismatch is never itself an R2 certificate',async()=>{
  const [manifest,cp88,copy]=await sources();
  const r=auditRecoverySourceCompatibility(
    manifest,
    cp88.replace('db.verifiedMigrationLedgerEntries!==51',
      'db.verifiedMigrationLedgerEntries!==65')
      .replace('db.secondRunSkipped!==51','db.secondRunSkipped!==65'),
    copy
  );
  assert.equal(r.blockingChecks.includes('CP88_STATIC_RESTORED_LEDGER_COUNT_MISMATCH'),false);
  assert.equal(r.blockingChecks.includes('RESTORED_COPY_LEGACY_MANIFEST_GUARD'),false);
  assert.equal(r.productionGo,false);
  assert.equal(r.independentR2Read,false);
});
