/** Ozzyl SaaS schema migration manifest. Historical files must remain immutable.
 * A first upgrade from the legacy replay runner is baselined only after verifying
 * canonical marker tables/columns: no old SQL replays against a live schema.
 */
export const MIGRATION_FILES=[
  '001_init.sql','002_platform.sql','003_identity.sql','005_catalog_receipts.sql',
  '006_stock_barcodes.sql','007_invoice_templates.sql','008_subscription_control.sql',
  '009_google_identity.sql','010_expense_management.sql','011_retail_catalog.sql',
  '012_product_media.sql','013_stock_intelligence.sql','014_audit_ip.sql',
  '015_refund_records.sql','016_tax_policy.sql','020_print_profile.sql',
  '021_invoice_discount.sql','022_customer_management.sql','023_order_delivery_credit.sql',
  '024_invoice_counter_rls.sql','025_tracked_order_returns.sql',
  '026_tracked_full_return_safety.sql','027_tracked_partial_return_events.sql',
  '028_catalog_sku_normalized_unique.sql',
  '029_catalog_measured_units.sql',
  '030_supplier_purchase_drafts.sql',
  '031_label_print_preferences.sql',
  '032_purchase_goods_receiving.sql',
  '033_purchase_supplier_payables.sql',
  '034_walkin_full_paid_policy.sql',
  '035_purchase_supplier_returns.sql',
  '036_cashier_drawer_shifts.sql',
  '037_cash_drawer_source_guard.sql',
  '038_physical_cash_refund_evidence.sql',
  '039_supplier_paid_return_receivables.sql',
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
  '053_saas_provider_auth_risk_readiness.sql',
  // A00 RI-07 and RI-05 additive migrations after Dealer's immutable 040–053.
  '054_marketing_consent_events.sql',
  '055_cogs_evidence_sidecar.sql',
  '056_dealer_platform_acl_lockdown.sql',
  '057_dealer_platform_dedicated_role.sql',
  '058_dealer_verified_identity_lock.sql',
  // Canonical CP86 consent authority row locks; 054 schema unchanged.
  '059_marketing_consent_authority_row_locks.sql',
  // Candidate G11 containment until authenticated consent writer is reviewed.
  '060_marketing_consent_generic_writer_lockdown.sql',
  // Provisional auth containment; A00 migration namespace/release HOLD.
  '061_auth_session_writer_boundary.sql',
  '062_auth_identity_control_acl_lockdown.sql',
  '063_consent_authenticated_writer.sql',
  '064_membership_row_lock_anchor.sql',
  // Historical canonical lineage: do not rewrite or reuse these file identities.
  '065_g11_coupon_financial_ledger.sql',
  '066_storefront_requests.sql',
  '067_warranty_management.sql',
  '068_g07_cycle_count.sql',
  '069_g08_product_variants.sql',
  '080_product_manufacturer_barcode_aliases.sql',
  '081_retail_smart_pack_groups.sql',
  // A00 RESERVATION PENDING: forward-only courier/domain SQL candidates after 081.
  // Never apply to live PG until A00 approves 082–085 namespace and release gates.
  '082_storefront_courier.sql',
  '083_storefront_custom_domains.sql',
  '084_merchant_pathao_courier.sql',
  '085_courier_environment_evidence.sql',
  // 086: lock generic session DELETE; Auth Control remains the sole remover.
  '086_auth_session_delete_lockdown.sql',
  // 087–094: MUS, stock packs, scale and independently approved pharmacy custody.
  '087_product_selling_unit_profiles.sql',
  '088_invoice_selling_unit_snapshots.sql',
  '089_physical_pack_allocations.sql',
  '090_mixed_bundle_invoice_snapshots.sql',
  '091_scale_plu_weight_checkout.sql',
  '092_pharmacy_batch_custody.sql',
  '093_pharmacy_supplier_grn_custody.sql',
  '094_pharmacy_partial_original_return.sql',
  // A00 conditional-only source allocation: exact, byte-identical Electronics
  // candidates formerly proposed at 087–092. Do not apply to ANY existing
  // installation until its complete applied ledger proves this lineage safe.
  // Runtime enrollment/provider flags remain OFF; registry is not authorization.
  '095_showroom_emi.sql',
  '096_customer_invoice_shares.sql',
  '097_electronics_serial.sql',
  '098_customer_invoice_nonrevoking_links.sql',
  '099_pos_transactional_sms.sql',
  '100_pos_sms_restricted_roles.sql',
  // A00 shop-authoritative, audited, default-off commerce module enrollment.
  // Source candidate: requires installed-ledger reconciliation before rollout.
  '101_commerce_shop_capability_authority.sql'
] as const;
export type MigrationFile=typeof MIGRATION_FILES[number];
/** Validate irreversible numeric version namespaces before any SQL is applied.
 * A POSNEXT 032_purchase_*.sql record is NOT Dealer 032_dealer_*.sql;
 * they must never be treated as the same migration or silently renumbered.
 * A future combined lineage needs a separately reviewed forward-only plan.
 */
export function migrationNumber(filename:string):number{
  const match=/^([0-9]{3})_[a-z0-9_]+\.sql$/.exec(filename);
  if(!match)throw new MigrationHistoryError('INVALID_MIGRATION_NAME',
    'Unexpected SQL migration filename '+filename);
  return Number(match[1]);
}
export type MigrationNamespaceCollision={
  version:number;
  expected:string;
  conflicting:string;
};
export function findMigrationNamespaceCollisions(
  manifest:ReadonlyArray<string>,other:ReadonlyArray<string>
):MigrationNamespaceCollision[]{
  const own=new Map<number,string>();
  const conflicts:MigrationNamespaceCollision[]=[];
  for(const filename of manifest){
    const version=migrationNumber(filename);
    const previous=own.get(version);
    if(previous&&previous!==filename)
      conflicts.push({version,expected:previous,conflicting:filename});
    else if(previous)
      conflicts.push({version,expected:previous,conflicting:filename});
    else own.set(version,filename);
  }
  for(const filename of other){
    const version=migrationNumber(filename);
    const expected=own.get(version);
    if(expected&&expected!==filename)
      conflicts.push({version,expected,conflicting:filename});
  }
  return conflicts;
}
export function assertMigrationNamespaceCompatible(
  manifest:ReadonlyArray<string>,recorded:ReadonlyArray<string>
):void{
  const conflicts=findMigrationNamespaceCollisions(manifest,recorded);
  if(conflicts.length){
    const first=conflicts[0];
    throw new MigrationHistoryError('MIGRATION_NAMESPACE_CONFLICT',
      'Incompatible migration '+String(first.version).padStart(3,'0')+
      ': source '+first.expected+' vs database '+first.conflicting+
      '. No SQL was applied; reconcile POSNEXT/Dealer lineages explicitly.');
  }
}

/** Guard against silently reapplying missing historical migrations out of order.
 * One already-deployed production lineage is an explicit exception: Barcode 080
 * shipped directly after 065 while 066–069 were still A00-only candidates.
 * The migrator MUST authenticate every existing filename's SQL SHA256 before
 * calling this function. This exception permits exactly 61 original files +
 * the known 080, never another gap, privilege change, or alternate filename.
 * 081 is additive and only applied after verified catch-up of 066–069 in the
 * canonical single transaction; release GO still requires real R2 restore.
 */
export function assertMigrationPrefix(recorded:ReadonlySet<string>):void{
  const earlyBarcode080=
    MIGRATION_FILES.length>=67 &&
    MIGRATION_FILES[60]==='065_g11_coupon_financial_ledger.sql' &&
    MIGRATION_FILES[61]==='066_storefront_requests.sql' &&
    MIGRATION_FILES[62]==='067_warranty_management.sql' &&
    MIGRATION_FILES[63]==='068_g07_cycle_count.sql' &&
    MIGRATION_FILES[64]==='069_g08_product_variants.sql' &&
    MIGRATION_FILES[65]==='080_product_manufacturer_barcode_aliases.sql' &&
    MIGRATION_FILES[66]==='081_retail_smart_pack_groups.sql' &&
    recorded.size===62 &&
    MIGRATION_FILES.slice(0,61).every(name=>recorded.has(name)) &&
    MIGRATION_FILES.slice(61,65).every(name=>!recorded.has(name)) &&
    recorded.has('080_product_manufacturer_barcode_aliases.sql');
  if(earlyBarcode080)return;
  let missingEarlier=false;
  for(const filename of MIGRATION_FILES){
    if(!recorded.has(filename)){missingEarlier=true;continue;}
    if(missingEarlier)throw new MigrationHistoryError('MIGRATION_HISTORY_GAP',
      'A later migration is recorded without an earlier one: '+filename);
  }
}
export class MigrationHistoryError extends Error{
  constructor(public readonly reason:string,message:string){super(message);}
}
export type LegacyMarkers={
  base:boolean;partialBase:boolean;print:boolean;discount:boolean;
  customer:boolean;tracked:boolean;
  expense:boolean;categories:boolean;productMedia:boolean;mediaEvents:boolean;
  refunds:boolean;tax:boolean;stockMovement:boolean;
};
/**
 * Return last historically applied filename index for a transactional baseline.
 * If an existing schema is unexpected, fail rather than blindly skipping SQL.
 */
export function legacyBaselineEnd(m:LegacyMarkers):number{
  if(!m.base){
    if(m.partialBase||m.print||m.discount||m.customer||m.tracked||m.expense||m.categories||m.productMedia||m.mediaEvents||m.refunds||m.tax||m.stockMovement)
      throw new MigrationHistoryError('PARTIAL_SCHEMA','Partially initialized schema; manual reconciliation required');
    return -1; // genuinely empty database
  }
  if(m.partialBase||![m.expense,m.categories,m.productMedia,m.mediaEvents,m.refunds,m.tax,m.stockMovement].every(Boolean))
    throw new MigrationHistoryError('LEGACY_SCHEMA_INCOMPLETE','Retail/finance baseline manifest is incomplete');
  if(!m.print)throw new MigrationHistoryError('UNSUPPORTED_LEGACY_SCHEMA','Existing schema predates Print Profile 020; needs explicit upgrade plan');
  if(m.customer&&!m.discount)throw new MigrationHistoryError('INVALID_HISTORY','Customer schema exists without discount migration');
  if(m.tracked&&!m.customer)throw new MigrationHistoryError('INVALID_HISTORY','Order schema exists without customer migration');
  if(m.tracked)return MIGRATION_FILES.indexOf('023_order_delivery_credit.sql');
  if(m.customer)return MIGRATION_FILES.indexOf('022_customer_management.sql');
  if(m.discount)return MIGRATION_FILES.indexOf('021_invoice_discount.sql');
  return MIGRATION_FILES.indexOf('020_print_profile.sql');
}

