# Agent 11 — G09/G18 Exact Original Batch Return & Inspection Handoff

**Date:** 2026-11-12 (Asia/Dhaka)
**Status:** SOURCE-ONLY / FOR A00 REVIEW / Pharmacy Mode OFF
**Base main:** `c405dffa78bf2890025ae6a5a4b2c66c30318175`
**Integration owner:** A00 (shared schema, stock, billing, refund and release); Agent 11 owns this narrow pure-domain branch.

## Why this matters
The existing legacy invoice-line return planner can choose a source SALE movement according to list order when multiple FEFO batches were used for **one original invoice line**. Physically receiving three pieces from a customer's hand cannot prove which batch they came from. Applying an arbitrary old SALE reversal would restore the wrong expiry, recall and G06 cost evidence.

This branch adds `src/pharmacy/original-batch-targets.ts`, with `tests/pharmacy-original-batch-targets.test.mjs`, on the latest main. **Do not use this pure helper from an HTTP route until PostgreSQL evidence exists**. The caller must obtain exact original batch SALE movement IDs from a trusted physical-return event, not an unverified client field.

## Implemented pure-domain safeguards

- `planTargetedOriginalBatchReturn` rejects an un-attributed invoice-line quantity, unknown/duplicate original movement, cross-shop, wrong invoice, invoice line or product. Cumulative earlier returns are checked **per original SALE**; no arbitrary FEFO redistribution during return.
- Each original SALE is a locked, shop-scoped canonical record. A partial return cannot exceed the originally dispensed number of pieces and cannot borrow from another batch.
- `planInspectedTargetedOriginalBatchReturn` requires a verified **current return event key**, original SALE movement ID, exact received, inspected, approved-to-restock and damaged piece counts. Old or other-batch inspection evidence cannot authorize resale.
- Every physically received piece is accounted for. For example: of 4 returned pieces, 2 explicitly approved and 2 damaged become **2 SALEABLE + 2 QUARANTINE** in the original batch. Under-inspected/unknown/recalled/expired lot defaults to **all QUARANTINE**.
- Both planners perform no SQL, cash refunds, invoice changes or stock postings. The complete authoritative evidence must be loaded under stable locking by A00's transaction writer. Never trust a request payload claiming `recalled=false`, `inspected=true`, legal OTC class or source movement ownership.

## Important migration constraints for A00

Current main migration manifest reaches **064** (Consent/Dealer/Auth) and independent coupon `065` exists as a guarded candidate. This is **not permission** for Agent 11 to reserve 065/066 or to reuse old `029_pharmacy_mode.sql`. A00 must reconcile current and live migration ledgers and reserve a unique forward-only Pharmacy version.

The conceptual Pharmacy schema (existing unnumbered ADR, no numbered SQL) requires:
1. `pharmacy_batch_movements` immutable SALE rows linking **shop + invoice + invoice line + product + canonical stock movement + batch**; unit `PCS`, positive integers, verified receipt history and cost evidence. Two-shop FORCE RLS, shop-composite FKs, row privileges and immutable movement append fence.
2. A physical return inspection header tied to **shop, canonical invoice, canonical return event, operator and current event key**. Per-original-SALE receipt/inspection quantities with immutable approval. A forged older approved inspection must not be reusable in a new return event.
3. **Two disposition slices for one original SALE movement in the same event** must be permitted. A unique constraint solely on `(shop_id,return_event_id,original_batch_sale_movement_id)` would reject a valid split return. Use one event/source parent row (unique by these three keys) with **two immutable detail slices** partitioned by disposition, or a unique detail key including disposition, plus a CHECK that the slice sum equals physically received pieces. Both protect event replay without duplicate posted stock.
4. Canonical retail `stock_movements.RETURN` must only increase saleable physical stock for the explicitly approved portion. Quarantined physical returned goods need a separate non-saleable accounting destination; do **not** fabricate a retail stock delta or a second refund payment for that portion.
5. Existing `sql/027_tracked_partial_return_events.sql` distinguishes `unhanded_quantity` (reservation release) from `received_quantity` (actual physical return). Neither may be arbitrarily converted to medicine restock; only received and approved pieces can increase saleable inventory.
6. Same transaction must lock canonical invoice, affected products and source SALE batches in stable global order. Recalculate under locks; insert event/inspection, immutable movement slices, existing canonical product stock and refund/credit if applicable, G06 cost evidence, response/idempotency and audit **atomically**. A replay returns stored event data and never posts again. No auto retries when COMMIT outcome is unknown.
7. G06 historical cost evidence from batch receipts must remain immutable, and cost of returned **approved** stock must reference the original sale's recorded cost. Unknown historical cost remains `UNKNOWN`, not current catalog price. Agent 07 reviews this.

## Evidence

QA copied source into isolated `/data/pos/agent11-qa-20261112` and used current-main versions of the five existing Pharmacy suites. Ran:

```bash
node --experimental-transform-types --test \
 tests/hms-medicine-import.test.mjs \
 tests/hms-import-reconcile.test.mjs \
 tests/pharmacy-fefo-allocation.test.mjs \
 tests/pharmacy-dispensing-policy.test.mjs \
 tests/pharmacy-migration-namespace.test.mjs \
 tests/pharmacy-original-batch-targets.test.mjs
```

**49/49 isolated local Node tests PASS** — 35 existing Pharmacy baseline + **14 new targeted-return tests**; exit code 0. These do **not** demonstrate PostgreSQL 18 or business transaction integration; source branch was not merged or deployed.

## A00 next actions and HOLD

- Reserve Pharmacy migration only after latest main/live reconciliation, then implement the smallest sidecar schema and prevent zero/negative stock by database constraints, locks, idempotency and two-shop FORCE RLS.
- Coordinate Agent 06 (tracked partial returns/refund) and Agent 07 (historical COGS) ownership and source-level tests before shared writer changes.
- Local disposable PG18: migration/replay/checksum, forged shop/owner/verification and prescription evidence, two-way concurrent physical receive/return, split inspection and exact original batch rollback. Add browser/Capacitor UI only after backend authoritative tests.
- Source HMS medicine count/hash is **not yet verified**; MedEx rights and DGDA registration classification must not be presumed. Production Pharmacy Mode OFF pending regulatory/operator approval, paired independent DB+private media restore and A00 release GO.

**Truth:** source-only pure logic + 49 local focused tests PASS. PG18, canonical checkout/refund, browser, compliance, backup/restore and production deployment are **NOT YET CERTIFIED**.
