# MUS-FINAL — A00 integration handoff (2026-11-16)

## Authority and source
- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Target: `task/mus-final-canonical-integration-20261116`; **DO NOT MERGE main / DO NOT DEPLOY**.
- Current canonical starting main: `58977612f274a9f42e10a4d84e90714545a99ad2`.
- Reviewed MUS source: draft PR #45 at `1bfe5f7dea3145414c5da541d3a6040fab3751e4`, PR #42 at `455dc79dd9617e412b33984ebae9fd816eb7a1c1`, PR #43 at `5f0566b34bbf72fef084b1712bb44573200e50d4`.
- The source candidate was merged **non-force into the isolated task worktree** without conflicts. The five pure-module PRs #55–57 and #60–61 were already on main and were not rebuilt or individually re-applied.
- Candidate includes selling-unit catalog/retail-wholesale prices and barcode, nested conversions, canonical bill/credit/return, immutable invoice snapshots, physical pack and bundle adapters, EAN13 scale, supplier GRN, pharmacy custody migrations, Web/Capacitor UI, and tests.
- Historical SQL 001–086 was not intentionally rewritten. Candidate's A00-numbered 087–094 SQL is **proposal only**, not applied or certified against production; independent Electronics candidate namespace must first be reconciled.

## Fresh same-tree validation
- `npm ci --no-audit --no-fund`: PASS.
- `npm run typecheck`: PASS.
- Targeted MUS, stock, pack, bundle, EAN13, scanner test batch: **91 PASS / 0 FAIL / 0 SKIP**.
- Migration contract, A00 held unit, selected-unit scanner and presentation batch: **50 PASS / 0 FAIL / 0 SKIP**.
- Independent browser MUS-02B desktop/390px mobile HID/receipt/label harness: **2 PASS / 0 FAIL / 0 SKIP**.
- `npm run build`: PASS (pre-existing bundle-size and third-party annotation warnings).
- `npx cap sync android`: PASS; `npm run mobile:android:release:preflight`: PASS (package checks only).
- Additional discount, coupon, migration, historical print, return and stock regressions: **55 PASS / 1 FAIL / 3 SKIP**. The sole fail is `tests/stock.test.ts` because local test DB `127.0.0.1:55492` was unavailable (`ECONNREFUSED`), **not a code assertion failure**. Three skips require dedicated isolated DBs.

## Uncertified acceptance / HOLD
- A disposable PostgreSQL 18 container, bound only to loopback port 55499, was started and removed after verification planning. The migration command was **blocked by the execution safety check**, so **0 fresh PG18 migration runs** and **0 new PG18 RLS/concurrency/stock-conservation acceptance proofs** are claimed for this combined tree.
- Gradle `:app:testDebugUnitTest :app:assembleDebug --offline` **FAIL/ENVIRONMENT**: this checkout has no configured Android SDK (`ANDROID_HOME`/`sdk.dir`). Capacitor preflight and sync do not replace a native build or hardware QA.
- Browser's authenticated Fastify+PG end-to-end scenario was **not** rerun; only the isolated browser fixture passed. Device camera/keyboard scanner, 203-DPI thermal printer, scale, actual merchant Android UAT remain external.
- Pharmacy real dispensing remains OFF pending formal authorized operator/DGDA and batch disposal/returns/hardware certification. Do not enable from this task.
- Bundle + coupon/manual discount/loyalty combinations are intentionally fail-closed by the existing canonical `/bills` handler (`BUNDLE_PRICE_COMBINATION_PENDING`). Selected-unit loyalty pricing also fails closed (`SELLING_UNIT_LOYALTY_CONFLICT`). Do not state full combination parity without design review and finance PG proofs.
- A00 must own shared route and version reservation; 087–094 collide with any as-yet-unmerged Electronics proposals occupying the same numbers. Never renumber already deployed SQL.
- A00 needs fresh disposable PG18 forward/replay with populated older data, least-privilege/tenant RLS, cross-shop, concurrent last-stock checkout, tracked partial returns and cancellation, posted historical snapshots, discount/commission/credit parity, exact browser+native QA, and independent reviewer signoff before any runtime activation.

## Final disposition
**INTEGRATION CANDIDATE / RELEASE HOLD**. This task must not modify canonical main, enable MUS/pharmacy flags, apply SQL to live database, deploy or claim production readiness. The upstream draft PRs remain historical sources; A00 should review the exact task-branch merge commit and either approve its source with further QA or request a narrowly scoped correction.


## Exact modified-file inventory (vs starting main; 117 paths)
### android (7)
- `android/app/build.gradle` — modified
- `android/app/src/main/java/com/ozzyl/billing/OzzylCameraActivity.java` — modified
- `android/app/src/main/java/com/ozzyl/billing/OzzylNativeScannerPlugin.java` — modified
- `android/app/src/main/java/com/ozzyl/billing/OzzylScannerCart.java` — modified
- `android/app/src/main/java/com/ozzyl/billing/OzzylScannerPolicy.java` — modified
- `android/app/src/test/java/com/ozzyl/billing/OzzylScannerCartTest.java` — modified
- `android/app/src/test/java/com/ozzyl/billing/OzzylScannerPolicyTest.java` — modified

### browser-tests (6)
- `browser-tests/mus-a00-actual.config.ts` — added
- `browser-tests/mus-a00-actual.spec.ts` — added
- `browser-tests/mus02b-harness.html` — added
- `browser-tests/mus02b-harness.tsx` — added
- `browser-tests/mus02b.config.ts` — added
- `browser-tests/mus02b.spec.ts` — added

### docs (14)
- `docs/commerce/MULTI-UNIT-SELLING-FOUNDATION-QA-20261115-BN.md` — added
- `docs/commerce/MULTI-UNIT-SELLING-MASTER-20261115-BN.md` — added
- `docs/commerce/MUS-02A-A00-HANDOFF-20261115-BN.md` — added
- `docs/commerce/MUS-02B-A00-HANDOFF-20261115.md` — added
- `docs/commerce/MUS-03-A00-INTEGRATION-HANDOFF-20261115-BN.md` — added
- `docs/commerce/MUS-04-A00-HANDOFF-20261115-BN.md` — added
- `docs/commerce/MUS-A00-API-OWNERSHIP-MIGRATION-FREEZE-20261115.md` — added
- `docs/commerce/MUS-A00-COMBINED-INTEGRATION-HOLD-20261115-BN.md` — added
- `docs/commerce/MUS-A00-INTEGRATION-HANDOFF-20261115-BN.md` — added
- `docs/commerce/MUS-A00-INTEGRATION-STATUS-20261115-BN.md` — added
- `docs/commerce/MUS-FINAL-A00-HANDOFF-20261116-BN.md` — added
- `docs/commerce/MUS-QA-INDEPENDENT-REVIEW-20261115.md` — added
- `docs/commerce/MUS01-A00-INTEGRATION-HANDOFF-20261115-BN.md` — added
- `docs/commerce/UNNUMBERED_MUS01_selling_unit_catalog.sql` — added

### scripts (12)
- `scripts/agent13-f6-pg18-qa.mjs` — modified
- `scripts/g11-coupon065-ledger-proof.mjs` — modified
- `scripts/mus-a00-pg18-checkout-qa.mjs` — added
- `scripts/mus01-pg18-qa.mjs` — added
- `scripts/mus03-bundle-pg18-qa.mjs` — added
- `scripts/mus03-pg18-qa.mjs` — added
- `scripts/mus04-pharmacy-api-pg18-qa.mjs` — added
- `scripts/mus04-pharmacy-pg18-qa.mjs` — added
- `scripts/mus04-scale-pg18-qa.mjs` — added
- `scripts/mus093-grn-pg18-qa.mjs` — added
- `scripts/mus094-partial-original-pg18-qa.mjs` — added
- `scripts/pilot-restore-check.mjs` — modified

### shared (1)
- `shared/order-delivery-contract.ts` — modified

### sql (8)
- `sql/087_product_selling_unit_profiles.sql` — added
- `sql/088_invoice_selling_unit_snapshots.sql` — added
- `sql/089_physical_pack_allocations.sql` — added
- `sql/090_mixed_bundle_invoice_snapshots.sql` — added
- `sql/091_scale_plu_weight_checkout.sql` — added
- `sql/092_pharmacy_batch_custody.sql` — added
- `sql/093_pharmacy_supplier_grn_custody.sql` — added
- `sql/094_pharmacy_partial_original_return.sql` — added

### src (29)
- `src/app.ts` — modified
- `src/commerce/held-cart-contract.ts` — modified
- `src/commerce/held-cart-repository.ts` — modified
- `src/commerce/mus03-bundle-checkout-adapter.ts` — added
- `src/commerce/mus03-bundle-expansion.ts` — added
- `src/commerce/mus03-bundle-routes.ts` — added
- `src/commerce/mus03-pack-routes.ts` — added
- `src/commerce/mus03-pack-transactions.ts` — added
- `src/commerce/mus04-scale-routes.ts` — added
- `src/commerce/mus04-scale-scan.ts` — added
- `src/migration-manifest.ts` — modified
- `src/order-delivery-repository.ts` — modified
- `src/order-delivery-routes.ts` — modified
- `src/order-delivery-schema.ts` — modified
- `src/order-partial-return-preview.ts` — modified
- `src/order-partial-return-repository.ts` — modified
- `src/order-stock-engine.ts` — modified
- `src/pharmacy/batch-routes.ts` — added
- `src/pharmacy/unit-aware-fefo.ts` — added
- `src/retail/catalog-routes.ts` — modified
- `src/retail/purchase-routes.ts` — modified
- `src/retail/purchase-schema.ts` — modified
- `src/retail/selling-unit-repository.ts` — added
- `src/retail/selling-unit-schema.ts` — added
- `src/retail/supplier-pack-factors.ts` — added
- `src/retail/unit-stock-alerts.ts` — added
- `src/selling-unit-checkout.ts` — added
- `src/selling-unit-stock.ts` — added
- `src/stock.ts` — modified

### tests (17)
- `tests/a00-055-release-readiness.test.mjs` — modified
- `tests/a00-ri03-pg-integration.test.ts` — modified
- `tests/agent13-f6-pg18-runner-policy.test.ts` — modified
- `tests/cp80-forward-only-migrations.test.ts` — modified
- `tests/cp88-current-main-namespace.test.mjs` — modified
- `tests/g11-campaign-preview-pg.test.ts` — modified
- `tests/g11-coupon065-ledger-proof.test.mjs` — modified
- `tests/mus-a00-held-unit.test.ts` — added
- `tests/mus-a00-scanner-units.test.ts` — added
- `tests/mus-qa-independent.test.ts` — added
- `tests/mus01-selling-unit-contract.test.ts` — added
- `tests/mus02a-selling-canonical.test.ts` — added
- `tests/mus02b-selling-unit-presentation.test.ts` — added
- `tests/mus03-transaction-adapters.test.ts` — added
- `tests/mus04-advanced-unit-planners.test.ts` — added
- `tests/native-scanner-batch.test.ts` — modified
- `tests/order-stock-engine.test.ts` — modified

### web (23)
- `web/BillingWorkspace.tsx` — modified
- `web/InvoiceTemplates.tsx` — modified
- `web/NativeCameraScanner.tsx` — modified
- `web/StockLabels.tsx` — modified
- `web/StoreTools.tsx` — modified
- `web/TrackedCheckout.tsx` — modified
- `web/TrackedOrderPrint.tsx` — modified
- `web/billing-workspace.css` — modified
- `web/commerce/selling-unit-presentation.ts` — added
- `web/main.tsx` — modified
- `web/order-delivery-api.ts` — modified
- `web/retail/MixedBundleManager.tsx` — added
- `web/retail/PartialReturnDialog.tsx` — modified
- `web/retail/PhysicalPackPanel.tsx` — added
- `web/retail/ProductSellingUnitsEditor.tsx` — added
- `web/retail/ScaleBarcodeSettings.tsx` — added
- `web/retail/SupplierPurchases.tsx` — modified
- `web/retail/barcode-capture.ts` — modified
- `web/retail/native-scanner-cart.ts` — modified
- `web/retail/product-selling-units.css` — added
- `web/selling-unit-display.ts` — added
- `web/stock-labels.css` — modified
- `web/thermal-receipt.ts` — modified
