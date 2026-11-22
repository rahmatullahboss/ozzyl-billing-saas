# Agent E — Pharmacy batch safety continuation (2026-11-22)

Status: PARTIAL / A00 HOLD. Base 4bb0c49ccb07d9a1bf2bcb90937f04f18dd6c5e6; observed main bf792fff7ca4bcc079bc652b1770ef7f2d347340. Task branch task/final-agent-e-pharmacy-batch-20261122. Existing pharmacy candidate, 092–094 migrations, original stock_movements and pharmacy_batch_events retained. No independent stock or COGS ledger.

## Delivered
- Pure location FEFO planner (src/pharmacy/location-fefo.ts): scoped tenant/location/product, original GRN and manufacturer IDs, balance/reservation reconciliation, expiry/recall/quarantine exclusion. This is a planning primitive, NOT a production location posting writer.
- Exact original batch event on partial return, in original order transaction. Unnumbered forward-only SQL after 094 and post094 custody safety; validates original sale/lot, remaining capacity, quarantines returned quantities, rejects ambiguous partial allocation. Shared request schema, repository, stock engine, return-source API, and UI selection. One selected original sale event per line per partial return; multiple events require separate returns. Legacy unambiguous returns retain compatibility; exact target requires admitted migration. G16 blocked until its specialized custody writer is admitted.
- Authenticated shop-scoped lot trace (paginated): original sale/return/receipt movements, affected invoice identities, historical movement location if recorded (not current location). Expiry days, fixed 30-day near-expiry indicator, existing configured low-stock threshold, explicit report truncation. Shared Web/Capacitor source displays batch status and trace. No push notification delivery added.
- Prior supplier return/AP credit, quarantine/recall/disposal and independently authorized operator/medicine policy are preserved.

## Verification on this isolated worktree
- Fresh real PostgreSQL 18 server in Docker, dedicated localhost 55559 / pharmacy_post094_qa. 87/87 numbered migrations applied, then post094 and exact-return SQL candidates applied separately in transactions. No migration numbering or production application.
- `scripts/pharmacy-post094-pg18-qa.mjs`: 23/23 groups PASS, authenticated Fastify injection and real PG18, including original GRNs, FEFO across two lots, recalled quarantine, controlled disposal/rollback, supplier/AP credit and refund reconciliation, newest-lot-first exact returns, ambiguous and overreturn rejection, trace/foreign-tenant denial, concurrent idempotent operator requests. Concurrent stock allocation/transfer is NOT proven; no native host PG18 test (container PostgreSQL 18 used).
- `npm run test:pharmacy:source`: 49/49 PASS.
- `node --import tsx --test tests/a00-partial-return-preview.test.ts tests/pharmacy-location-fefo.test.ts tests/pharmacy-post094-safety-contract.test.mjs`: 11 PASS, 1 SKIP (preview DB test). Includes 4 pure location allocation tests and 7 existing custody source assertions.
- `npm run typecheck`: PASS after edits. No native Android scanner/hardware/browser acceptance.
- Test commands use shell timeout 600 when supported; server connector caps each execution at 120000 ms. No external regulatory approvals inferred from synthetic fixtures.

## Remaining owner integration gates (not implemented or certified)
- Agent D: G16 per-location lot conservation and legitimate historical location opening; GRN, reserve/hand-over, transfers/partial receipt, loss, quarantine, supplier/customer returns, disposal and adjustments must update original canonical location stock and batch evidence together. Existing G16 pharmacy safety fences remain; do not merely remove them. No inference of location from receipt, or new stock ledger.
- Agent A: pack identity and original lot membership across sealed/opened Tablet/Strip/Box/Carton. Existing pure conversion primitives are not cross-location pack certification.
- Agent C: original GRN cost/COGS and financial provenance, including location transfer, disposal and refunds. Do not derive historical cost from current product price.
- Manufacturer identity provenance still requires original receipt snapshot migration/verified historical backfill; never fill missing identities by guessing.
- A00: forward-only admission and owner review of both candidates; full integrated source and DB acceptance, authenticated exact return POST/preview and browser/device QA, RLS and concurrency stock-allocation/transfer/rollback. Shared files edited: order-delivery-schema, order-partial-return-repository, order-stock-engine, order-delivery-api, PartialReturnDialog. Reconcile targeted changes with agents before merging. No direct coordination/approval claim.
- Historical invoice batch display, production scanner/Android parity, exhaustive report pagination and operational alert delivery remain unfinished. Production and main untouched, commerce/pharmacy activation remains HOLD.
