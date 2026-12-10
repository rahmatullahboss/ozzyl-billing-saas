# GL-05BJ — Supplier AP ↔ GL Source-Linked Reconciliation

**Date:** ১০ ডিসেম্বর ২০২৬। **Workstream:** GL-05. **Base Main:** `108a619d3ef8a9fa442a8e56beedb7429be10ff9`. **Branch:** `task/gl05bj-readonly-source-to-journal-20261210`.

## Design and implementation

- **SQL300:** `300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql` creates Owner-only `g17_supplier_ap_gl_reconcile(shop, receipt)`. It checks original GRN source digest/immutable journal receipt and audit; cash supplier payment journal/drawer links; physical Supplier Return carrying cost, AP-offset and refund claim; cash refund journal/drawer links. It reads **one specific Purchase Receipt** and is bounded by existing SQL294/295 source scan limits.
- It returns exact integer minor-unit figures: original AP, operational recorded AP due, posted AP residual, operational–GL difference, recorded manual bank/mobile payments (NOT independently settled), outstanding source-linked supplier refund claim and counts of missing cash/return/refund journals. **Pending compensating journals are not misrepresented as an unexplained mismatch.**
- Only the new Owner-specific readback function is granted `EXECUTE` to ordinary app DB role; existing private posting functions remain **no app/public execute**, GL generic SELECT/INSERT remain **denied**; no source/bank/audit writes or backfills.
- Owner-only Fastify API: `GET /api/shops/:shopId/accounting/supplier-ap-reconciliation/:receiptId` with session/tenant checks, repeatable-read read-only transaction, 7s SQL timeout, bounded rate limit and `Cache-Control: private, no-store`.
- Mobile-friendly Web UX under Accounting → Inventory Asset → **Supplier AP ↔ GL Reconciliation (Read-only)**. Human enters Receipt ID and explicitly clicks `Reconcile AP / GL`; no posting action. Missing journal numbers and recorded-only bank gap shown without claiming settlement or certified financial statements.
- SQL/HTTP and UI fail closed on malformed amount/count/source-proof and cross-shop access.

## Local QA evidence

- Isolated pcare PostgreSQL 18 fresh canonical migration **286/286 PASS** and same-checksum no-op replay **286/286 PASS**, exact source-created G16 Owner HTTP events. Both Return Loss and Return Gain paths PASS separately.
- Scenario (synthetic **minor units**): Original AP 500; posted cash payment 200; posted return AP offsets 200; recorded manual bank payment 100 without independent bank settlement; posted refund claim 100; received cash refund 60. Recorded due 0, GL AP residual 100, gap 100 (recorded bank-only), outstanding refund claim 40. 5 linked journals; no generic financial writer grants. Missing 1 cash, 2 return and 1 refund journal before posting correctly displayed as pending, not certified or silently settled.
- Authenticated Owner HTTP, anonymous 401, mismatched tenant 403 and missing receipt scenario PASS. SQL300 app-role read grant and private posting no-execute verified.
- Focused pure readback projection unit tests **3/3 PASS**; 390px Chromium **1/1 targeted PASS**; full TypeScript/Web/API build PASS.
- Broader fiscal browser suite **7/9 PASS**: two unrelated older mock fixture expectations in Inventory Asset/Return COGS reject their source proofs. These failures were observed and are not claimed PASS; GL05BJ's focused browser case passed. No GitHub-hosted CI.
- **Release status:** **LIVE_VERIFIED**. SQL300 285→286 canonical Production migration, exact SHA256, protected Owner HTTP readback, healthy `ozzyl-billing:gl05bj-supplier-ap-reconcile-20261210` image and financial writer denied. See [Production Release Receipt](POS-GL05BJ-READONLY-LIVE-RELEASE-20261210-BN.md) for independently observed preflight, first cutover rollback, successful second cutover, live read-only audit and equivalent source tree provenance.

## Financial closure boundary

**Production GL05 financial posting admission remains NO_GO.** No real Supplier AP receipt, mapping or independent bank settlement was present in the previous bounded production audit. A read-only reconciler is not an Owner posting UI. Return Gain/Loss classification still needs an approved accounting policy; external bank settlement claims must have independent verified provider/statement evidence and real merchant source reconciliation before Go-Live.
