import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
 MIGRATION_FILES,migrationNumber,findMigrationNamespaceCollisions,
 assertMigrationNamespaceCompatible,MigrationHistoryError,assertMigrationPrefix
} from '../src/migration-manifest.js';

const posnextEnd='039_supplier_paid_return_receivables.sql';
const names=[
 '040_dealer_control_plane.sql',
 '041_manual_subscription_evidence.sql',
 '042_manual_saas_finance_attestations.sql',
 '043_manual_saas_subscription_allocation_candidates.sql',
 '044_dealer_commission_eligibility_previews.sql',
 '045_manual_saas_settlement_clearing_candidates.sql',
 '046_owner_certified_manual_saas_receipts.sql',
 '047_owner_certified_manual_saas_refunds.sql',
 '048_owner_approved_saas_entitlements.sql',
 '049_saas_refund_review_case_intake.sql',
 '050_saas_settlement_proof_requests.sql',
 '051_saas_settlement_evidence_intake.sql',
 '052_saas_settlement_evidence_independent_review.sql',
 '053_saas_provider_auth_risk_readiness.sql'
] as const;
const oldDealer=[
 '032_dealer_control_plane.sql','033_manual_subscription_evidence.sql',
 '034_manual_saas_finance_attestations.sql',
 '035_manual_saas_subscription_allocation_candidates.sql',
 '036_dealer_commission_eligibility_previews.sql',
 '037_manual_saas_settlement_clearing_candidates.sql',
 '038_owner_certified_manual_saas_receipts.sql',
 '039_owner_certified_manual_saas_refunds.sql',
 '040_owner_approved_saas_entitlements.sql','041_saas_refund_review_case_intake.sql',
 '042_saas_settlement_proof_requests.sql','043_saas_settlement_evidence_intake.sql',
 '044_saas_settlement_evidence_independent_review.sql',
 '045_saas_provider_auth_risk_readiness.sql'
] as const;
const sql=(name:string)=>readFileSync(new URL('../sql/'+name,import.meta.url),'utf8');
// Preserve the original CP80 064-era 60-migration prefix while allowing
// new forward-only migrations to extend the manifest after those 60 files.
const canonical064=MIGRATION_FILES.filter(f=>Number(f.slice(0,3))<=64);

test('CP80 pinned POSNEXT 039 history remains immutable before additive A00 087–092',()=>{
 const index=MIGRATION_FILES.indexOf(posnextEnd);
 assert.equal(index,34);
 // CP80 pins the first 87 files through SQL101, not the length of future releases.
 assert.ok(MIGRATION_FILES.length>=87);
  assert.deepEqual(MIGRATION_FILES.slice(72,87),[
    '087_product_selling_unit_profiles.sql','088_invoice_selling_unit_snapshots.sql',
    '089_physical_pack_allocations.sql','090_mixed_bundle_invoice_snapshots.sql',
    '091_scale_plu_weight_checkout.sql',
    '092_pharmacy_batch_custody.sql',
    '093_pharmacy_supplier_grn_custody.sql','094_pharmacy_partial_original_return.sql',
    '095_showroom_emi.sql','096_customer_invoice_shares.sql',
    '097_electronics_serial.sql','098_customer_invoice_nonrevoking_links.sql',
    '099_pos_transactional_sms.sql','100_pos_sms_restricted_roles.sql',
    '101_commerce_shop_capability_authority.sql']);
 assert.deepEqual(MIGRATION_FILES.slice(35,49),names);
  assert.deepEqual(MIGRATION_FILES.slice(49,51),[
   '054_marketing_consent_events.sql','055_cogs_evidence_sidecar.sql']);
 assert.deepEqual(MIGRATION_FILES.slice(51,60),[
   '056_dealer_platform_acl_lockdown.sql',
   '057_dealer_platform_dedicated_role.sql',
   '058_dealer_verified_identity_lock.sql',
   '059_marketing_consent_authority_row_locks.sql',
    '060_marketing_consent_generic_writer_lockdown.sql',
    '061_auth_session_writer_boundary.sql',
    '062_auth_identity_control_acl_lockdown.sql',
    '063_consent_authenticated_writer.sql',
    '064_membership_row_lock_anchor.sql']);
 assert.equal(MIGRATION_FILES[60],'065_g11_coupon_financial_ledger.sql');
 assert.equal(MIGRATION_FILES[61],'066_storefront_requests.sql');
 assert.equal(MIGRATION_FILES[62],'067_warranty_management.sql');
 assert.equal(MIGRATION_FILES[63],'068_g07_cycle_count.sql');
 assert.equal(MIGRATION_FILES[64],'069_g08_product_variants.sql');
 assert.equal(MIGRATION_FILES[65],'080_product_manufacturer_barcode_aliases.sql');
 assert.equal(MIGRATION_FILES[66],'081_retail_smart_pack_groups.sql');
 assert.deepEqual(MIGRATION_FILES.slice(67,72),[
  '082_storefront_courier.sql','083_storefront_custom_domains.sql',
  '084_merchant_pathao_courier.sql','085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql']);
 assert.deepEqual(MIGRATION_FILES.slice(80,87),[
    '095_showroom_emi.sql','096_customer_invoice_shares.sql',
    '097_electronics_serial.sql','098_customer_invoice_nonrevoking_links.sql',
    '099_pos_transactional_sms.sql','100_pos_sms_restricted_roles.sql',
    '101_commerce_shop_capability_authority.sql']);
  for(const name of MIGRATION_FILES.slice(72,87)){
  assert.ok(sql(name).length>100,name);
  assert.doesNotMatch(sql(name),/DROP\s+TABLE|TRUNCATE/i);
 }
 assert.deepEqual(MIGRATION_FILES.map(migrationNumber),
  [...MIGRATION_FILES.map(migrationNumber)].sort((a,b)=>a-b));
 assert.equal(new Set(MIGRATION_FILES.map(migrationNumber)).size,MIGRATION_FILES.length);
});
test('CP80 14 appended SQL files are present and none destructively overwrite POSNEXT history',()=>{
 for(const name of names){
   const contents=sql(name);
   assert.ok(contents.length>200,name);
   assert.doesNotMatch(contents,/\bDROP\s+TABLE\b|\bTRUNCATE\b/i);
 }
 assert.match(sql(names[0]),/CREATE TABLE dealers/);
 assert.match(sql(names.at(-1)!),/saas_settlement_provider_auth_readiness/);
});
test('CP80 exact-mapping refuses the old Dealer-only 032–045 ledger',()=>{
 assert.deepEqual(findMigrationNamespaceCollisions(MIGRATION_FILES,oldDealer)
  .map(v=>v.version),Array.from({length:14},(_,i)=>i+32));
 assert.throws(()=>assertMigrationNamespaceCompatible(MIGRATION_FILES,oldDealer),
  e=>e instanceof MigrationHistoryError&&e.reason==='MIGRATION_NAMESPACE_CONFLICT');
});
test('CP80 existing POSNEXT 031 / 039 ledger is a valid prefix and combined replay is no-op',()=>{
 assert.doesNotThrow(()=>assertMigrationNamespaceCompatible(MIGRATION_FILES,
   MIGRATION_FILES.slice(0,27)));
 assert.doesNotThrow(()=>assertMigrationNamespaceCompatible(MIGRATION_FILES,
   MIGRATION_FILES.slice(0,35)));
 assert.doesNotThrow(()=>assertMigrationNamespaceCompatible(MIGRATION_FILES,
   MIGRATION_FILES));
 assert.doesNotThrow(()=>assertMigrationPrefix(new Set(MIGRATION_FILES.slice(0,35))));
 assert.doesNotThrow(()=>assertMigrationPrefix(new Set(MIGRATION_FILES)));
});
test('CP80 missing historical POSNEXT entry cannot be masked by Dealer append',()=>{
 const fake=new Set(MIGRATION_FILES.slice(0,34));
 fake.add(names[0]);
 assert.throws(()=>assertMigrationPrefix(fake),
  e=>e instanceof MigrationHistoryError&&e.reason==='MIGRATION_HISTORY_GAP');
});
test('CP80 numeric reuse/unknown names are blocked before any schema operations',()=>{
 assert.throws(()=>assertMigrationNamespaceCompatible(
   [...MIGRATION_FILES,'040_shadow_feature.sql'],[]));
 assert.throws(()=>migrationNumber('../bad.sql'),
   e=>e instanceof MigrationHistoryError&&e.reason==='INVALID_MIGRATION_NAME');
});
