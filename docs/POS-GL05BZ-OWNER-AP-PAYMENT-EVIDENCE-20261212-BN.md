# GL-05BZ — Owner Supplier AP Recorded Payment Evidence (read-only)

**Date:** 2026-12-12. **Purpose:** show Owner a safe, shop-specific recorded supplier payment method census without treating manual entries as externally verified money transfer.

## Source and behavior

Owner Accounting → Supplier AP readiness → **Review Recorded Payment Evidence** fetches new Owner-only GET `/api/shops/:shopId/accounting/supplier-ap-payment-evidence`. This uses existing session + active subscription + shop Owner proof, signed DB token and `REPEATABLE READ READ ONLY`, `Cache-Control: private, no-store`, 7-second statement timeout and 6 requests/minute.

A single PostgreSQL statement scans a maximum of 10,001 recorded `purchase_supplier_payments` rows **restricted to the selected shop**, left joins same-shop Payables and reports only aggregate counts and amounts in integer minor currency units: Cash, `MANUAL_BANK`, `MANUAL_MOBILE`. Invalid evidence includes missing linked Payable, `recorded_only` not true, payment recorded before payable creation and invalid source amounts. No supplier UUIDs, references, bank details or transaction IDs are returned.

- **0 payments:** `NO_RECORDED_SUPPLIER_PAYMENTS`, never certified.
- **1–10,000, internally consistent:** `RECORDED_METHODS_NOT_DISBURSEMENT_VERIFIED`, method count/amount breakdown for recorded evidence only.
- **Contradictory or unsupported source:** `RECORDED_PAYMENT_SOURCE_CONFLICT`, amounts all NULL to prevent relying on incomplete financial totals.
- **10,001+ payments:** `PAYMENT_SCAN_OVERFLOW`, scan incomplete, all counts and amounts NULL (no partial-as-whole inference).

All responses contain `canPostJournal:false`, `bankDisbursementVerified:false`, `cashHandoverVerified:false`, `mobileDisbursementVerified:false`, `supplierSettlementCertified:false`, `approvedMappingVerified:false`. This is not a financial posting gate and does not create an accounting approval, bank settlement or receipt.

## Verified acceptance

- Focused unit negative/positive test **7/7 PASS**: empty, method allocation, source conflict suppression, 10k/10001 limits, malformed/mismatched counts, amount validation and exact shop-scoped read-only SQL.
- Complete Fiscal Chromium on 390px **13/13 PASS**, including new Owner button, Cash/Bank amounts, no POST, no cross-shop data reuse, Owner auth.
- `npm run typecheck` and Vite + API `npm run build` PASS with existing inventory flags.
- Actual Production PostgreSQL statement run in **REPEATABLE READ READ ONLY** with explicit shop filter: `NO_RECORDED_SUPPLIER_PAYMENTS`, `scanLimit:10000`, `canPostJournal:false`, bank verified false. No DB changes.
- Full Supplier AP Financial Posting remains **NO_GO** until genuine merchant AP sources, approved current account mapping, independently signed bank/cash payout attestations and source-linked GL journal/audit reconciliation.

## Cutover boundary

Merge to Main does not change running Production. Source-pin a narrow app-only release against actual live GL05BX image; verify runtime config, paired encrypted DB+media backup/restore marker, canonical 299 SQL receipts, no changes in finance rows and journal privileges, anonymous Owner 401, active Web bundle and rollback before declaring LIVE. Do not deploy unrelated OPS04 HMS import/pharmacy changes from a newer Main.
