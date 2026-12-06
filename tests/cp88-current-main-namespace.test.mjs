import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  expectedManifestFiles,expectedMigrationChecksum
} from '../scripts/cp87-backup-evidence.mjs';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const manifest=expectedManifestFiles(read('src/migration-manifest.ts'));
test('CP88 current Main extends (never rewrites) the historical 80-file recovery prefix',()=>{
 assert.ok(manifest.length>=80,'Forward migrations must not truncate historical 80-file prefix');
  assert.deepEqual(manifest.slice(72,80),[
    '087_product_selling_unit_profiles.sql','088_invoice_selling_unit_snapshots.sql',
    '089_physical_pack_allocations.sql','090_mixed_bundle_invoice_snapshots.sql',
    '091_scale_plu_weight_checkout.sql',
    '092_pharmacy_batch_custody.sql',
    '093_pharmacy_supplier_grn_custody.sql','094_pharmacy_partial_original_return.sql']);
 assert.equal(manifest[49],'054_marketing_consent_events.sql');
 assert.equal(manifest[50],'055_cogs_evidence_sidecar.sql');
 assert.deepEqual(manifest.slice(51,60),[
   '056_dealer_platform_acl_lockdown.sql',
   '057_dealer_platform_dedicated_role.sql',
   '058_dealer_verified_identity_lock.sql',
   '059_marketing_consent_authority_row_locks.sql',
   '060_marketing_consent_generic_writer_lockdown.sql',
   '061_auth_session_writer_boundary.sql',
   '062_auth_identity_control_acl_lockdown.sql',
   '063_consent_authenticated_writer.sql',
   '064_membership_row_lock_anchor.sql'
 ]);
 assert.equal(manifest[60],'065_g11_coupon_financial_ledger.sql');
 assert.deepEqual(manifest.slice(61,72),[
   '066_storefront_requests.sql',
   '067_warranty_management.sql',
   '068_g07_cycle_count.sql',
   '069_g08_product_variants.sql',
    '080_product_manufacturer_barcode_aliases.sql',
     '081_retail_smart_pack_groups.sql',
    '082_storefront_courier.sql',
    '083_storefront_custom_domains.sql',
    '084_merchant_pathao_courier.sql',
    '085_courier_environment_evidence.sql','086_auth_session_delete_lockdown.sql'
 ]);
 assert.equal(manifest.includes('054_marketing_consent_event_custody.sql'),false);
 assert.equal(manifest.includes('055_marketing_consent_authority_locks.sql'),false);
 assert.match(expectedMigrationChecksum(read('sql/054_marketing_consent_events.sql')),
   /^[0-9a-f]{64}$/);
 assert.match(expectedMigrationChecksum(read('sql/055_cogs_evidence_sidecar.sql')),
   /^[0-9a-f]{64}$/);
});
test('CP88 restored-copy QA preserves current-main COGS + Consent RLS and grant checks',()=>{
 const s=read('scripts/verify-production-copy-preflight.mjs');
 for(const text of [
   'addedConsentCogsForcedRls:addedRls.rowCount',
   'addedConsentCogsLeastPrivilege:true',
   "has_table_privilege('ozzyl_app','marketing_consent_events','INSERT')",
   "has_table_privilege('ozzyl_app','cogs_opening_evidence','INSERT')",
   'mediaBefore=await mediaReferenceDigest()',
   'productMediaReferenceParityAfterMigration:true',
   'verifyMigrationLedger(',
   'restrictedRestoreRoleBootstrapSql()',
   'verifyRestrictedRestoreRoleEvidence(client)'
 ])assert.ok(s.includes(text),'missing current-main restore guard: '+text);
 assert.ok(s.includes('/^[a-f0-9]{64}\\.webp$/'));
});
test('CP88 no old CP86 authorization SQL may be pulled into the main-based candidate',()=>{
 const m=read('src/migration-manifest.ts');
 assert.doesNotMatch(m,/055_marketing_consent_authority_locks/);
 assert.doesNotMatch(m,/054_marketing_consent_event_custody/);
 assert.match(read('src/app.ts'),/registerMarketingConsentRoutes\(app/);
 assert.match(read('src/app.ts'),/registerCogsEvidenceRoutes\(app/);
});
