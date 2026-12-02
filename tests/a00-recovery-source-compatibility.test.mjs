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
test('A00 source-derived CP88 counts have no 51/54 literals yet remain R2 HOLD',async()=>{
  const report=auditRecoverySourceCompatibility(...await sources());
  assert.equal(report.status,'A00_RECOVERY_RELEASE_HOLD');
  assert.equal(report.canonicalCandidateMigrations,87);
  assert.equal(report.historicalCoupon065Index,60);
  assert.deepEqual(report.candidateSuffix,[
    '066_storefront_requests.sql',
    '067_warranty_management.sql',
    '068_g07_cycle_count.sql',
    '069_g08_product_variants.sql',
     '080_product_manufacturer_barcode_aliases.sql',
     '081_retail_smart_pack_groups.sql',
     '082_storefront_courier.sql',
     '083_storefront_custom_domains.sql',
     '084_merchant_pathao_courier.sql',
     '085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql',
     '087_product_selling_unit_profiles.sql','088_invoice_selling_unit_snapshots.sql',
     '089_physical_pack_allocations.sql','090_mixed_bundle_invoice_snapshots.sql',
     '091_scale_plu_weight_checkout.sql','092_pharmacy_batch_custody.sql',
     '093_pharmacy_supplier_grn_custody.sql','094_pharmacy_partial_original_return.sql',
     '095_showroom_emi.sql','096_customer_invoice_shares.sql',
     '097_electronics_serial.sql','098_customer_invoice_nonrevoking_links.sql',
     '099_pos_transactional_sms.sql','100_pos_sms_restricted_roles.sql',
     '101_commerce_shop_capability_authority.sql'
  ]);
  assert.equal(report.cp88HardcodedLedger,null);
  assert.equal(report.cp88HardcodedReplay,null);
  assert.ok(report.blockingChecks.includes('INDEPENDENT_R2_PRIVATE_MEDIA_RESTORE_NOT_PROVEN'));
  assert.equal(report.blockingChecks.includes('CP88_STATIC_RESTORED_LEDGER_COUNT_MISMATCH'),false);
  assert.equal(report.blockingChecks.includes('CP88_STATIC_REPLAY_SKIP_MISMATCH'),false);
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
    copy.replaceAll('assertDealerRecoveryLineage(historicalFiles)',
      'removedDealerLineageGuard'));
  assert.ok(r.blockingChecks.includes('RESTORED_COPY_LINEAGE_GUARD_MISSING'));
  assert.equal(r.productionGo,false);
});
test('A00 requires archive prefix proof before any migration replay',async()=>{
  const [manifest,cp88,copy]=await sources();
  const r=auditRecoverySourceCompatibility(manifest,
    cp88,
    copy.replace('verifyRestoredArchiveMigrationPrefix(','omittedPrefix('));
  assert.ok(r.blockingChecks.includes('RESTORE_CHECKSUM_OR_REPLAY_GUARD_MISSING'));
  assert.equal(r.productionGo,false);
});
test('A00 checksum guard absence remains visible instead of green release',async()=>{
  const [manifest,cp88,copy]=await sources();
  const r=auditRecoverySourceCompatibility(
    manifest,cp88,
    copy.replaceAll('verifyMigrationLedger(','// absent(')
  );
  assert.ok(r.blockingChecks.includes('RESTORE_CHECKSUM_OR_REPLAY_GUARD_MISSING'));
  assert.equal(r.productionGo,false);
});
test('A00 joined receipt policy absent fails closed, and source-only cannot approve R2',async()=>{
  const [manifest,cp88,copy]=await sources();
  const r=auditRecoverySourceCompatibility(
    manifest,
    cp88.replace('assertJoinedRestoredDbReceipt(db,backup,candidateFiles)',
      'missingJoinedReceiptPolicy'),
    copy
  );
  assert.equal(r.blockingChecks.includes('CP88_STATIC_RESTORED_LEDGER_COUNT_MISMATCH'),false);
  assert.equal(r.blockingChecks.includes('RESTORED_COPY_LEGACY_MANIFEST_GUARD'),false);
  assert.ok(r.blockingChecks.includes('RESTORED_JOINED_RECEIPT_POLICY_MISSING'));
  assert.equal(r.productionGo,false);
  assert.equal(r.independentR2Read,false);
  assert.ok(r.blockingChecks.includes('INDEPENDENT_R2_PRIVATE_MEDIA_RESTORE_NOT_PROVEN'));
});
