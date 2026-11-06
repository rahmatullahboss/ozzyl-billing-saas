# Master Agent 00 — Agent 02 Stock Engine Review & Agent 01 Compatibility Gate

**Date:** 2026-11-06
**Baseline:** `main` `29bd64551cf6190faaf8ef10e11b47e71da4901b`
**Agent 02 reviewed source:** `ab281aae46a614f6251273d2a07196cffbefd804`
**Isolated integration branch:** `integration/order-delivery-wave1-20261106`, cherry-pick `d830366`
**Scope:** Non-production review. Do not merge into `main` or deploy until Agent 01 compatibility + real PostgreSQL integration pass.

## Independently verified

- `npm run typecheck`: PASS.
- `npx tsx --test tests/order-stock-engine.test.ts tests/order-stock-concurrency.test.ts`: 13/13 PASS.
- `npm test`: 42/42 PASS on isolated current baseline. The 13 stock tests use serialized/mock transaction adapters; they are NOT native concurrent PostgreSQL certification.
- Git feature branch changes exactly four exclusive files; no existing invoice/stock/shared application file edits.

## Blocking mismatch with Agent 01 uncommitted draft

**Do NOT deploy these pieces together without resolving every item below.**

1. **Schema identity mismatch:** Agent 02's `handoverTrackedOrderStock()` writes `stock_movements.handover_line_id` pointing at a specific `invoice_handover_lines.id`. Agent 01's `sql/021_order_delivery_credit.sql` draft currently adds `handover_id` / `handover_invoice_id` instead. Choose ONE canonical identity: **handover_line_id (UUID, composite tenant-safe FK `(shop_id,handover_line_id) -> invoice_handover_lines(shop_id,id)`, unique for tracked SALE)**, preserving the legacy SALE/VOID uniqueness through the existing conditional index. Add a suitable `UNIQUE(shop_id,id)` on `invoice_handover_lines`, validate handover line's invoice, and reject inconsistent product references.

2. **Duplicate mutating logic:** Agent 02's engine already inserts `invoice_handover_lines`, updates `invoice_lines.delivered_quantity` and `invoice_lines.reserved_pieces`, reduces `catalog_products.stock_on_hand` + `reserved_pieces`, and inserts the stock movement inside one transaction. Agent 01's `appendHandover()` draft ALSO inserts handover lines and updates quantity/line reserved. **Backend must delegate mutation to engine exactly once**, and only create the parent handover record, read resulting aggregates, update delivery stage and audit. Otherwise duplicates/overdelivery are inevitable.

3. **Reserve and release double updates:** `reserveTrackedOrderStock(tx,shopId,invoiceId)` already updates product and invoice-line reservation columns. Backend draft `createOrder()` additionally manually updates `invoice_lines.reserved_pieces` from its `OrderStockPort.reserve` return. `releaseUnpaidUndeliveredOrderStock(tx,shopId,invoiceId)` releases both columns. Backend must not apply the same update again; use a thin port adapter or direct engine API.

4. **Port signature mismatch:** Backend's `OrderStockPort` draft uses `reserve(tx,shop,actor,stockLines)`, `handover(tx,shop,actor,handId,invoiceId,lines)`, `release(tx,shop,actor,lines)`. Stock engine exposes `reserveTrackedOrderStock(tx,shop,invoiceId)`, `handoverTrackedOrderStock(tx,shop,invoiceId,handoverId,items,actor)`, `releaseUnpaidUndeliveredOrderStock(tx,shop,invoiceId)`. Agent 00 must register a thin **single-authority adapter** once schema is aligned. Do not implement a parallel stock mutation engine in Agent 01.

5. **Existing instant checkout remains a risk:** Current `src/app.ts` uses `applySaleStock` which only checks physical stock; after reservations exist it must use `applyReservationAwareImmediateSale`. Current stock OUT/CORRECTION endpoints also need `assertPhysicalStockAdjustmentAllowed` inside the same tenant-scoped transaction and product lock. Existing `GET /products` must return both `reservedPieces` and `availablePieces`, preserving `stockOnHand`. Agent 00 owns these shared integration edits.

6. **Legacy void guard:** Old invoice `/bills/:billId/void` and `reverseInvoiceStock` should reject tracked invoices or route them to the dedicated restricted tracked-order cancel flow. No double stock compensation, no false cash refund.

7. **Payment age semantics:** Current draft `orderReport()` uses `expected_delivery_on` to classify overdue outstanding payment. Delivery overdue date is **not** automatically the customer payment due date; either add a separately validated `payment_due_on` field (with explicit owner UX), or report outstanding without an 'overdue payment' label. Do not invent due dates.

8. **Tracked stock toggle:** Current engine fails closed if an untracked deferred order is later turned into tracked product without a reservation. Agent 00 must guard `track_stock` changes across outstanding tracked orders, or supply an explicit safe reconciliation flow. Turning OFF tracking cannot erase a previous reservation.

9. **RLS/privileges/SQL constraints:** Need `reserved_pieces BETWEEN 0 AND stock_on_hand`, append-only handovers and stock movements, composite shop-scoped foreign keys, matching grants to `ozzyl_app`, repeat-safe Migration 021. Test old stock/movement hashes unchanged.

## Real database acceptance gates

- Isolated native PostgreSQL tests with 5 pieces: reserve 5, hand over 2 + 3 as **two** events on the **same** invoice line; verify stock movement BEFORE/AFTER chaining, exactly-once idempotency and no unique-constraint errors.
- Concurrent last-piece reserve vs immediate legacy sale and vs stock correction, using real independent DB connections and deterministic lock order; 1 winner maximum.
- Same key replay, changed key/body 409, cross-tenant IDs fail, cashier cannot collect later due/hand over in owner-only routes.
- Counterfactual stock-tracking ON/OFF transitions, rollback on failed handover and exact reservation cancellation.
- `npm run qa:prepare`, complete `npm test`, browser checkout/receipt regression, clean build, restore:qa.
- Until these pass: **NO main merge/push, NO production migration, NO Docker rollout.**

**Agent 01 coordination:** This review file is Agent 00-owned in isolated integration branch. Agent 01's uncommitted worktree must not be overwritten, rebased or modified without its own consent. Send the eight conflict fixes to Agent 01 before it finalizes SQL 021 and API implementation.
