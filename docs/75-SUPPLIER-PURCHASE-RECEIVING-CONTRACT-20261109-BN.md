# Ozzyl POS G01/G02 — Supplier, Purchase, Goods Receiving & Pack Conversion Contract
**Date:** 2026-11-09 · **Base:** `origin/main@cce6bb3` · **Branch:** `task/pos-supplier-purchase-foundation-20261109`
**State (2026-11-09 task branch):** Phase I supplier + purchase DRAFT schema/API/owner UI built and undergoing release gates. Goods receiving, supplier payable and physical stock posting remain NOT IMPLEMENTED. A task-branch code change alone is not live.
Parent backlog: [73 — Universal Retail Gap Master](73-UNIVERSAL-RETAIL-GAP-MASTER-20261109-BN.md).

## Goal
Every normal retail shop can register suppliers, order stock in buying packages, receive part/all of a purchase, add physical stock **exactly once**, record supplier payable and later manual payments, and understand the business movement without treating a purchase as a retail sale or double-booking a management Expense.

## Primary flow
Supplier -> Purchase Draft -> Owner Confirm/Approve -> Physical Goods Receipt (partial or full) -> Supplier Payable -> Partial/Full Payment -> Purchase History/Reports. Cancellations/returns become new compensating audited events; never delete original receipt or mutate historic supplier cost.

### Phase I: Supplier + Purchase Draft (no inventory posting)
Candidate next free forward SQL migration: `030_supplier_purchase_drafts.sql` (verify latest main before adopting; previous 029 live). Design tables:
1. `retail_suppliers`: `id uuid`, `shop_id uuid`, `name text`, `phone text nullable`, `contact/address nullable`, `active boolean`, `created_by`, timestamps; `UNIQUE(shop_id,id)`, duplicate normalization and appropriate active-name policy.
2. `purchase_orders`: `shop_id`, `id`, `supplier_id`, `status DRAFT|ORDERED|PART_RECEIVED|RECEIVED|CANCELLED`, exact integer money totals, version and actor/time, optional reference/date; `FOREIGN KEY(shop_id,supplier_id)`.
3. `purchase_order_lines`: composite `shop_id, purchase_order_id`, composite `shop_id,product_id`, `line_no`, product name/unit snapshot, `package_label`, `content_base_units_per_package` integer, exact `ordered_pack_quantity` numeric(12,3), `unit_cost_minor` per buying package (integer poisha), `ordered_base_units` integer exact; bounded quantity & price; duplicate product lines either rejected or summed deterministically.
4. Owner-only create/modify/cancel DRAFT; ORDERED immutable commercial terms, change by explicit revision event. DRAFT creation **never** changes stock, expense or AP. Cashier cannot view owner supplier costs.
5. Runtime role `ozzyl_app` has scoped SELECT/INSERT and carefully selected UPDATE columns; every new tenant table FORCE ROW LEVEL SECURITY + tenant policy via transaction-local `app.shop_id`. Cross-tenant composite FKs on all references.

### Phase II: Receiving + stock events
- Candidate follow-on migration (distinct forward number after confirmed main): `purchase_receipts`, `purchase_receipt_lines` linked to order/line and shop; stock `PURCHASE` event linking receipt-line ID must be uniquely enforced and existing CHECK(kind/SALE/VOID) revised forward without rewriting history.
- Owner receipt submit (one `idempotency-key`) begins scoped transaction, rechecks owner/session/subscription with locks, locks PO and products in sorted order, validates remaining ordered quantity, prevents overreceipt, performs stock `before + received_base_units = after`, writes receipt snapshot and immutable stock movement, then saves response JSON before commit. Partial receipt allowed. Duplicate key replay returns same receipt; different body same key -> 409.
- Product must be tracked before receiving; for untracked products require explicit separate policy, **never silently add phantom physical inventory**. Mixed scanned/pack/loose quantities must all end in canonical base units.
- Reserve counts remain untouched during receiving. Reports must show received vs ordered and supplier payable separately from retail revenue.
- Error/retry/concurrency simulations include `SELECT ... FOR UPDATE`, tenant RLS, same-key racing; no duplicate supplier stock.

### Phase III: Supplier Payable & payments
- AP booked only for actual accepted receipts, not an unapproved PO and not a retail invoice. Ledger must avoid treating goods purchase as operating Expense again. Purchase cash outflow/Bank ledger is not auto-confirmed by MANUAL_BANK/MOBILE records.
- Payment events immutable, dated, scoped; supplier due = accepted receipt amount minus recorded payments and approved purchase credits. Overpayment blocked; refunds post explicit events. Supplier cost snapshots support subsequent weighted-average/FIFO COGS but **no net-profit claim until certified**.
- Returns and rebates added only after Phase II stable; no editing original posted receipt rows.

## Physical unit policy (G02)
- **One inventory balance** per catalog product in smallest base PCS, gram, millilitre or millimetre. Vendor can sell a package whose content is expressed in that same product sale unit; `shared/purchase-pack-conversion.ts` performs pure exact conversion without Number rounding.
- Examples: 10 cartons x 12 PCS -> 120 PCS; sell 3 cartons worth (36 PCS) + 5 pieces -> 79 PCS. Two 25 KG sacks -> 50,000 grams; sell 100g -> 49,900 grams. Three 1.5L bottles -> 4500 ml, but a *physical sealed bottle product* is not auto-interchangeable with loose liquid unless explicit repack event exists.
- Product unit is snapshotted into PO line; conversion factor `content_base_units_per_package` is snapshotted and immutable once received. Supplier/lot pack size changes must not rewrite existing deliveries. Formula `received_base_units = pack_count_thousandths * base_units_per_pack / 1000` with BigInt divisibility check; otherwise reject fractional pieces/grams.
- Cost per buying pack, landed freight and discounts need approved cost allocation/rounding policy before Phase III. No guessed margin/COGS.

## Implementation order and evidence
1. Foundation branch: pure pack conversion helper + tests. **Completed and saved** in `3323bb3`.
2. Phase I current task branch: forward migration `030_supplier_purchase_drafts.sql`, Supplier CRUD, DRAFT create/list/detail, confirm/cancel, owner-only responsive UI and two-tenant PostgreSQL security tests. **QA PASS; release certification in progress.**
3. Phase II task branch: idempotent receipt and stock movement with concurrency, purchase receiving UI and durable audit; full restore upgrade rehearsal.
4. Phase III task branch: payable, partial settlement, vendor returns and report proof; reconcile with Expense/Bank before calling release-ready.
5. Merge only each phase after local exact-commit tests, mandatory production backup/restore, independent security review, non-force integration; deploy with post-release smoke if safe.

**Current QA:** `node --import tsx --test tests/purchase-pack-conversion.test.ts` **4/4 PASS**; `node --import tsx scripts/verify-weighted-stock-qa.mjs` **180 PASS, 7 SKIP, 0 FAIL** including Supplier/Purchase tenant/RBAC/atomic draft evidence and 030 double-migration; Chrome Supplier/Purchase owner UI batch 17 **PASS**. `npm run typecheck` and `npm run build` **PASS** before final review. **Still no stock receipt/AP**; phase I deployment must be verified separately.
