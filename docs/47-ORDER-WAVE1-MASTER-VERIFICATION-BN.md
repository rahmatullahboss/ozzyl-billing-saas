# Master Agent 00 — Credit Sales / Due / Delivery Wave 1 Integrated QA

**Date:** 2026-11-06
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Frozen base:** `29bd64551cf6190faaf8ef10e11b47e71da4901b`
**Stock Agent commit:** `ab281aae46a614f6251273d2a07196cffbefd804` (cherry-pick `d830366`)
**Backend Agent commit:** `703427ec34f884a1cf9510aca9d482be878d6960` (cherry-pick `755b008`)
**Master isolated branch:** `integration/order-delivery-wave1-20261106`
**Production:** NOT deployed. Migration 021 applied only to isolated local QA databases.

## Integration review and fixes

1. Agent 02's `reserveTrackedOrderStock`, `handoverTrackedOrderStock`, `releaseUnpaidUndeliveredOrderStock` are the **only** writers of stock reservations, handover lines and delivered quantities. The Fastify registration injects them directly. No double line writes.
2. App registers `registerOrderDeliveryRoutes` and `src/migrate.ts` registers the additive `021_order_delivery_credit.sql` after existing 020 Print Profile schema. No existing migrations modified.
3. Legacy instant sale uses `applyReservationAwareImmediateSale`, so fully paid one-tap checkout cannot consume reserved stock. Stock OUT/CORRECTION uses `assertPhysicalStockAdjustmentAllowed`; product tracking ON/OFF is blocked if any physical tracked order remains undelivered. Legacy invoice void refuses tracked orders.
4. Existing catalog and barcode/scan APIs now return `stockOnHand`, `reservedPieces`, and `availablePieces`; old fields remain. UI quick-add disables unavailable pieces, Product List distinguishes actual stock versus saleable stock.
5. The frozen TypeScript order contract now exposes **optional `paymentDueOn`** independently from `expectedDeliveryOn` and reports never treat delivery date as money due date.
6. Found/repaired two Migration 021 repeatability issues on an **older disposable QA database**: missing `UNIQUE(shop_id,id)` on pre-existing `invoice_handover_lines` and stale old draft indexes `stock_legacy_movement_unique` / `stock_handover_sale_unique` keyed by `handover_id` rather than `handover_line_id`. Migration adds the required unique index, conditionally discards only obsolete definitions, then creates canonical indexes. Correct indexes are retained on repeated migrations. Verified second handover of 3 after 2 now succeeds on native Postgres.
7. Added actual `buildApp()` integration checks inside the native PG credit test: regular `POST /bills` blocked from reserved stock, stock adjustment OUT denied, tracking toggle denied, old `/bills/:id/void` refused for tracked order; owners see orders but cashier cannot browse historical ledger.
8. Isolated QA preflight checks **10 forced-RLS financial/shop tables**, minimal new privileges, no DELETE on handover tables. Backup/restore drill verifies **44 source/restored metrics**, including handover rows and hashes, tracked invoices, payment-event sums and stock reservation integrity. Production offsite backup restore verifier updated to handle both pre-021 and post-021 schemas (no live credential or production change).

## Verified test evidence (no invented output)

- `npm run qa:prepare` — **PASS**, 10 forced RLS tables.
- `npx tsx --test tests/order-delivery-api.test.ts tests/order-delivery-security.test.ts` — **6/6 PASS**, native isolated PostgreSQL 18 with Migration 021 replay.
- `npm test` — **48/48 PASS**, includes expense, stock, tracked credit/delivery and finance regression.
- `npm run build` — **PASS** (tsc, 1,682 transformed Vite modules, Fastify production bundle).
- `npm run restore:qa` — **44/44 metrics PASS** with independent Docker PostgreSQL restore, including RLS and order/expense financial hashes.
- `npm run test:ops` — **3/3 PASS**.
- `npm audit --omit=dev --audit-level=high` — **0 vulnerabilities**.
- Chrome browser regression run in bounded batches: **23/23 PASS** (stock, billing, invoices, BLE print, identity, Super Admin, Google, subscription, social preview, expense-live integration).
- `npx playwright test browser-tests/expense-ui.spec.ts --config=browser-tests/expense-playwright.config.ts` — **6/6 PASS**. **Total verified browser tests: 29/29**.

## Remaining mandatory gates before production

1. **Wave 2 UI:** Agent 03 must deliver real Checkout flow for customer identity, full/partial/zero payment, scheduled pickup, order search, due payment and 2+3 partial handover, payment receipt and delivery challan. Real browser+PostgreSQL E2E mandatory (synthetic UI test alone insufficient). Keep existing one-tap fully-paid flow default and unchanged.
2. **Wave 2 Reports:** Agent 04 must implement dedicated owner-only issued vs actually collected-by-payment-event reports and aging, without falsely labeling issued invoice total as cash collected. Existing legacy Sales Report `byPayment` currently attributes later payments to invoice issue day; **must audit/correct labels or query before release**, while keeping historical invoice totals stable.
3. **Independent Agent 05 QA:** Adversarial real PostgreSQL concurrency/idempotency, tenant/role, cancellation, stock toggle, 320/390 mobile, printing, audit, legacy invoices, reverse stock and mixed report-date tests.
4. Re-verify any concurrent Retail/Invoice branch merges into `main`; do not overwrite other branches. Full release gates and live backup only after all new UI/report work integrated.
5. Production migrations/rollout only after encrypted R2 production backup -> remote checksum/download -> isolated restore, clean Docker build, schema/stock parity and safe rollback plan. Do not deploy Wave 1 alone.

**State:** Wave 1 backend and stock merged on an isolated integration branch and ready as Wave 2 baseline. **NOT** yet merged to `main`, pushed, or deployed. This protects existing invoices and real money until all core UX/financial reporting gates pass.
