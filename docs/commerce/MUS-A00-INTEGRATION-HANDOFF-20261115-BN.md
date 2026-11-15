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

4. Reviewed legacy migration source tests have pinned the historical 72-file prefix and explicitly checked appended 087–091; historical checksum and 055/065 release HOLD contracts are preserved.

## Verified local QA evidence

- Disposable PostgreSQL 18, migrated from fresh schema: 77 numbered migrations applied (76 initially, 091 added in later forward-only run).
- `scripts/mus03-pg18-qa.mjs`: 7/7 groups PASS.
- `scripts/mus03-bundle-pg18-qa.mjs`: 10/10 groups PASS (real bill, credit reservation, handover, partial return, full refund, void, archival history).
- `scripts/mus04-scale-pg18-qa.mjs`: 7/7 groups PASS (250g sale, checksum and tampering, refund, credit reservation/handover, disabled format).
- Focused cross-feature tests: 67/67 PASS.
- Pinned migration lineage/older release tests: 35/35 PASS.
- `npm run typecheck` PASS; `npm run build` PASS (Rollup warning only).
- Broad `node --import tsx --test --test-reporter=dot tests/*.test.ts` has **5 FAIL** unrelated to MUS observed as `AUTH_CONTROL_WRITER_NOT_READY` (HTTP 503 where older tests expect 201) in API, Customer Management, tracked Order, R07 staff and stock suites. These MUST be investigated / certified; no production GO with this evidence. An earlier source test had old expected manifest counts and was updated to match the append-only migration contract.

## Remaining blockers and release requirements

- **Pharmacy batch/FEFO posting is not complete.** Existing `src/pharmacy/unit-aware-fefo.ts` is a pure planner; the current PostgreSQL schema does not have a production batch-stock writer or full pharmacy batch movement/return trail. It is misleading and unsafe to claim tablet/strip/box FEFO and batch returns implemented.
- Android native + web browser smoke and real physical printer/scanner tests (203 DPI, POS58/POS80, 38mm labels) must be executed on representative hardware. A Vite build is not APK release.
- Five broad-suite auth-control failures require a scoped diagnosis; do not simply loosen production auth to satisfy a test.
- Independent adversarial owner/cashier/cross-shop RLS, recovery, migration replay on populated restore, actual concurrent billing + pack modification need final signoff.
- Before release, verify latest `origin/main`, merge only through an independently reviewed branch, verify production backup+restore marker and migration checksum parity. **Do not force-push, drop tables, or deploy this current branch directly.**

Production release gate: **HOLD**.
