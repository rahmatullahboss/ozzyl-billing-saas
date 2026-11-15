/**
 * A00 CP88 source-only namespace guard for the reviewed 73-file candidate.
 * This is a static lineage check, NOT an archive restore certificate.
 * The independent SQL-ledger SHA256 verifier still checks each restored
 * archive checksum before/after its forward-only upgrade.
 */
const CANONICAL_040_085=Object.freeze([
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
 '054_marketing_consent_events.sql',
 '055_cogs_evidence_sidecar.sql',
 '056_dealer_platform_acl_lockdown.sql',
 '057_dealer_platform_dedicated_role.sql',
 '058_dealer_verified_identity_lock.sql',
 '059_marketing_consent_authority_row_locks.sql',
 '060_marketing_consent_generic_writer_lockdown.sql',
 '061_auth_session_writer_boundary.sql',
 '062_auth_identity_control_acl_lockdown.sql',
 '063_consent_authenticated_writer.sql',
 '064_membership_row_lock_anchor.sql',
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
 '085_courier_environment_evidence.sql'
]);

export function assertDealerRecoveryLineage(manifest){
 if(!Array.isArray(manifest)||manifest.length!==73||
    CANONICAL_040_085.length!==36||
    (manifest[71]!=='086_auth_session_delete_lockdown.sql')||
    (manifest[72]!=='087_product_sale_units.sql')||
    new Set(manifest).size!==manifest.length)
   throw Error('RESTORE_CANONICAL_MANIFEST_LENGTH_OR_DUPLICATE');
 for(let i=0;i<CANONICAL_040_085.length;i++){
   if(manifest[35+i]!==CANONICAL_040_085[i])
     throw Error('RESTORE_CANONICAL_DEALER_SECURITY_SUFFIX_MISMATCH');
 }
 return Object.freeze([...CANONICAL_040_085.slice(0,14)]);
}
