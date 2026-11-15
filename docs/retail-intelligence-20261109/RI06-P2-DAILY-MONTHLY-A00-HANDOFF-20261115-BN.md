# RI06 P2 — Source-backed Daily/Monthly Gross Margin & CSV (A00 Handoff)
**Date:** 2026-11-15
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Task branch:** `agent/ri-historical-cogs-analytics-20261115`
**Base originally audited:** `origin/main` @ `31d8e757a5f545039977db9cd517b646f4298dfc`
**P1 prior commit:** `76302d8363b404f6f64b9fb1b52c1791f43ace50`

## Scope and authority

Only new **read-model, presentation, safe CSV serialization and focused tests** are included. No SQL migrations or stock, sales, tax, customer, supplier AP, cash, bank, payment or financial-writer changes. A00 owns all final route/schema conflicts, merge/deploy, forward-only migration numbers, and the combined release gate.

## Implementation

1. `src/retail/ri06-period-comparison.ts`: extracted `scanVerifiedMarginSourceRows` from the existing 180-day comparison for reuse, retaining existing comparison response shape exactly. Single snapshot, 25-invoice keyset pages, one count, hard 1,000 source invoices. Scans under existing transaction-scoped Owner authority; 1,001+ invoices return `TOO_LARGE` without partial profit.
2. `src/retail/ri06-daily-monthly-service.ts`: source-validated daily/monthly grouping by **Asia/Dhaka invoice issue date** for 30/60/90/180-day periods. Uses immutable original physical COGS, exactly recorded return credits and BigInt poisha. Period totals, days and months reconcile independently. If even one invoice lacks source completeness, `fullPeriodGrossMarginMinor` and full-period revenue/COGS are **NULL**; verified-only subtotal and unknown reasons are explicitly labeled. Empty truly complete period is zero.
3. `src/retail/cogs-evidence-routes.ts`: opt-in Owner-only, active membership + in-transaction Owner recheck + shop-scoped read-only REPEATABLE READ endpoint `GET /api/shops/:shopId/retail/cogs/verified-daily-monthly?days=90&format=json`. Also `format=daily-csv` and `format=monthly-csv`. 3 requests/IP/minute. Strict Zod query. **This is a contested shared route file: A00 must independently review the addition.**
4. `web/retail/VerifiedDailyMonthlyMarginPanel.tsx`: embedded in existing RI06 UI, **does not scan automatically**, click-to-query, date-window filter, month table, expandable daily table, known-only and unknown coverage, CSV export buttons; server report and CSV financial data both defensively verified before display/share. Stale shop data is cleared on shop change.
5. `web/retail/ri06-daily-monthly-integrity.ts`: client independently rechecks dates, counts, unknown reasons, signed BigInt money, full-vs-known-only money, cross-day/month reconciliation, shop-independent 1,000 scan limit, and nonfinancial flags. `ri06-daily-monthly-export.ts` validates fixed numeric/date CSV fields against formulas/reconciliation; Web downloads a local Blob and Android writes a private temporary cache file via existing official Capacitor Filesystem and opens user-selected Sharesheet. Native export is not verified by signed Android-device acceptance.

## Exact verification before final commit

- **Disposable native PostgreSQL 18:** `node --import tsx scripts/verify-agent07-margin-pg18.mjs` — **PASS**, 72 fresh migrations, 72 checksum-safe replay skips, 1 real HTTP/PG18/RLS test PASS, 0 skip/fail. Two independent shops, real original purchase/approved opening COGS, inspected partial return, separate supplier-return credit, Owner allow/Cashier & wrong-shop 403, JSON daily/monthly and CSV exact margin parity. Disposable DB deleted after test.
- **Focused native suite:** 126 tests, 125 PASS, 1 SKIP, 0 FAIL across RI02/RI03/RI05/RI06, supplier credit and reconciliation. The skip is not counted as PASS.
- **New RI06 daily/monthly contracts/comparison regression:** 27/27 PASS. Includes 1,000 keyset, 1,001 stop, genuine UNKNOWN, forged money/CSV rejection, Dhaka day/month boundaries, negative margin and exact poisha.
- **Real Chromium component suite:** `npx playwright test --config browser-tests/ri06-verified-margin.config.ts` — 9/9 PASS, including 390px, opt-in, CSV and forged-report negative UI.
- **Web/API build:** `npm run build` PASS, existing bundler size warnings. `npm run mobile:android:sync` PASS; official Capacitor Filesystem and Share discovered. `npm run mobile:android:release:preflight` — PACKAGE_CONFIG_PASS; **not a signed APK, actual Android device test, or merchant UAT.**
- **No live merchant data and no production activation**. P1 unit/real PG18 and browser coverage also retained.

## Critical accounting qualifications

- These are **original invoice issue date cohorts, with all known returns recorded as of the CURRENT database snapshot**. This does *not* reconstruct the immutable accounting balance at the historical day/month end; it cannot be compared directly to prior bank/merchant settlement statements.
- The result is **verified GROSS margin**, not audited net profit. Expenses/overhead, salaries, inventory shrinkage, bank deposits, payment settlement, supplier payable credit and marketing conversions are not silently included.
- Any missing cost, incomplete handover, unknown/invalid tax-return allocation, REFUNDED or VOIDED invoice stays UNKNOWN. The complete-period value is NEVER populated from verified-only subsets.
- CSV contains only date, count, explicit coverage and poisha columns. It cannot be interpreted as verified provider settlement or final tax return evidence.

## Open A00 integration/production gates

1. **Canonical financial writers:** `sql/055` still does not prove original COGS for certain full `REFUND` and `SUPPLIER_RETURN` stock events. Do not edit 055 checksum; reserve A00-reviewed forward-only compensating event migration/writer contract. No fake WAC or supplier credit as physical cost.
2. **Exact receipt/lot and bundle costing:** verified aggregate WAC is not a sale-specific physical lot allocation. Coordinate G02/G10/MUS and pharmacy lot/FEFO ownership; no second stock ledger.
3. **Scale:** current hard ceiling of 1,000 invoices in *180 days* is deliberate, not a PG18 p95 performance guarantee. A00 must run `EXPLAIN (ANALYZE,BUFFERS)`, restored production-copy coverage and 1,000+ normal/abnormal invoices before enabling UI broadly; design a new authenticated source-backed aggregate for larger shops.
4. **Exact combined version:** fetch this branch at its final published SHA, review route ownership/migration lineage, independently run PG18 and browser matrix on combined SHA, preserve unpublished local work and secure live database+media backup/restore. No non-force merge until A00 approval.
5. **Android physical QA:** shared React page builds and Capacitor sync/preflight pass. Signed public APK, Android Sharesheet on a device, offline behavior and native printer regression are **not** certified.

**State:** integration-ready P2 review candidate, NOT complete 10-point historical COGS roadmap / no release activation.
