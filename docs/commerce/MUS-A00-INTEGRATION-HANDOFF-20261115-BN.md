# Ozzyl Billing — Multi-Unit A00 integration handoff (2026-11-15)

## Scope and safety

Workspace: `/data/pos/ozzyl-mus-integration-20261115`
Git branch: `integration/a00-mus-release-review-20261115`.
No live migration, API restart, production merge or Android store release has been authorized by the test evidence below. The implemented migrations must be evaluated on a verified backup/restore copy before production.

Production feature UI switches remain off by default:
- `VITE_ENABLE_MUS01_SELLING_UNITS`
- `VITE_ENABLE_MUS03_PHYSICAL_PACKS`
- `VITE_ENABLE_MUS03_MIXED_BUNDLES`
- `VITE_ENABLE_MUS04_SCALE`
- Pharmacy runtime routes require `ENABLE_MUS04_PHARMACY=true` in production; the separately protected `pharmacy_global_authority.approved` remains false by default.
- The new Scale runtime endpoint returns 404 on production unless `ENABLE_MUS04_SCALE=true`.

## Integrated work

1. MUS-03 sealed/loose physical pack allocation:
   - New PostgreSQL migration `089_physical_pack_allocations.sql` (FORCE RLS, immutable events, on-canonical-stock trigger).
   - Same-transaction auto-allocation for ordinary sale, void, refund and stock corrections; sealed loss passes through the original stock movement writer, not a second stock ledger.
   - Owner-only physical-pack configure/open/repack/reverse/damage/expiry APIs and Catalog UI.
   - Profile conversion and tracking-disable locks while allocation is enabled.

2. MUS-03 mixed bundles:
   - Migration `090_mixed_bundle_invoice_snapshots.sql`, versioned recipes, immutable component money/base-unit evidence and invoice group snapshots.
   - Server-side recipe resolution with exact component stock/price and lock ordering.
   - One canonical invoice for each bundle, component stock/reservation and original-factor refund.
   - Standard bill + tracked order (credit, partial delivery, inspected return, refund/void) integrated. Catalog setup/quote UI and Billing Counter quick add.
   - Coupon/loyalty/manual discount combinations with bundles held out until tested.

3. MUS-04 scale/PLU weight:
   - Migration `091_scale_plu_weight_checkout.sql` (tenant-bound immutable label format, PLU links, immutable invoice weight evidence).
   - Server-side checksum, prefix, unit, PLU, product, quantity, canonical base units and current authorized product unit price.
   - Weight-embedded EAN13 scan into standard checkout and tracked credit/delivery; original weight evidence stored on invoice lines.
   - Owner-only format/PLU setup and UI; scale labels cannot override server price; price-only labels require separately verified weight.
   - Disabled prefixes are reserved from legacy scanner fallback while activated.

4. MUS-04 pharmacy original-lot custody (independently approved and default OFF):
   - Forward-only migration `092_pharmacy_batch_custody.sql` adds FORCE RLS controls, original lot/expiry, approved operator and immutable batch events.
   - Original canonical `stock_movements` trigger enforces FEFO for approved OTC, records SALE lot attributions and quarantines returned stock by **original SALE**, without duplicating physical stock.
   - Owner-only audited standalone batch receiving and read-only history.
   - Migration `093_pharmacy_supplier_grn_custody.sql`: pharmacy batch identity now binds to the **actual original supplier Purchase Receipt Line**, including expiry, batch number and source reference; the single existing `PURCHASE` stock movement triggers immutable lot receiving in the same AP+GRN+stock transaction, without a second stock writer. Non-pharmacy orders remain backward compatible. Purchase Receiving form supplies original lot fields when required.
   - Migration `094_pharmacy_partial_original_return.sql`: a repeated partial return can reference a specific immutable original SALE/handover movement, preserving exact source-lot quarantine even after multiple handovers. The owner return UI shows selectable source movements and remaining returned quantity.
   - Prescription/restricted legal authorization and real independently verified licensed/operator credentials remain release blockers.
   - Rejected unapproved medicine is a clear 403, not an internal-error 500. Independent global regulatory verification can **never** be granted through the merchant API.

5. Reviewed legacy migration source tests pin the historical 72-file prefix and appended 087–094; historical checksum and 055/065 release HOLD contracts remain intact.

## Verified local QA evidence

- Disposable PostgreSQL 18: **80/80** forward-only migrations applied (093/094 source addition tested in a new disposable QA container; earlier 092 source checksum unchanged).
- `scripts/mus03-pg18-qa.mjs`: 7/7 groups PASS.
- `scripts/mus03-bundle-pg18-qa.mjs`: 10/10 groups PASS (real bill, credit reservation, handover, partial return, full refund, void, archival history).
- `scripts/mus04-scale-pg18-qa.mjs`: 7/7 groups PASS (250g sale, checksum and tampering, refund, credit reservation/handover, disabled format).
- Focused cross-feature tests: 67/67 PASS.
- Pharmacy batch-ledger PG18 tests: **11/11** groups PASS (approval, FEFO, original returns, quarantine, FORCE RLS, canonical conservation).
- Pharmacy real Fastify/PG18 tests: **4/4** groups PASS (authenticated receipt+idem, actual 2-lot sale, unapproved reject, full refund quarantine).
- `scripts/mus093-grn-pg18-qa.mjs`: **5/5** groups PASS (supplier order and two GRNs, idempotency, expiry/missing-lot block, FEFO, cross-shop denial).
- `scripts/mus094-partial-original-pg18-qa.mjs`: **7/7** groups PASS (two original SALE handovers, original lot returns, over-return atomicity, quarantine, single physical balance, authenticated source read, real Fastify quote+partial POST).
- Pinned migration lineage/older release tests: **36/36** PASS.
- `npm run typecheck` PASS; `npm run build` PASS (Rollup warning only). Migration lineage **36/36 PASS** with 080 suffix.
- Running the broad suite **without** the mandated dedicated auth-control/session QA credentials produced five expected `AUTH_CONTROL_WRITER_NOT_READY` 503 responses. The project’s actual isolated QA runner re-provisioned restricted role logins; native shards **3/6 and 4/6** passed with **322 PASS, 0 FAIL, 3 SKIP** including the affected auth/stock cases. Do not relax auth checks or infer production authentication from this isolated evidence.
- Native Android SDK found at `/opt/android-sdk`; latest main receipt fix integrated. Capacitor sync, Android Gradle `:app:testDebugUnitTest :app:assembleDebug` PASS. GitHub **internal QA prerelease** asset: https://github.com/rahmatullahboss/ozzyl-billing-saas/releases/download/mus-a00-internal-qa-20261115-fcf681b/app-debug.apk (built before pharmacy backend code, not a live production APK).

## Remaining blockers and release requirements

- **Pharmacy is NOT commercially activated/complete.** 092–094 original-lot, supplier GRN and repeated partial-return custody work on disposable PG18 only for independently approved synthetic OTC. Formal DGDA/legal-classification approval, independent licensed operator credentials, prescription/restricted medicine verification, pharmacy pack/batch expiry-damage disposition, mandatory real receiving inspection proof, hazardous/cold-chain handling and merchant UAT remain outstanding. No user/developer may self-enable real medicine dispensing merely from these test fixtures. Never claim the pharmacy module is regulatory certified.
- Android **internal debug APK built**, not store/pilot certified. Web browser smoke and real physical printer/scanner/scale hardware UAT (203 DPI, POS58/POS80, 38 mm labels) remain outstanding.
- Five prior auth failures disappeared in the correct isolated QA shards. Newly changed supplier/partial-return regressions run in mandated isolated QA shards **1/6 (186 PASS, 3 SKIP) and 6/6 (152 PASS, 3 SKIP)**, no FAIL. Final independent release certification and skipped hardware tests remain.
- Independent adversarial owner/cashier/cross-shop RLS, recovery, migration replay on populated restore, actual concurrent billing + pack modification need final signoff.
- Before release, verify latest `origin/main`, merge only through an independently reviewed branch, verify production backup+restore marker and migration checksum parity. **Do not force-push, drop tables, or deploy this current branch directly.**

Production release gate: **HOLD**.
