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
  '101_commerce_shop_capability_authority.sql',
  '102_agent6_forward_g16_location_runtime.sql',
  '103_agent6_forward_g16_active_immediate_sale.sql',
  '104_agent6_forward_g16_finance_origin_guard.sql',
  '105_agent6_forward_g16_tracked_order.sql',
  '106_agent6_forward_g16_original_grn.sql',
  '107_agent6_forward_g16_opening_certification.sql',
  '108_agent6_forward_serial_p0_physical_membership.sql',
  '109_agent6_forward_a00_mus_serial_piece_counts.sql',
  '110_agent6_forward_serial_p0_original_loose_grn.sql',
  '111_agent6_forward_serial_p0_original_sealed_grn.sql',
  '112_agent6_forward_serial_p0_pack_operations.sql',
  '113_agent6_forward_serial_p0_g16_loose_sale.sql',
  '114_agent6_forward_g16_certified_opening_activation.sql',
  '115_agent6_forward_g16_original_supplier_return.sql',
  '116_agent6_forward_g16_original_cycle_count.sql',
  '117_agent6_forward_g16_paid_unhanded_return.sql',
  '118_agent6_forward_g16_cash_shift_handover.sql',
  '119_agent6_forward_g16_count_trigger_acl.sql',
  '120_agent6_forward_g16_original_full_tracked_return.sql',
  '121_agent6_forward_serial_p0_g16_exact_transfer.sql',
  '122_agent6_forward_g16_original_shift_authority.sql',
  '123_agent6_forward_serial_p0_sealed_invoice_groups.sql',
  '124_agent6_forward_serial_p0_sealed_sale_transfer_compat.sql',
  '125_agent6_forward_serial_p0_sealed_full_tracked_return.sql',
  '126_agent6_forward_serial_p0_sealed_return_reclass.sql',
  '127_agent6_forward_serial_p0_sealed_paid_unhanded_return.sql',
  '128_agent6_forward_serial_p0_g16_exact_full_return.sql',
  '129_agent6_forward_serial_p0_g16_exact_supplier_return.sql',
  '130_agent6_forward_serial_p0_g16_quarantine_release.sql',
  '131_agent6_forward_g16_original_partial_tracked_return.sql',
  '132_agent6_forward_g16_original_supplier_cash_settlement.sql',
  '133_agent6_forward_g16_pcs_quarantine.sql',
  '134_agent6_forward_serial_p0_combined_return_custody.sql',
  '135_agent6_forward_g16_original_manual_cash_adjustment.sql',
  '136_agent6_forward_g16_original_multilocation_return.sql',
  '137_agent6_forward_g16_original_reservation_expiry.sql',
  '138_agent6_forward_serial_p0_canonical_mixed_returns.sql',
  '139_agent6_forward_serial_p0_exact_partial_return.sql',
  '140_agent6_forward_a00_exact_partial_nonstock_compat.sql',
  '141_agent6_forward_serial_p0_g16_warranty_repair.sql',
  '142_agent6_forward_a00_nonstock_disposition_compat.sql',
  '143_agent6_forward_g16_original_return_payment_allocation.sql',
  '144_agent6_forward_g16_original_pcs_disposal.sql',
  '145_agent6_forward_g16_closed_reservation_proof_read.sql',
  '146_agent6_forward_serial_p0_immediate_refund.sql',
  '147_agent6_forward_serial_p0_joint_stock_disposal.sql',
  '148_agent6_forward_a00_immediate_refund_stock_disposal_compat.sql',
  '149_agent6_forward_serial_p0_whole_pack_supplier_return.sql',
  '150_agent6_forward_a00_pack_supplier_stock_custody_compat.sql',
  '151_agent6_forward_g16_authorization_helper_least_privilege.sql',
  '152_agent6_forward_g16_owner_authorized_auto_expiry.sql',
  '153_agent6_forward_g16_expiry_worker_scope_retry.sql',
  '154_agent6_forward_a00_sealed_pack_transfer.sql',
  '155_agent6_forward_a00_opened_pack_loose_transfer.sql',
  '156_agent6_forward_a00_sealed_pack_quarantine.sql',
  '157_agent6_forward_a00_pack_quarantine_opened_loose_compat.sql',
  '158_agent6_forward_a00_pack_inspected_release_custody.sql',
  '159_agent6_forward_agent_a_damaged_pack_nonstock_return.sql',
  '160_agent6_forward_serial_p0_g16_warranty_claim_authority.sql',
  '161_agent6_forward_serial_p0_g16_warranty_receipt_key.sql',
  '162_agent6_forward_serial_p0_historical_release_metadata_reconciliation.sql',
  '163_agent6_forward_g16_historical_procurement_proof_read.sql',
  '164_agent6_forward_g16_historical_quarantine_proof_read.sql',
  '165_agent6_forward_g16_historical_cycle_count_proof_read.sql',
  '166_agent6_forward_serial_p0_whole_pack_transfer_loss.sql',
  '167_agent6_forward_g16_historical_customer_return_proof_read.sql',
  '168_agent6_forward_a00_immediate_damaged_pack_refund.sql',
  '169_agent6_forward_a00_g16_pharmacy_origin_location_fefo.sql',
  '170_agent6_forward_serial_p0_g16_warranty_open_receipt.sql',
  '171_agent6_forward_a00_g16_pharmacy_whole_unit_fefo.sql',
  '172_agent6_forward_a00_g16_pharmacy_whole_lot_transfer.sql',
  '173_agent6_forward_agent_a_immediate_mixed_condition_refund.sql',
  '174_agent6_forward_a00_g16_pharmacy_verifier_least_privilege.sql',
  '175_agent6_forward_agent_d_g16_cross_branch_order.sql',
  '176_agent6_forward_agent_c_g16_supplier_noncash_branch.sql',
  '177_agent6_forward_agent_c_g16_immediate_refund_allocation.sql',
  '178_agent6_forward_agent_c_g16_cash_refund_session_branch.sql',
  '179_agent6_forward_a00_pharmacy_manufacturer_grn_cost.sql',
  '180_agent6_forward_agent_a_sealed_pack_shortage.sql',
  '181_agent6_forward_serial_p0_warranty_carryover.sql',
  '182_agent6_forward_agent_d_g16_cross_branch_partial_return.sql',
  '183_agent6_forward_agent_a_damaged_supplier_return.sql',
  '184_agent6_forward_agent_c_g16_required_tracked_refund_allocation.sql',
  '185_agent6_forward_agent_c_g16_pcs_disposal_wac.sql',
  '186_agent6_forward_a00_g16_pharmacy_whole_lot_quarantine.sql',
  '187_agent6_forward_agent_a_nonstock_salvage_inspection.sql',
  '188_agent6_forward_a00_partial_return_cross_branch_nonstock_compat.sql',
  '189_agent6_forward_agent_c_g16_supplier_return_wac.sql',
  '190_agent6_forward_agent_d_g16_cashier_remote_pickup.sql',
  '191_agent6_forward_agent_a_tracked_mixed_pack_return.sql',
  '192_agent6_forward_agent_c_g16_immediate_refund_cost.sql',
  '193_agent6_forward_agent_d_g16_all_remote_issue.sql',
  '194_agent6_forward_agent_a_nonstock_pack_open.sql',
  '195_agent6_forward_agent_a_tracked_nonstock_salvage.sql',
  '196_agent6_forward_agent_c_g16_original_transfer_loss_wac.sql',
  '197_agent6_forward_agent_a_immediate_nonstock_salvage.sql',
  '198_agent6_forward_agent_c_g16_pharmacy_whole_lot_loss_wac.sql',
  '199_agent6_forward_agent_c_g16_pharmacy_located_disposal_wac.sql',
  '200_agent6_forward_agent_c_g16_pharmacy_supplier_return_salvage_wac.sql',
  '201_agent6_forward_a00_pharmacy_supplier_return_verifier_scope.sql',
  '202_agent6_forward_agent_c_g16_pharmacy_damaged_supplier_return.sql',
  '203_agent6_forward_agent_e_g16_located_lot_hold.sql',
  '204_agent6_forward_a00_pharmacy_hold_damaged_supplier_compat.sql',
  '205_agent6_forward_a00_pharmacy_held_lot_relocation.sql',
  '206_agent6_forward_a00_pharmacy_relocated_supplier_return.sql',
  '207_agent6_forward_agent_d_g16_reverse_origin_custody.sql',
  '208_agent6_forward_agent_e_pharmacy_recall_trace_index.sql',
  '209_agent6_forward_g16_payment_correction_non_cash_posting.sql',
  '210_agent6_forward_agent4_pharmacy_recall_manual_contact.sql',
  '211_agent6_forward_g16_payment_method_reclassification.sql',
  '212_agent6_forward_agent1_g16_one_sided_serial_custody.sql',
  '213_agent6_forward_agent3_original_cash_payment_reclassification.sql',
  '214_agent6_forward_agent3_immediate_cash_method_successor.sql',
  '215_agent6_forward_agent4_pharmacy_g16_claims.sql',
  '216_agent6_forward_agent4_pharmacy_g16_handover.sql',
  '217_agent6_forward_agent4_pharmacy_g16_partial_release.sql',
  '218_agent6_forward_agent4_pharmacy_g16_customer_return.sql',
  '219_agent6_forward_agent4_pharmacy_g16_owner_expiry.sql',
  '220_agent6_forward_a00_agent3_cash_drawer_acl_successor.sql',
  '221_agent6_forward_a00_pharmacy_claim_provenance_writer_successor.sql',
  '222_agent6_forward_g10_non_cash_exchange_allocation.sql',
  '223_agent6_forward_agent2_g16_warranty_exchange_source_locks.sql',
  '224_agent6_forward_agent2_g16_warranty_return_commit_fence.sql',
  '225_agent6_forward_agent2_g16_warranty_exchange_resolution.sql',
  '226_agent6_forward_g10_physical_cash_split_evidence.sql',
  '227_agent6_forward_agent2_g10_funded_full_return.sql',
  '228_agent6_forward_agent2_g10_funded_positive_backing.sql',
  '229_agent6_forward_agent3_g16_warranty_paid_source_allocator.sql',
  '230_agent6_forward_agent3_g16_warranty_funded_refund_commit_guard.sql',
  '231_agent6_forward_agent2_g16_claim_funded_same_tx_issuer.sql',
  '232_agent6_forward_agent3_g16_same_tx_funded_cash_downgrade.sql',
  '233_agent6_forward_agent3_g16_original_cash_principal_bridge.sql',
  '234_agent6_forward_agent6_g16_post_funding_refund_guard_forward_successor.sql',
  '235_agent6_forward_agent3_g16_cash_deferred_guard_role.sql',
  '236_agent6_forward_agent6_g16_manual_partial_refund_select_successor.sql',
  '237_agent6_v1_agent09l_rewards_unreserved.sql',
  '238_agent6_v1_agent09l_pricing_unreserved.sql',
  '239_agent6_v1_g11_coupon_eligibility_unreserved.sql',
  '240_agent6_v1_agent09m_g11_marketing_campaigns.sql',
  '241_agent6_v1_agent09m_g11_verified_marketing_m4.sql',
  '242_agent6_v1_agent09m_g11_campaign_completion_m5.sql',
  '243_agent6_v1_g12_held_carts.sql',
  '244_agent6_v1_g13_manual_settlement_reconciliation.sql',
  '245_a00_g11_g16_closed_invoice_read_boundary.sql',
  '246_a00_g11_marketing_scoped_owner_acl.sql',
  '247_a00_pg247_pharmacy_original_return_after_refund_236.sql',
  '248_a00_pg248_serial_partial_return_trusted_writer.sql',
  '249_a00_g16_location_custody_readability.sql',
  '250_storefront_auto_publish.sql',
  '251_shop_business_focus.sql',
  '252_gl_owner_chart_config_only.sql',
  '253_gl_fiscal_calendar_config_only.sql',
  '254_gl_opening_draft_persistence_only.sql',
  '255_gl_opening_reference_review_only.sql',
  '256_gl_payment_mapping_config_only.sql',
  '257_gl_immutable_journal_storage_only.sql',
  '258_gl_revenue_tax_mapping_config_only.sql',
  '259_gl_opening_external_document_fingerprint_only.sql',
  '260_gl_accounting_period_control.sql',
  '261_gl_journal_readonly_reporting.sql',
  '262_gl_immediate_invoice_post_engine_restricted.sql',
  '263_gl_recorded_payment_post_engine_restricted.sql',
  '264_gl_full_immediate_refund_post_engine_restricted.sql',
  '265_gl_opening_document_custody.sql',
  '266_gl_inventory_cogs_mapping_config_only.sql',
  '267_gl_opening_evidence_integrity_readonly.sql',
  '268_gl_owner_source_amount_attestation_only.sql',
  '269_gl_verified_original_cogs_post_engine_restricted.sql',
  '270_gl_cogs_journal_reconciliation_readonly.sql',
  '271_gl_recompute_original_cogs_digest_readonly.sql',
  '272_gl_recompute_original_invoice_digest_readonly.sql',
  '273_gl_inventory_asset_position_readonly.sql',
  '274_gl_full_immediate_cogs_reversal_restricted.sql',
  // OPS-01 G07/G08 restricted Owner Settings; does NOT enable shop features.
  '275_inventory_owner_module_preference.sql',
  '276_gl_cogs_reversal_journal_readback_readonly.sql',
  '277_dealer_commission_policy_settings.sql',
  '278_dealer_contract_variable_percentage.sql',
  '279_platform_subscription_plan_price_sets.sql',
  '280_dealer_portal_verified_member_choices.sql',
  '281_platform_public_effective_subscription_plans.sql',
  '282_shop_subscription_plan_selection_requests.sql',
  '283_platform_unpaid_subscription_requests_reader.sql',
  '284_dealer_public_inquiry_restricted_ingress.sql',
  '285_g15_shop_offline_draft_optin.sql',
  '286_gl_supplier_ap_liability_mapping_config_only.sql',
  '287_gl_verified_original_purchase_ap_post_restricted.sql',
  '288_gl_grn_ap_journal_readback_readonly.sql',
  '289_shop_owner_subscription_lifecycle_readonly.sql',
  '290_platform_plan_renewal_evidence_readonly.sql',
  '291_gl_recompute_original_grn_ap_source_digest_readonly.sql',
  '292_gl_recompute_grn_ap_journal_receipt_readonly.sql',
  '293_platform_subscription_manual_receipt_binding.sql',
  '294_gl_grn_ap_adjustment_recorded_source_readonly.sql',
  '295_gl_grn_ap_supplier_return_carrying_cost_readonly.sql',
  '296_platform_subscription_package_feature_policy.sql',
  '297_owner_subscription_package_evidence_readonly.sql',
  '298_owner_subscription_latest_activation_evidence_readonly.sql',
  '299_gl_supplier_ap_private_cash_return_refund_engines.sql',
  '300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql',
  '301_restaurant_feature_setting.sql',
  '302_restaurant_floor_table.sql',
  '303_restaurant_ticket_scaffold.sql',
  '304_hr_employee_master.sql',
  '305_hr_attendance.sql',
  '306_hr_leave_requests.sql',
  '307_asset_register.sql',
  '308_crm_leads.sql',
  '309_crm_lead_activities.sql',
  '310_budget_plans.sql',
  '311_pharmacy_reference_price_publication.sql',
  '312_pharmacy_batch_printed_mrp.sql',
  '313_pharmacy_reference_binding_suggestions.sql',
  '314_shop_medicine_primary_evidence.sql',
  '315_shop_medicine_evidence_revisions.sql',
  '316_bdmeddata_reference_source.sql',
  '317_hr_leave_decision_integrity.sql',
  '318_hr_duty_roster.sql',
  '319_hr_leave_entitlement.sql',
  '320_hr_payroll_register.sql',
  '321_hr_payroll_expense_links.sql',
  '322_shop_restaurant_business_focus.sql',
  '323_gl_payroll_expense_private_engine.sql',
  '324_gl_payroll_owner_review_post.sql',
  '325_hr_payroll_reviewed_correction.sql',
  '326_restaurant_transactional_activation.sql',
  '327_hr_staff_commission_review.sql',
  '328_hr_effective_salary.sql',
  '329_restaurant_canonical_invoice_link.sql',
  '330_restaurant_kitchen_dispatch_snapshot.sql',
  '331_hr_classified_deductions.sql',
  '332_hr_classified_finance.sql',
  '333_hr_legacy_payroll_reversal_private.sql',
  '334_hr_finance_period_reporting.sql',
  '335_hr_linked_payroll_correction.sql',
  '336_hr_finance_operating_report_access.sql',
  '337_hr_finance_cashflow_event_export.sql',
  '338_hr_employer_contribution.sql',
  '339_restaurant_recipe_preview_mapping.sql',
  '340_gl_tracked_original_journal_readback.sql',
  '341_gl_tracked_original_source_guard.sql',
  '342_gl_tracked_original_pair_writer_private.sql',
  '343_restaurant_preparation_source_evidence.sql',
  '344_restaurant_prepared_stock_source.sql',
  '345_restaurant_prepared_commit_restricted.sql',
  '346_restaurant_prepared_gl_cogs_journal.sql',
  '347_restaurant_prepared_disposition.sql',
  '348_restaurant_prepared_recorded_refund_restricted.sql',
  '349_restaurant_owner_finance_activation.sql',
  '350_g16_restaurant_preparation_location_custody_read.sql',
  '351_off01_offline_devices_and_sync.sql'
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
