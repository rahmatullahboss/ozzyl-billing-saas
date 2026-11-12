# G09/G18 Pharmacy batch/expiry/return — PostgreSQL 18 integration ADR (NOT executable)

**Date:** 2026-11-11. **Status:** A00 review / schema reservation REQUIRED / runtime OFF.
**Task branch baseline:** `main@6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df`.
**Owner:** Agent 11 for Pharmacy; A00 owns `src/migration-manifest.ts` and all shared financial/stock integration. Agent 07 owns G06 COGS.

This document is deliberately **not a numbered SQL migration**. The 2026-11-08 candidate's `029_pharmacy_mode.sql` collides with canonical `029_catalog_measured_units.sql` and MUST NOT be merged/renamed in place. `056–058` Dealer and `059` Consent are candidate namespaces. After A00 reconciles exact main/live migration ledgers, reserve the **next unused** `NNN`; `060` is a proposal, not permission.

## 1. Reuse map and non-negotiable boundaries

| Area | Canonical main source | Pharmacy adapter obligation |
|---|---|---|
| Billing, posted invoice, exact minor units | `src/app.ts`, invoice-ledger tables | Preflight legal class/expiry, write batch movements in the *same* posted-invoice transaction; never a second checkout |
| Physical stock, SALE/VOID and product locks | `src/stock-repository.ts` | Lock canonical product then batch rows; if insufficient eligible stock rollback **all** |
| Tracked orders, reservations, handover | `src/order-delivery-repository.ts`, delivery stock engine | Reservation is not physical dispense; FEFO physical debit at proven handover, never at unpaid intent |
| Partial return, refund cash ledger | `sql/027_tracked_partial_return_events.sql`, `refund_records`, order return writer | Reuse canonical return `partial_return_id` and original `invoice_line_id`; refund money only through existing ledger |
| Full paid refund / void | `src/retail/refund-repository.ts`, canonical void | Restore original batch once, event-linked, with quarantine for expired/recalled/damaged |
| G06 true historical COGS | `sql/055_cogs_evidence_sidecar.sql`, `src/retail/cogs-*` | Preserve immutable batch receipt cost provenance; unknown source cost remains `UNKNOWN` |
| Shared React/Capacitor | `web/BillingWorkspace.tsx`, `web/main.tsx` | Extend current shared UI, no second billing, scanner or native authority |

At registration, Pharmacy product MUST be a catalog product with `track_stock=true` and `unit_code='PCS'`. Existing measured-unit catalog (`KG/G/ML/L/M/CM`) remains available to **Retail**; do not silently convert medicine pieces into measured units. Future pack/strip conversion needs verified factor snapshot and explicit approval.

## 2. Proposed physical sidecar model (conceptual, no SQL committed)

- **Activation policy:** global server-side `OZZYL_PHARMACY_ACTIVATION_ALLOWED=false` and independently approved shop policy; both checked on every server write. A manually toggled owner form does not authorize medicine dispensing. Existing Retail has no pharmacy table requirement until approved migration.
- **Reference catalog:** `medicine_reference_catalog(source,source_key,brand,generic,strength,form,manufacturer,pack_size,source_verified=false,registration_evidence_id nullable)`. HMS-only non-PHI data, imported with independent source count, SHA-256-approved export and imported-key reconciliation. No application `UPDATE/DELETE` on global reference data; no DGDA verified flag based on MedEx/HMS alone. A repeated HMS import uses insert-once and full source-field comparison; conflicting upstream edits are blocked for separate reviewed correction, and existing `source_verified` or registry metadata are **never reset by a source refresh**.
- **Link:** `pharmacy_product_profiles(shop_id,product_id,reference_id,verified_legal_class nullable,policy_evidence_ref nullable,units_per_pack)`; composite `(shop_id,product_id)` FK to canonical product. Client-controlled `prescription_required=false` must not authorize an OTC class.
- **Batch:** `pharmacy_batches(shop_id,id,product_id,batch_number,expires_on,received_pieces,saleable_pieces,quarantined_pieces,...) `; require integer >=0, max bounds and saleable+quarantined <= physical available. **Do not** use a single mutable `remaining_pieces` as both saleable and quarantined. If full physical balance includes returned but nonrestockable units, report separately from sellable. Only received/verified lots may increase physically.
- **Immutable receipt lot evidence:** `pharmacy_batch_receipts(shop_id,id,batch_id,source_goods_receipt_id nullable,quantity_pieces,purchase_unit_cost_minor nullable,received_at,actor_id,source_hash)`. Each new intake has own evidence even if `batch_number/expires_on` are equal. Do not overwrite prior purchase price. Agent 07 reviews linkage to G06.
- **Immutable movement:** `pharmacy_batch_movements(shop_id,id,batch_id,product_id,kind,delta_physical,delta_saleable,delta_quarantined,invoice_line_id nullable,stock_movement_id nullable,receipt_id nullable,original_batch_sale_movement_id nullable,return_event_id nullable,recorded_at,actor_id)`. Movement kind and references must be constrained; use composite shop-bound FK and RLS to avoid cross-shop linkage. Original `SALE` references immutable invoice line, its canonical `stock_movements.id`, and selected batch. Refund/return references the exact prior SALE movement; batch id must match the original.
- **Return event:** reuse existing `invoice_order_partial_returns.id`, `invoice_order_returns.id`, or `refund_records.id` as appropriate; if unified event identity is necessary, A00 owns a validated mapping table. Store `request_hash`/idempotency scoped to shop+invoice+action+key, immutable result snapshot, and a unique `(shop_id,return_event_id,original_batch_sale_movement_id)` fence. **The pure `resolveOriginalBatchReturnEvent` planner is NOT a substitute for these constraints.**
- **Quarantine evidence:** return to original batch only; expired, recalled, damaged, uninspected, or legally unresolved stock is physically recorded but not saleable. If a batch expires later, exclude it from FEFO without altering historical movements. Every original SALE movement needs independently recorded server-side receipt, inspection and restock approval evidence before its returned units can be marked saleable; missing flag is **not** false. The caller must check the batch's *current* recall/quarantine state under lock, not only an historical sale snapshot. Reject ambiguous split-batch physical returns or quarantine them.
- FORCE RLS on all shop-side tables, composite FK, `GRANT SELECT,INSERT` only where supported, no UPDATE/DELETE on immutable movement/receipt rows. Privileged importer role is distinct from application role. Validate owner app role does not bypass FORCE RLS.

## 3. Exact transaction and lock sequence (to be implemented by A00 after migration reservation)

1. Authorize shop membership and medicine operator; check **server-trusted** global/shop Pharmacy approval, DGDA registration evidence, legal class, prescription/restricted rule per line. Require product `PCS`, tracked stock and complete medicine identity.
2. Recheck idempotency under transaction and lock the canonical invoice/return or checkout scope, then lock **all canonical `catalog_products` rows ordered by product UUID**. For a return, load the immutable original SALE and all earlier batch returns.
3. Reconcile physical minus reserved versus proposed dispense. For tracked orders, an undelivered reservation must **never** appear as a sold/dispatched batch; physical batch debit occurs only on successful, authorized handover.
4. Lock batch rows in a consistent order **across all products** (shop/product ID then `expires_on`, batch ID), validate today's business-local date on the server, quarantines/recalls, and eligible quantities; plan FEFO from locked rows.
5. Apply canonical product stock, reservation changes, sale/delivery/return `stock_movements`, batch quantities, immutable receipt/batch movement, invoice/line/evidence, return credit and any **recorded** refund to the existing immutable finance ledger, plus audit/idempotency response, all in **one DB transaction**. An exception in any step rolls back every step.
6. Require `saleable>=0`, `quarantined>=0`, no negative physical/available/reserved, no double debit, and cumulative returned pieces per batch SALE <= original sold pieces. On replay serve the immutable original event result; never apply stock/money again. On fingerprint conflict return 409.
7. Avoid deadlocks by rejecting unsupported mixed flow before locking; bounded DB retry only for safe, idempotent serialization/deadlock errors. Never tell client "sale successful" before durable DB commit.

### Source-level conflict to resolve

The legacy candidate reversed whole invoice `SALE` movements on `VOID/REFUND` regardless of prior partial returns. It also exposed a client-editable `prescriptionRequired:false` path. Neither can be brought into the current `main` unchanged. The existing `027` partial-return line has `received_quantity`, `restockable`, `restocked_pieces`, so Pharmacy must distinguish cancellation/released reservation from physically **received** return; never restock for `unhanded_quantity`.

## 4. Acceptance gates (no blanket PASS asserted)

- A00 release migration number, immutable schema SHA and exact combined local QA SHA. `029_catalog_measured_units.sql` remains unchanged. Disposable PostgreSQL 18 migration twice, checksum and live-ledger compatibility.
- FORCE RLS two-shop, foreign key cross-tenant attempts, least-privilege writes, unauthorized owner/cashier/operator, unknown OTC and prescription-required fail closed.
- 2+ products, 2+ batches, same-day expiry, expired yesterday/today, FEFO tie order, damaged/expired return quarantine, concurrency races, idempotency/replay conflict and no negative stock.
- Main existing ordinary Retail billing, reservation/delivery, full/partial returns and refunds remain intact; inspect `stock_movements`, `refund_records`, G06 evidence and invoice immutable history after errors and replays.
- HMS source count and digest, dry-run rejected rows, repeat import idempotency, imported-key count, no PHI. MedEx flag OFF unless permission, DGDA verifier not forged.
- Browser/Android-compatible UI (desktop/mobile), isolated PG18 local QA, DB+private-media restored-production-copy drill, regulatory/operator approvals and A00 signoff before production.
