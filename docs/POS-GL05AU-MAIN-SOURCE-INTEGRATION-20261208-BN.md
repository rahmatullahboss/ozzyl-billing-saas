# GL-05AU — Main-based Purchase GRN ↔ Physical COGS ↔ Supplier AP Source Review

**Date:** 2026-12-08  
**State (2026-12-08):** **LIVE_VERIFIED / READ-ONLY**. Non-force engineering Main SHA `9a7f2a36fa9d0a2921f645a18307b6c9dd5fbd17`; verified production [release receipt](POS-GL05AU-IMAGE-ONLY-RELEASE-20261208-BN.md).  
**Base:** `ff2f3510504e036e80f848f83d635fbb9126d0c5` (concurrent OFF-01/G15 source already included).  
**Ownership:** GL-05 inventory and supplier read-only evidence, existing Owner `GET /api/shops/:shopId/accounting/inventory-asset-parity`.

## Existing system reused

- Existing full Main Inventory Asset report and **LIVE** GL-05AV supplier payment/return allocation stay unchanged.
- Existing SQL 032 purchase receipts and lines, 033 supplier payables, 035 returns, 039 allocations and 055 `cogs_stock_events`; no independent ledger or replacement of `gl-opening-supplier-payables.ts`.
- Existing `assertOwner`, session-revocation checks, tenant-scoped transaction and read-only `REPEATABLE READ` at the Owner route, plus existing G17 journal numeric source. No new permission, mutation route, SQL migration, GL journal writer or data backfill.

## Source implementation

The prior GL05AU SQL-function candidate was **not** installed. On the refreshed Main, `src/retail/gl-purchase-receipt-ap-source-scope.ts` uses existing canonical SELECT sources directly, inside the **same** Owner report snapshot, preserving original GL05AV source. It requires valid shop UUID, completed Dhaka day and actual PG `repeatable read / read only`. Shop scope and FORCE RLS apply to every query.

- Bounded: at most **100 original receipts**, **1,000 receipt lines** before completed Dhaka cutoff. Larger scans return `PURCHASE_SOURCE_SCAN_OVERFLOW`, all six counters `null`. No truncated totals.
- Counts original receipts, physical source-linked receipts, matching AP, missing recorded AP, source-conflict receipts and receipts with recorded payment/return. Physical evidence requires source purchase order line, exact pack/base units and rounded cost, canonical PURCHASE stock movement and matching immutable COGS event, valid chronological/cutoff evidence, before/after balance and zero unknown stock.
- AP matched only if the same receipt and order have exact commercial amount and plausible recorded chronology. A payable entered after cutoff is not treated as the earlier day's AP. Nonmatched receipt/physical source remains unknown/conflict, never assumed zero.
- Statuses: `NO_RECORDED_PURCHASE_RECEIPTS`, `PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT`, `PURCHASE_RECEIPT_WITHOUT_RECORDED_AP`, `PURCHASE_SETTLEMENT_OR_RETURN_UNRECONCILED`, `INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED`, `PURCHASE_SOURCE_SCAN_OVERFLOW`.
- Every status has `purchaseInventoryJournalsCovered=false`, `supplierApJournalsCovered=false`, `inventoryAssetReconciled=false`, `canPostJournal=false`. Source linkage is not a posted Journal.
- Existing Owner UI has an additional compact GRN↔AP section; forged flags, missing source, inconsistent counters or overflow totals are rejected rather than rendered as approved accounting.

## Local verification (exact task branch)

1. `node --import tsx --test --test-concurrency=1 tests/gl05au-purchase-receipt-ap-source-scope.test.ts`: **4/4 PASS**, including counter/status safety and forged GL assertions.
2. `CI= node --import tsx scripts/gl05au-canonical-owner-http-pg18-qa.mjs`: **PASS**, isolated disposable real PostgreSQL 18, all **271** canonical migrations applied and no-op replayed, authenticated Owner GET HTTP 200, anonymous HTTP 401, Cashier / cross-shop / revoked Owner HTTP 403. Checks no GRN, receipt without AP and physical evidence, correctly matched AP but broken physical evidence, physical GRN→COGS valuation→AP linked, and false journal claims. **Synthetic historic COGS recorded date was backdated only inside the throwaway QA database with an explicitly disabled/re-enabled evidence trigger** to exercise an as-of cutoff. This is not a real vendor receipt or Production source. Disposable container removed.
3. `node node_modules/playwright/cli.js test --config browser-tests/gl05av-supplier.mock.config.ts`: **22/22 PASS**, 390px mobile and 1280px desktop, retaining all 10 GL05AV cases while adding 12 GL05AU cases (linked/missing/conflict/forgery/absent source/overflow).
4. Focused strict TypeScript using temporary standalone `tsconfig.gl05au-targeted.json` with pre-existing Fastify-cookie augmentation: **PASS**. API `npm run build:api`: **PASS**. G07/G08 ON `vite build`: **PASS**. Full monorepo `npm run typecheck` was not rerun; do not claim full TS coverage.

## Integration and release safety

- Previous GL05AU branch is deeply diverged from current Main; never merge its unrelated GL05AL/AO/AP/AR/AS/AT changes just to enable this source. The new branch contains only this reader, existing Owner report additions, focused tests and documentation.
- Current live image observed during task: `ozzyl-billing:off01-g15-shop-optin-20261208` (Healthy), **not** the former GL05AV-specific image. A subsequent release must retain this newer OFF-01 image and G15 Owner opt-in, G07/G08 ALL_SHOPS, COM02 disabled public application, all Compose overlays and the exact existing live migration history.
- Do not deploy a stale snapshot/overlay. Main merge and live activation are separate facts. GL05AV is independently live; GL05AU only becomes live after exact image, schema, API and policy smoke readbacks.
- Vendor invoice independent proof, externally settled bank/cash, supplier refund receipt verification, booked Inventory Asset and AP journals, historical opening GL and full stock asset reconciliation remain **outside** GL05AU. No claim of certified books.

**QA workspace:** `/data/pos/pos-gl05au-main-qa-20261208` (isolated, other agents' dirty worktrees preserved).

## Release reconciliation (2026-12-08)

The separate guarded release installed `ozzyl-billing:gl05au-owner-grn-ap-readonly-20261208` as **app-image-only** over the newer OFF01/G15 production image. Independent health and DB readback verified: healthy app, `/api/ready` 200, 271 unchanged migrations, prior GL05AV+G07/G08+G12/G15 retained. No merchant financial writer or database migration was performed. Production authenticated merchant Owner UAT is still pending, and source linkage does not certify journal posting.
