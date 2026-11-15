# RI-02 / RI-03 / RI-05 / RI-06 — Historical Cost & Movement Analytics (A00 Handoff)

**Date:** 2026-11-15  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Branch:** `agent/ri-historical-cogs-analytics-20261115`  
**Base:** `origin/main` @ `31d8e757a5f545039977db9cd517b646f4298dfc`  
**Owner:** retail read models, analytical cost evidence, focused QA; **A00 alone owns contested SQL numbers, canonical stock and financial writes, review/merge/deploy**.

## Reuse — no duplicated stock/finance writers

- Existing `sql/055_cogs_evidence_sidecar.sql`: immutable approved opening + original received purchase cost provenance; WAC recognized at physical sale, return cost recovered only against original physical SALE cost. Missing historical evidence is **UNKNOWN (NULL)**, not 0. The sidecar never blocks a legitimate bill.
- Existing GRN/purchase receipts, supplier returns, `shared/cogs-wac.ts`, `shared/cogs-compensation.ts`, `ri06-verified-margin-service.ts`, `ri06-verified-gross-margin.ts`, `ri06-product-margin.ts`: retained. No historical cost backfill.
- RI-03 counts independently linked lifetime customers and eligible posted invoices. No inferred identity from phone, no implied marketing consent.
- Smart Pack migration 081 is **selection-only**; mixed box scans do not create a virtual stock/COGS asset or second ledger.
- `netProfitMinor` remains **null**; payment capture, provider settlement, supplier credit and gross margin remain distinct.

## Changes in this branch

1. **Verified current stock asset coverage:** `GET /api/shops/:shopId/retail/analytics/insights` now includes `verifiedValuation` alongside unchanged legacy `valuation`. The old `CURRENT_COST` field is explicitly a catalog-cost **estimate**. Verified asset is calculated only from tenant-scoped `cogs_product_valuations` with matching `catalog_products.stock_on_hand`, zero unknown units, and original approved opening/accepted purchase source identity. Stale, mixed or absent cost coverage returns `completeAssetMinor:null` with transparent known-only subtotal/unknown product and base-unit counts. Verified empty stock is zero **only with no contradictory valuation**. UI labels separate these two bases. No financial writes.
2. **Movement-dated product intelligence:** RI-02 demand/reorder uses physical `stock_movements` SALE minus received RETURN/REFUND/VOID **by movement date**, not invoice issue date. All movements are in original canonical base units, converted to display unit only at read boundary. Every posted/delivered invoice line issued in the requested window must reconcile its cumulative physical exit quantity and unit dimension or the product is `UNKNOWN` and reorder is suppressed. 90-day aged unsold on-hand stock is explicitly `DEAD_STOCK`. Existing active tracked/owner-only/30-60-90/pagination filters are preserved. No second stock writer.
3. **Component QA:** RI-02 Chromium harness now mounts the existing `LanguageProvider`; shared browser/Android React component remains unchanged in architecture. Owner UI offers a 90-day dead-stock filter and explains movement-date basis.
4. **Additional real PG18 assertions:** original sale-time COGS/recovered partial return, supplier-return event separation, two-shop RLS + Owner/Cashier 403, current catalog repricing cannot rewrite verified asset; unknown opening with current catalog price remains unknown; retail report revenue reconciles to RI-06 original invoice source.

## Current-source verification (before commit)

- `node --import tsx scripts/verify-agent07-margin-pg18.mjs` — **PASS**: fresh PostgreSQL 18 disposable DB, **72 migrations applied, 72 replay skipped**, 1 real HTTP/RLS/COGS test PASS, no SKIP/FAIL; QA DB dropped.
- `node --import tsx --test tests/ri02-product-intelligence.test.ts tests/ri02-product-intelligence-service.test.ts tests/ri02-product-intelligence-pg.test.ts` — **15/15 PASS** (real PG18 included), no SKIP/FAIL. Two-shop isolation, physical returns, quantity mismatch, dead-stock, source gap and an exact 0.250 KG / 250g physical sale checked.
- 11 focused RI-03/RI-05/RI-06/reconciliation/supplier-return test files — **97 PASS, 1 SKIP, 0 FAIL**, skip not counted as PASS.
- `npx playwright test --config browser-tests/ri02-product-intelligence.config.ts` — **1/1 real Chrome PASS** on 390px component harness after fixing missing provider.
- `npm run build` — **PASS** (TypeScript, Vite React and Fastify bundle), pre-existing chunk-size warnings.
- No migration added; no production writes, live settlement, npm deployment, original-stock writer edits, independent merge or force push.

## OPEN — not certified or silently simulated

1. **Supplier-return physical asset COGS and full REFUND reversal evidence:** Current SQL 055 emits `UNKNOWN` for `SUPPLIER_RETURN` and certain `REFUND` movement types; credit accounting is separate. Do NOT substitute original supplier-credit amount for physical WAC or mutate SQL 055 checksum. A00 must reserve a **new forward-only SQL slot** and review one-transaction return cost compensation/replay with finance owner. Full refund margin coverage must not appear KNOWN until physical evidence is complete.
2. **Per-lot / batch COGS:** Original accepted GRN receipt provenance is captured; assigning exact sale lots and exact supplier-return lots requires the canonical lot allocation and pharmacy/FEFO contracts. Do not imply WAC is exact physical lot cost or create a second stock ledger. Coordinate with A00/pharmacy owner.
3. **Owner daily/monthly complete gross margin and export:** Existing verified RI-06 30/60/90 comparison and bounded page are retained. Daily/monthly complete source-backed aggregation, warehouse-level coverage and source-linked CSV export not newly certified. Net profit requires independently reconciled expense/overhead, not an invented amount. Unknown cost must suppress whole-period money rather than count as zero.
4. **Historical completeness and speed:** Old invoices with absent/misaligned physical events are fail-closed in current-window RI-02. Need A00-approved production-copy physical movement/source coverage histogram, date-edge and 1,000+ invoice `EXPLAIN (ANALYZE, BUFFERS)` before live rollout; do not backfill guesses.
5. **Android / external:** Browser component acceptance and TypeScript build passed, but no signed Android emulator/device, physical barcode/printer, externally authenticated finance provider or production restoration/UAT certification on this exact task SHA.

## A00 guarded integration request

1. Fetch and independently review exact task branch SHA; confirm current `origin/main` and no conflicts with shared routes, display labels or G10/G16/Pharmacy branches. Do not force merge.
2. Re-run focused PG18/HTTP tenant-negative, source-cost completeness, sale/return/replay and browser tests against actual combined SHA; test measured and mixed-unit actual stock movements and day-boundary delivery.
3. Decide separately whether to authorize a forward-only migration for `REFUND` / `SUPPLIER_RETURN` cost event compensation and exact receipt/lot linkage; preserve immutable event history.
4. Keep production activation off until review, live risk gates, current version check and rollback evidence. Never label `CURRENT_COST` or known-only subtotals as audited profit.

**This branch is a partial, safe read-model completion — not a claim that the 10-point finance/lot/export roadmap is fully closed.**
