# Agent 05 — G07 Cycle Count history, bilingual UI and migration handoff
Date: 2026-11-12 Asia/Dhaka

## Integration authority and state
- Repository: rahmatullahboss/ozzyl-billing-saas
- Task branch: task/agent05-g02-g07-g08-20261111
- Latest source-reconciled main at this checkpoint: 762f86e3d9203af3adda5ce495eb26847611a79e
- Only a task-branch reconciliation was performed. No main merge, deployment, R2 backup write, live schema migration, real merchant change or provider payment.
- A00 remains final integration, schema-number and release authority.
- Main has G07/G08 *pure contract* source, not the G07/G08 database/API/UI implementation.
- Canonical migration manifest currently registers 60 files through AUTH064. A separate G11 coupon 065 SQL candidate exists outside the manifest. **Do not claim 065 or any subsequent number without A00 approval.**

## Newly resolved G07 defects
1. Stock Count history formerly fetched the most recent 100 counts shop-wide and then filtered to the product in the browser. A product's older pending count could be silently hidden among another product's numerous counts.
2. GET /api/shops/:shopId/stock-counts now accepts optional productId, optional PENDING/APPROVED/REJECTED status and bounded 1..100 page size, plus an opaque microsecond-precision keyset cursor over (created_at DESC,id DESC). It returns counts and nextCursor. The original no-filter listing is backward compatible; auth remains OWNER-only and tenant-scoped. Malformed cursor/limit fail closed (422).
3. The unnumbered G07 proposal adds a dedicated (shop_id,product_id,created_at DESC,id DESC) history index. This is a candidate DDL change, **not** a released migration. A00 must assess adding that index to restored merchant-size data and migration lock/creation time.
4. Cycle Count React UI now requests only the selected product's history, shows 20 counts at first, and adds a live "more counts" action until nextCursor is null. Loaded rows are deduplicated by immutable count UUID; a new count arriving while paging does not repeat old rows. Full size may be retrieved by pagination rather than silently truncating to shop's 100 newest records.
5. G07 UI now follows the existing LanguageProvider/useLanguage (no new provider) for all visible labels, pending/approved/rejected and reason/approve/reject controls, confirmations, errors and history. English unit suffixes use pcs/kg/g/L/mL/m/cm without changing the canonical stored units or shared quantity serializer. User-entered product names and reasons are never translated.
6. Visible status/error messages are stored as semantic codes, so language switch re-renders them rather than preserving a stale Bengali error. Count snapshot identity includes product UUID to avoid carrying counted state to another product that happens to have an identical stock revision and quantity. Web changes reuse existing React/Vite UI shared with Capacitor Android.

## Current local evidence, disposable PostgreSQL 18.6
- G07 actual Postgres API test PASS with canonical 60 migrations apply/replay and candidate SQL only in an isolated random database. Added 121 physical count evidence fixtures for one product and 110 for another; combined with existing test counts, 123 product-scoped rows are paginated with no duplicate, no other-product leakage. An additional new count inserted after the first page is excluded from older pages (correct keyset semantics). Product-scoped APPROVED filter, cross-shop RLS, cashier 403, malformed cursor 422 verified.
- G07 Chrome PASS: actual Owner count PENDING -> APPROVED, unchanged stock until approval, 24 valid counts paged through 20 initial + 4 more, 390/320px mobile modal, Bengali and English controls with '5 pcs' (no Bengali unit suffix in English).
- G07+G08 combined PostgreSQL18.6: 3/3 suites PASS after 60 canonical migrations and the two independent unnumbered schema candidates, includes variant child stock adjustment, sale, void, revision ABA, tenant isolation.
- G08 Chromium 2/2 PASS (variant SKU, normal checkout, pagination, bilingual and 320px layout).
- G01/G02/G05 focused 37/37 PASS; default-OFF POS stock guard 8/8, operations 18/18, TypeScript/build PASS against latest-main reconciled task source.
- All test databases match explicit localhost:55492 / unique ozzyl_r08_qa_* guard and are dropped. These are focused certifications only, NOT the full-system QA or real hardware tests.

## A00 selective integration instructions — do not merge diverged branch wholesale
- Review G07 source: src/retail/stock-cycle-routes.ts, web/retail/StockCycleCounts.tsx, docs/agent05-candidates/g07_cycle_count_unnumbered.sql, shared/stock-cycle-count.ts (already in main), tests/stock-cycle-api.test.ts, browser-tests/stock-cycle-count.spec.ts and local scripts/agent05-cycle-count-*.
- Review G08 source independently: src/retail/product-variant-routes.ts, web/retail/ProductVariantManager.tsx, docs/agent05-candidates/g08_product_variants_unnumbered.sql, shared/product-variant-contract.ts (already in main), tests/product-variant-api.test.ts, browser-tests/product-variant-manager.spec.ts, browser-tests/product-variant-pagination.spec.ts and local scripts/agent05-variant-*.
- Only A00 should integrate the gated imports/route registrations in src/app.ts and gated existing web/StoreTools.tsx against current main. Preserve Agent06 held-cart, Agent09 coupon, Agent10 print/Android, Agent11 pharmacy and translation/security changes. Do not replace these shared files with this task branch's older snapshots.
- Preserve feature flags ENABLE_G07_CYCLE_COUNT, VITE_ENABLE_G07_CYCLE_COUNT, ENABLE_G08_PRODUCT_VARIANTS and VITE_ENABLE_G08_PRODUCT_VARIANTS default OFF pending schema approval.
- A00 must independently reserve two new immutable forward-only numbers after reconciliation with registered 064 and candidate 065/other agent namespaces; independently verify exact SQL checksum, table lock/index deployment cost, FORCE RLS, runtime role grants, rollback/recovery rehearsals and compatibility of existing stock writers.
- Exact merged SHA requires full regressions with AUTH064 Issue #23 owner/session forgery HOLD, original POS/returns/finance/stock/COGS/coupon candidate and production-copy restore; hardware labels/scanner/POS58/80, Android signed release and shop Owner UAT remain unverified.
- No loss or automatic rewrite of historical stock, product, invoice, cost, supplier payable or manual settlement data is authorized.
