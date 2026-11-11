# Issue #11 — POS58/POS80 BLE receipt single-flight and reconnect QA

**Date:** 12 November 2026 (Asia/Dhaka). **Owner:** A00 integration / printing module.

## Defect reproduced before the fix

At GitHub main `31a01facdf678a1c739bb9f36d711ab1b68f28f9`, the existing `BluetoothPrinterControls` relied only on asynchronous React `connecting`/`printing` state to reject repeated actions. Two real DOM button clicks in one render tick opened **two** mocked BLE chooser requests instead of one. Exact isolated Chromium receipt test failed: `Expected: 1, Received: 2`. This could also enqueue duplicate ESC/POS jobs on rapid print clicks.

## Scoped fix

- `web/BluetoothPrinterControls.tsx`: one synchronous `useRef` in-flight guard acquired before connect or print starts, released after completion or failure; manual disconnect denied while the operation is active.
- No auto retry on BLE write failure; partial print remains ambiguous and the operator must inspect paper before reprint.
- No changes to invoice posting, receipt source snapshots, cash, payment, stock, SQL migration, R2, driver protocol or print raster codec.

## Isolated acceptance

- `OZZYL_RETAIL_BROWSER_QA=browser OZZYL_RETAIL_BATCH=6 npx tsx scripts/verify-retail-qa.ts`: **2/2 Chromium PASS** on disposable PostgreSQL 18; 51 source migrations, replay 0 applied, catalog data-integrity test and disposable snapshot/forced RLS verification PASS; clean database teardown.
- The browser test validates POS58/POS80 ESC/POS widths (48/72 data bytes), same-tick double connect count **1**, same-tick double print adds **exactly one** ESC/POS reset/job, explicit disconnect/reconnect does **not** auto print, one deliberate reprint after reconnect, and simulated mid-stream failure stops without automatic retry.
- TypeScript `npm run typecheck`: PASS. `npm run build`: PASS. Print-unit tests (ESC/POS raster, native Classic adapter, print profiles, PDF): **10/10 PASS**. `npm run test:ops`: **18/18 PASS**.
- Independent isolated PG18 `npx tsx scripts/verify-purchase-receiving-qa.mjs`: **52 PASS, 0 FAIL, 2 SKIP** (environment-gated). Includes Owner/Cashier, foreign shop, revoked session and cash shift/receiving access controls; no real funds changed.

## Production and physical acceptance

**Source QA PASS is not a printer/paper sign-off.** Real POS58/80 connected device testing of Bangla font, cutter, paper and reconnect is still required for Issue #11 HW01/HW02/HW06. Cash and SEC01 owner-witnessed acceptance remains open. The owner already confirmed printed PDF barcode physical scan separately.

Production Docker app currently runs from `/data/pos/ozzyl-billing-release-039-20261110` with PostgreSQL schema through migration 039, while canonical GitHub source has 51 migrations. An additive source merge here is **not** a Docker deploy. The CP89 full-release gate still requires fresh exact-SHA independent DB+media restore, 14-case merchant witnessed evidence, explicit signed rollback/release window and finance/provider controls. Do not deploy the 055 source to the 039 production database blindly; do not falsify hardware PASS.

## Test-specific notes

This change adds a new same-tick double-click assertion to existing `browser-tests/bluetooth-printer.spec.ts` and a recovery test, rather than duplicating printer code. Only the browser print controller, focused browser test and this document are in scope.
