# Agent E — owner-authorized exact pharmacy reservation expiry (2026-11-22)

Parent e1b0564465e8cd903c07ebe6de5f2e15e8b1abff. Fetched main bf792fff7ca4bcc079bc652b1770ef7f2d347340, D 827a2abcc17b78388662d6907e7e942fc372b880, C 91b29661752c8725c8b7ea6b942609d1ac9d0756, A cb8885e903c12a1f69153168e87feb4ed61132e9. Not merged.
- Existing owner auto-expiry plus scoped worker and retry controls retained. Install original tracked order, finance origin guard, opening certification, least privilege authorization helper, reservation expiry, owner automatic expiry and worker-scope candidate before pharmacy reservation and new expiry patch. Existing original owner function eligibility admits only plain PCS medicine with exact current claims and original immutable reserve event. No new worker grant, no second physical writer; no grant to app on worker operations. Existing original release attribution handles held/recalled lots without changing physical stock or permitting dispensing.
- Fresh disposable PostgreSQL 18 migration: 87 numbered + 24 unnumbered successfully applied (two attempted out-of-order dependency migrations transactionally rolled back, corrected by applying their original prerequisites). Final fresh database includes all previous pharmacy return candidates and original finance/expiry dependencies. The tested 24 candidate list in application order:
  1. UNNUMBERED_PHARMACY_POST094_CUSTODY_SAFETY
  2. UNNUMBERED_PHARMACY_EXACT_PARTIAL_RETURN
  3. g16_location_runtime
  4. g16_active_immediate_sale
  5. g16_original_grn
  6. UNNUMBERED_PHARMACY_G16_GRN_FEFO
  7. UNNUMBERED_PHARMACY_G16_EXACT_TRANSFER
  8. UNNUMBERED_PHARMACY_G16_QUARANTINE_RECEIPT
  9. UNNUMBERED_PHARMACY_MANUFACTURER_GRN_COST
  10. UNNUMBERED_PHARMACY_G16_LOCATED_DISPOSAL
  11. UNNUMBERED_PHARMACY_G16_TRANSIT_LOSS
  12. g16_original_supplier_return
  13. UNNUMBERED_PHARMACY_G16_SUPPLIER_RETURN
  14. g16_tracked_order
  15. g16_original_reservation_expiry
  16. g16_finance_origin_guard
  17. g16_opening_certification
  18. g16_authorization_helper_least_privilege
  19. g16_owner_authorized_auto_expiry
  20. g16_expiry_worker_scope_retry
  21. UNNUMBERED_PHARMACY_G16_RESERVATION
  22. g16_original_partial_tracked_return
  23. UNNUMBERED_PHARMACY_G16_CUSTOMER_PARTIAL_RETURN
  24. UNNUMBERED_PHARMACY_G16_AUTO_EXPIRY
- 33/33 real G16 groups PASS including explicit owner consent and deadline, retroactive delegation denial, no direct app worker invocation, no direct worker stock/evidence access, exact recalled claim releases via original authenticated ordinary cancellation. Legacy 23/23 and source 49/49 PASS. No actual dedicated scheduled worker execution after elapsed deadline tested for pharmacy; no worker identity provisioned or test clock/guard changed. Previous API/Web build remains from parent; no application source changed in this checkpoint.
- Remaining shared A00 reconciliation with newer variants, dedicated worker acceptance, immediate refund, cross-location, pack, inspected release, monetary batch cost, browser/Android/hardware and release certification. Production and main unchanged.
