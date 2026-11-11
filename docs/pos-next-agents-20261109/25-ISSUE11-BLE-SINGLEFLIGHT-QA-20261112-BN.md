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

Production Docker app currently runs from `/data/pos/ozzyl-billing-release-039-20261110`, with the live PostgreSQL schema independently observed through migration 039. An additive source merge here is **not** a Docker deploy. The full release gate still requires exact-SHA independent DB+media recovery, witnessed physical acceptance, signed rollback/release window and finance/provider controls. Do not deploy a newer-source image against live 039 blindly; do not falsify hardware PASS.

## Rebased source and security containment (12 November)

- During integration, GitHub `main` advanced by 137 unrelated security/Dealer/auth commits to `c303fadfb975102104355c766d972f8db1c9517b`. The BLE fix was cleanly rebased as a single own-branch commit. The changed upstream files did **not** overlap the BLE controller or its original browser test.
- Latest source disposable PostgreSQL applied **60** migration-manifest items, replay **0**. The repo's general `verify-retail-qa.ts` then failed in an independent Dealer privileges restore verification step involving `dealer_commission_eligibility_previews`; this is a **release HOLD**, not a printer PASS, and the restore/security gate was **not** skipped or reported as successful.
- The older authenticated `bluetooth-printer.spec.ts` depends on public signup and a Mailpit verification message. Latest security containment disables account writes, so this test cannot reach receipt printing; no signup/auth protection was changed.
- Instead, the isolated synthetic `browser-tests/ble-singleflight-public-harness.spec.ts` and `web/__qa__/ble-singleflight-harness.tsx` mount the **actual existing** BLE receipt controller on the public Vite page. No shop, signup, live customer, invoice write, API payment or real device is involved.
- This actual latest-combined-source Chromium test **1/1 PASS** verifies same-tick double-connect and double-print, explicit reconnect and deliberate single reprint, as well as the simulated transport failure with **no automatic retry**. Latest code TypeScript and Vite/Fastify builds PASS; print-unit tests **10/10 PASS**. This is focused code verification only, not full release certification.
- The public Vite-only QA fixture is not referenced by the production entrypoint and does not appear in the built web output.

## Test-specific notes

The change keeps the existing `browser-tests/bluetooth-printer.spec.ts` double-click/reconnect assertions for environments where authenticated QA is enabled, and adds the synthetic auth-independent test solely for security-containment periods. The production change remains limited to the one existing BLE component.
