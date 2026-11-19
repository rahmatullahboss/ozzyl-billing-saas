# STOCK-02 — G16 Original Tracked-Order Lifecycle (Draft / HOLD)

**Repo:** rahmatullahboss/ozzyl-billing-saas
**Server:** /data/pos
**Isolated worktree/branch:** ozzyl-stock-02-g16-order-lifecycle-20261119 / task/stock-02-g16-order-lifecycle-20261119
**Source baseline:** 57430dc41c4efe8afe1d0869d999433ce9e2c6f3 (A00, PR #110 follow-up candidate)
**Mode:** Unnumbered candidate only. Do **not** merge main, run live SQL, enable production, or deploy.

## Verified implementation

- Existing **original** `POST /orders`, `POST /orders/:id/handovers`, and `POST /orders/:id/cancel` remain the business writers and the single `orderWrite` / `scopedTx` boundary.
- G16 ACTIVE, **unpaid original tracked-order, verified PCS source** is routed through `g16_apply_original_tracked_order_line`, a narrow NOLOGIN security-definer owned by the *existing* `ozzyl_g16_bill_poster`. It atomically updates original `catalog_products`, `invoice_lines`, `location_stock`, `line_location_reservations`, immutable `location_stock_events` and, for handovers, original `invoice_handover_lines` and `stock_movements`.
- The immutable original invoice issuing branch and every original handover's branch are stamped before their inserts. No browser-supplied branch is accepted on later handovers/cancellations; branch is recovered from original source lines.
- Original `invoice_payments`, `refund_records`, cash shift and SERIAL-P0/electronics custody writers remain unmodified. Original serial allocate/handover/release hooks are kept in the same original transaction; **G16 ACTIVE serialized electronics and pharmacy/batch products fail closed until SERIAL-P0 and batch-specific source custody are independently certified**.
- Provenance constraints: original source location must be active SALEABLE, have an opening/GRN/transfer-receipt event, have balance matching the single global catalog and the exact line-level reservation claims, belong to the invoice issuing branch, and pass exact actor/session/branch/authority-epoch checks. No silent location or quantity fallback.
- User-selected location is allowed **only on new order creation**; later operations use the committed original line source. Verified source locations in the same issuing branch can be used line-by-line, but **cross-branch order splitting is not certified**.
- Double reserve, over-handover, duplicate cancel, unproven opening, invalid session, foreign shop, wrong branch and competing handover/cancel are denied without partial postings.
- G16 flag OFF / LEGACY order stock flow and already-successful immediate-sale remain unchanged.

## Disposable real PostgreSQL 18 / Fastify QA

Run in a **fresh, throwaway** PG18 container **only**. Scripts refuse an existing `DATABASE_URL`, `DATABASE_OWNER_URL`, `G16_DATABASE_URL` or production mode; never run these on a live DB.

```bash
docker run --rm -d --name ozzyl-stock02-pg18 -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=g16qa -p 127.0.0.1:55580:5432 postgres:18
node --import tsx scripts/g16-pg18-runtime-qa.ts
node --import tsx scripts/g16-tracked-order-pg18-qa.ts
node --import tsx --test tests/order-stock-engine.test.ts tests/order-stock-concurrency.test.ts tests/order-return-guards.test.ts tests/g16-stock-compatibility.test.ts
npm run typecheck
```

- Original G16 real-PG18 baseline: **34/34 PASS** (prior original baseline QA, rerun on this isolated fixture).
- STOCK-02 new, actual PG18 + authenticated Fastify: **13/13 PASS**. Includes idempotent HTTP, partial/final handovers, concurrency, void-release, zero money, cross-shop, two-branch, source provenance and invalid session.
- Focused existing legacy/concurrency/return guards: **39/39 PASS**.
- TypeScript: PASS.
- Tests modify **only disposable local PG18**. New SQL is an **UNNUMBERED candidate**, not an enrolled migration.

## P0 contract gaps (release blockers — explicitly still fail closed)

1. **STOCK-01 canonical opening/GRN and reservation source certification:** independently published branch `task/stock-01-canonical-g16-20261119@0526f1f1585f45ba912dd2bc8d52f3a39a00afe8` introduces witnessed opening-count certification but remains **SHADOW-only**, with real PG18 verification unproven in its handoff. Current STOCK-02 adapter checks location stock and immutable location events; that event is **not sufficient proof** of the STOCK-01 two-operator source certification. A00 must integrate an exact certified opening/GRN trust boundary (including event-to-witness linkage, ledger watermark, authority epoch and historical reservations), then re-run PG18 before ACTIVE can ever be enabled.
2. **FIN-P0 original money/cash shift:** tracked initial payment, subsequent collection and refund are deliberately blocked in G16 ACTIVE. No parallel money writer, refund record, cash event, or fabricated cash attribution was created.
3. **Customer physical returns:** original full/partial return and inspected restocking still require an original sale-movement-linked G16 return adapter, exact receiving/custody source, source-location proof, and SERIAL-P0 custody before unblocking. There are no duplicate refund_records, bank or cash-shift postings in this candidate.
4. **Owner stock adjustments/cycle count:** original branch-specific discrepancy/cycle-count evidence and owner authorization are still missing. Existing G16 guard remains active, with no silent global stock editing.
5. **Multi-location/multi-branch:** original line provenance supports more than one source shelf **within the same issuing branch** where certified. Different issue/fulfillment branches, transfer evidence and cross-branch money attribution are **not** certified; do not auto-allocate or silently split.
6. **Serial and sealed pack:** original serial custody is invoked, not replaced; persisted pack-level physical stock and serial transfer authority depend on SERIAL-P0. Do not assume serial/IMEI global physical availability proves a location.
7. **Migration/release:** migration namespace 087–103 and FIN/MUS/G16 dependency ordering require MIG-P0 review. Never number this SQL, install it on a live DB, activate G16 for a production shop, merge main or deploy based only on these test results.

## A00 handoff

- Inspect the SQL function's grants, transaction locks, source-event chain, RLS, authority epoch and original stock/finance/serial integration against exact latest STOCK-01, SERIAL-P0, FIN-P0 and MIG-P0 SHAs.
- This is a **Draft / HOLD** implementation, not a release-complete certification.
- Bring forward the uncovered returns/refunds, branch-authenticated adjustment, cross-branch fulfillment and real FIN/cash-shift tests as separate reviewed follow-ups; only A00 controls final integration/migration sequencing.
