/** Test-only A00 migration lineage guard: historical 001-086 is immutable. */
import assert from 'node:assert/strict';

const pinnedAfter64=[
  '065_g11_coupon_financial_ledger.sql',
  '066_storefront_requests.sql',
  '067_warranty_management.sql',
  '068_g07_cycle_count.sql',
  '069_g08_product_variants.sql',
  '080_product_manufacturer_barcode_aliases.sql',
  '081_retail_smart_pack_groups.sql',
  '082_storefront_courier.sql',
  '083_storefront_custom_domains.sql',
  '084_merchant_pathao_courier.sql',
  '085_courier_environment_evidence.sql',
  '086_auth_session_delete_lockdown.sql'
] as const;

const reviewedAdditions=[
  '087_showroom_emi.sql',
  '088_customer_invoice_shares.sql',
  '089_electronics_serial.sql',
  '090_customer_invoice_nonrevoking_links.sql',
  '091_pos_transactional_sms.sql',
  '092_pos_sms_restricted_roles.sql'
] as const;

/**
 * Tests may run on source with independently reviewed forward-only additions,
 * but can never excuse deletion, reordering, replacement or unknown collisions
 * in the committed historical 72-file namespace. This does not approve applying
 * any new migration to production or mark its SQL checksum reviewed.
 */
export function assertA00HistoricalMigrationPrefix(files:readonly string[]):void{
  assert.ok(files.length>=72,'canonical source must preserve all first 72 migrations');
  assert.deepEqual(files.slice(60,72),pinnedAfter64);
  assert.deepEqual(files.slice(72),reviewedAdditions.slice(0,files.length-72),
    'Only explicitly staged forward-only Electronics migration names may follow 086');
  assert.equal(new Set(files).size,files.length,'migration identities must not duplicate');
}
