# Agent 14 — G16 B2 Location Stock / Legacy Cutover Contract (P2)

**Status:** DESIGN ONLY / NO-GO runtime and migrations. **Date:** 2026-11-11.
**Source baseline:** main at 6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df. Document branch task/g15-g16-architecture-design-20261111. A00 owns final integration, Agent 05 inventory, Agent 06 orders, Agent 08 finance, Agent 11 pharmacy, Agent 13 migrations/recovery.
**Related:** [Architecture ADR](G15-G16-FUTURE-OFFLINE-MULTIBRANCH-ADR-20261111-BN.md) · [B1 Access](G16-B1-BRANCH-IDENTITY-AUTHORIZATION-SECURITY-DESIGN-20261111-BN.md) · [A00 Gates](G15-G16-A00-INDEPENDENT-REVIEW-AND-P2-GATES-20261111-BN.md).

## 1. Verified source-to-impact map (NOT a production assertion)

| Current main source | Actual contract | B2 consequence |
|---|---|---|
| sql/006_stock_barcodes.sql + src/stock-repository.ts | Product stock_on_hand is shop scoped; immutable stock_movements records source product, delta, before/after, original invoice line and reversal references. | Historical events remain untouched; never interpret old shop-wide before/after values as branch-wide history. |
| sql/023_order_delivery_credit.sql + src/order-stock-engine.ts | Product reserved_pieces cannot exceed physical; invoice line reserves remain linked through partial handover and return; actual stock SALE is recorded at physical handover, not reservation. | Every outstanding reservation needs a proven source location; handover, cancel, partial return and refund remain in the same original-order lineage. |
| sql/029_catalog_measured_units.sql | Product stock base units are integer PCS, grams, millilitres or millimetres; original invoice unit_code snapshot preserved. | No cross-product quantity summing; retain exact product-specific integer base units, not floating quantities or converted historic labels. |
| src/stock.ts, src/order-stock-engine.ts | Sale, void and return share the same transactional stock and financial authority. | Extend existing service behind approved source-epoch gating; no independent branch stock engine or dual checkout. |
| sql/013_stock_intelligence.sql | Damage and low-stock threshold are shop-level capabilities. | A future damage event must debit one physically evidenced location; shop-wide low-stock alert becomes a derived aggregate. |
| src/migration-manifest.ts | Main source manifest reaches 055, parallel 056–059 candidate lineages. | A00 checks true applied ledger, exact checksums and reservations; this proposal reserves no migration number. |

## 2. Proposed relational model, source of truth and invariants

Proposed logical tables only; not executable migration:

- **inventory_locations:** composite shop/branch identity; SALEABLE, WAREHOUSE or QUARANTINE type; active, revision, unique identity under shop. A warehouse/location cannot change tenant.
- **location_stock:** unique (shop_id,location_id,product_id), physical_base, reserved_base, revision; bounds 0 <= reserved_base <= physical_base (consistent with existing MAX_PIECES).
- **location_stock_events:** immutable (shop_id,id,location_id,product_id,kind,delta_base,before_base,after_base,original_source_event_id,actor_id,time). Unique logical source identity and composite FKs prevent the same return/handover/adjustment from incrementing two locations.
- **line_location_reservations:** (shop_id,invoice_id,invoice_line_id,location_id,reserved_base,revision), pinned to order and original source. Multi-location allocation for the same line is outside the first pilot; if later needed, explicit allocation slices and exact handover matching.
- **transfer events and in-transit bucket:** B4 future ownership, not enabled at B2. Transfers cannot be hidden sales, cash or COGS receipts. Existing stock_movements retained as immutable historic evidence; A00/Agent 05 must choose a single **authoritative** post-cutover ledger with read-only compatibility projections.

**Per-SKU conservation (all quantities use that product's integer base units):**

    P_owned(product) = SUM(location physical) + in_transit
    R_open(product) = SUM(location reserved)
    available(location,product) = physical(location,product) - reserved(location,product) >= 0
    physical_after = physical_before + immutable_event_delta

For B2 with transfers disabled, in_transit = 0. QUARANTINE stock contributes to physically owned count but is **not** saleable. Every active invoice reservation must reconcile exactly with location reserved stock or be individually documented and quarantined before activation. Never declare a leftover balance as sellable.

On B4 dispatch, source physical decreases and in_transit increases exactly once. On confirmed receipt, in_transit decreases and destination physical increases exactly once. This preserves **owned quantity**, which differs from the sum of on-premises balances during transport. Reservation-bearing stock is not transferable unless atomically released or explicitly reallocated.

## 3. Conservative migration/cutover phases

**C0 — Read-only physical reconciliation on restored copy:**

1. Capture authoritative, timestamped shop product stock_on_hand, reserved_pieces, track_stock, unit_code and stock-movement evidence. Compare historical ledger with verified opening evidence; a simple sum of deltas is not conclusive for legacy baseline rows.
2. Aggregate **active** invoice line reservations and check product reserved totals; account for previously returned unhanded quantity, cancellation and partial handover; document every mismatch.
3. Collect physically counted product quantities for each actual branch, warehouse and quarantine location. Single known-location shops can get one verified default physical location. Where multi-site provenance is unknown, mark UNKNOWN_PROVENANCE and **do not allocate** stock based on sales, address or arbitrary equal division.
4. Confirm physical counts and outstanding reservations exactly reconcile per SKU and source invoice line. Never silently create opening stock to clear a variance. Require Owner/Inventory approval for corrections.
5. Record evidence digest, source row counts, events watermark and intended location assignments. No production write.

**C1 — Shadow read-only mapping:**

- Compare a projected location ledger against current shop-wide source **without** allowing both to accept stock writes. Audit purchase receiving, supplier returns, damage, owner correction, immediate checkout, tracked reservation, handover, return and void call paths.
- Demonstrate exact integer units (grams/millilitres/millimetres), COGS provenance stability (UNKNOWN cost stays UNKNOWN), existing refund evidence and owner/cashier authorization. Call out Agent 11 batch/expiry constraints as separate sign-off.
- Find the latest stock event watermark; block or account for new source changes before cutover. A snapshot alone has a time-of-check/time-of-use race.

**C2 — Per-shop bounded authority switch, future GO only:**

- Coordinate with A00 and inventory owner: use a measured **shop writer fence / authority epoch** so no old stock-changing worker or checkout request can post across cutover. All stock mutation routes must be enumerated and fenced; a partially updated writer set is NO-GO.
- Under one consistent lock strategy (invoice -> affected invoice lines -> sorted location/product rows), seed exactly one authoritative location state and exact open reservations from verified final source. Mark stock_authority_epoch/mode atomically with audited mapping.
- Switch **all** inventory writers in the same approved release window: normal sale, tracked sale/reservation, handover, cancellation, full/partial return, refund, supplier receive/return, damage, stock correction, optional stock and pharmacy mode. A00 coordinates shared files.
- No guessed UPDATE of historic invoice/stock events. Old original invoice ID, unit snapshot and payment/settlement history must remain intact.

**C3 — Prove reconciliation or fail closed:**

- Compare per-product physical, reserved and available to cutover snapshot + precisely identified subsequent events. Sum location owned + in-transit without double counting. Block branch features on discrepancy.
- If nothing posted after switch, documented disable/fence might be safe. If **any** location event has posted, simply pointing code back at old catalog totals is data loss: A00 must approve forward reconciliation/failback and preserve event identity.
- Require independent restored-copy encrypted DB+private-media test, migration checksum, writer-epoch assertions, large-SKU lock/pool benchmark, and on-site counted stock acceptance.

## 4. Edge-case design rules

| Case | Required behavior |
|---|---|
| Single-branch merchant with one physically verified site | Verified one-location opening mapping; old invoices keep unknown historic branch where not evidenced. |
| Multi-site merchant has only shop-wide count | B2 HOLD until physical count and open-order reserve origin verified; no fabricated distribution. |
| Reserve 10, deliver 4, return 2 unhanded, deliver remainder | Original line and source-location reservation conserved, no double decrement. |
| Full/partial return received at another site | Record *actual* receiving location and immutable original-sale reference; never assume cashier's currently selected branch is original. |
| Product changes stock tracking ON/OFF | Must not fabricate prior stock or reserve free-text lines. Transition needs explicit new evidence. |
| Disabled/closed branch | Stop new posting; historical invoices, origin, grants and movement references remain intact. |
| Concurrent sale, damage and transfer on last available units | Sorted locks plus guarded update; no negative available or double allocation. |
| Measured SKU KG/G, L/ML, M/CM | Exact integer base units; no cross-unit totals, float rounding or mutating historical unit snapshots. |
| Separate tenants accidentally share a product barcode/name | No shared inventory, no cross-shop transfer without an explicitly different future product model. |
| Migration snapshot races old source writer | Epoch fence makes either old write precede final snapshot or abort; never silent dual authority. |

## 5. Future acceptance matrix — 14 cases, ALL NOT RUN

| Case | Required negative or positive assertion |
|---|---|
| B2-T01 | V1 flag OFF: prior single-shop sale, receipt, return and stock movement unchanged. |
| B2-T02 | One-location opening exactly equals verified shop physical and reservation balances. |
| B2-T03 | Multi-site count mismatch fails cutover with no newly sellable stock. |
| B2-T04 | Open invoice-line reservation lacking origin fails activation (cannot guess). |
| B2-T05 | Parallel checkout/purchase/return during epoch switch produces one accepted source, no double posting. |
| B2-T06 | Partial handover and unhanded return conserve reserved quantity and exact original line. |
| B2-T07 | Returned goods at different receiving branch append new evidence, preserve original stock event. |
| B2-T08 | Original invoice money/discount/tax/COGS, especially UNKNOWN cost, unchanged. |
| B2-T09 | Last-unit concurrent buyers never oversell or allocate reserved physical stock twice. |
| B2-T10 | Cross-tenant and unauthorized branch ID substitution blocked by composite FKs, FORCE RLS and current grants. |
| B2-T11 | Branch closure preserves immutable financial and movement history. |
| B2-T12 | Untracked products continue valid sales with tracking off. |
| B2-T13 | Gram, millilitre and millimetre stock equations hold exactly. |
| B2-T14 | Native PG18 restored-copy, ordered forward migrations, privilege tests, p95 lock/capacity and failback reviewed. |

**A00 GO prerequisites:** source reconciliation evidence, measured on-site counts, branch-grant authorization, Agent 05/06/08/11/13 approvals, **live** migration ledger namespace decision, full writer inventory, exact combined-SHA PG/browser/Android QA and restore signoff. **Current status: NO implementation, NO migrations, NO tests, NO deploy.**
