# Agent 05 — G07 Stock Count / G08 Product Variants — 2026-11-13

## Ownership and release boundary

- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Reconciled exact remote main base: `ffe6eeec4b20331bd78aa0438eb31c5c2455e3e7`.
- New isolated branch: `task/agent05-g07-g08-current-main-20261113`.
- Historical branch source: `task/agent05-g02-g07-g08-20261111` (13 commits ahead, 47 behind remote main at comparison). This branch was **not** merged wholesale.
- A00 retains exclusive migration-number reservation, integration, production DB/backup/restore and deploy authority.
- G07 and G08 remain default **OFF** in backend via `ENABLE_G07_CYCLE_COUNT` / `ENABLE_G08_PRODUCT_VARIANTS` and in the shared web/Capacitor UI via matching `VITE_ENABLE_*` switches.
- No numbered SQL, `src/migration-manifest.ts`, production catalog, financial rows, live credentials or existing task branches were altered.

## Existing module reuse / smallest integration delta

- Canonical G01 purchase/receiving: `src/retail/purchase-routes.ts`, existing stock movements, inventory writers, Supplier AP; no duplicate module.
- Canonical checkout/void/refund: `src/app.ts`, stock transaction + ledger + idempotency and existing tracked-order/return logic. Variant children remain ordinary `catalog_products`, not a separate sales engine.
- G07: `src/retail/stock-cycle-routes.ts`, `web/retail/StockCycleCounts.tsx`, existing `shared/stock-cycle-count.ts` contract. Physical count holds an immutable revision/snapshot and reason; owner-only approval writes one canonical CORRECTION movement or fails stale revision; rejection never mutates stock.
- G08: `src/retail/product-variant-routes.ts`, `web/retail/ProductVariantManager.tsx`, existing `shared/product-variant-contract.ts`. Parent is inactive/stockless; children retain independent shop SKU, barcode, tracked stock, receiving, checkout/void/return. Existing catalog/checkout UI remains the source of truth.
- Only scoped flag-gated imports/registrations and UI entrypoints were added to current-main `src/app.ts` and `web/StoreTools.tsx`. No Auth064, Finance, G11 Coupon, shared Android adapters or alternative checkout files were copied from old snapshots.
- Shared React UI supports Bengali and English with 390px / 320px Chromium layout assertions; existing Capacitor distribution still requires a separate new signed package and device UAT.

## Latest main integration QA — exact executed commands

Local isolated worktree `/data/pos/ozzyl-billing-agent05-current-main-20261113`; Node 22 and disposable PostgreSQL **18.6**. All PG test scripts guard the expected loopback `127.0.0.1:55492` owner/app roles, use random `ozzyl_r08_qa_*` databases and drop the databases in `finally`.

| Command | Evidence |
| --- | --- |
| `npm ci` | PASS; 333 packages installed; audit 0 vulnerabilities |
| `npm run typecheck` | PASS |
| `npm run build` | PASS; React/Vite and Fastify bundles; non-failing chunk-size warning |
| `node --import tsx scripts/agent05-combined-inventory-pg-qa.ts` | PASS **4/4** native actual PG18 tests; 61 canonical migrations applied, replay skipped 61; G07/G08 unnumbered candidate SQL applied only to isolated QA DB; ledger remains exactly 61 |
| `node --import tsx scripts/agent05-inventory-pg-qa.ts` | PASS **37/37** across 8 focused PG18 suites including existing G01/G02 supplier receiving, weighted products, return, stock and pure G07/G08 contracts |
| `node --import tsx scripts/agent05-cycle-count-browser-qa.ts` | PASS **1/1** Chromium (after updating label locator for localized Bengali entrypoint) |
| `node --import tsx scripts/agent05-variant-browser-qa.ts` | PASS **2/2** Chromium (after updating label locators for localized Bengali entrypoint) |
| `node --import tsx --test tests/pos-stock-guard.test.ts tests/stock.test.ts tests/order-stock-engine.test.ts tests/retail-refunds.test.ts` | **26 PASS, 1 FAIL, 1 SKIP**; historic `tests/stock.test.ts` registers through Auth064-disabled signup and fails `AUTH_CONTROL_WRITER_NOT_READY` (503 vs expected 201). This is an authorization/setup incompatibility, **not** a G07/G08 stock mutation failure; do not disable the protected Auth writer to make it green. The real PG18 Agent05 integration tests use the approved isolated session/fixture path. Follow up with Agent12/A00 on the legacy stock-test fixture before full-system release. |

## Adversarial evidence

- Owner approval/rejection, quantity and reservation guard, repeated idempotency key, changed-payload conflict, one-way immutable count evidence and stock movement references.
- Two independent shop tenants: API owner/cashier/membership constraints, SQL `shop_id` and FORCE RLS, composite shop/product keys; foreign shop cannot receive, count or access another shop's variant.
- Real supplier receipt against stale count (409), concurrent receipt/count approval with either safe linearization, exact 3 x +12 purchase movements and payable, POS sale/void stock revision advance, replayed supplier return exactly once, exact integer poisha supplier credit.
- Variant-group and history keyset pagination, 320px narrow display, SKU/barcode visibility and ordinary POS checkout stock decrement.

## Migration review request to A00 — BLOCKED until reservation

Two DDL proposals remain in `docs/agent05-candidates/g07_cycle_count_unnumbered.sql` and `docs/agent05-candidates/g08_product_variants_unnumbered.sql`. The verified `main` manifest contains **61 canonical entries** (through migration 065); historical docs citing 60/064 are superseded by this exact QA. Do not automatically choose 066/067: other agents may have active reservations.

A00 must: (1) reserve two unique **forward-only** numbers based on latest integration manifest and live ledger; (2) review catalog_products ALTER/trigger locking, table/index builds and large-merchant runtime; (3) verify app role grants, FORCE RLS, separate owner migrator, checksum/replay; (4) test a restored-production-copy with full DB/private-media backup and independent restore; (5) run full combined SHA Auth/Finance/Coupon/held-cart/refunds/stock regressions, reconcile this scoped historic stock test and take physical Android/label/scanner UAT evidence. Only after those gates may A00 merge and activate flags for approved targets.

## Current status

**Task branch integration candidate built and locally tested; migration and production activation HOLD.** No GitHub Actions/CI, remote test runners, production backup or deploy were used. QA branch SHA will be attached to the handoff after a reviewed commit.
