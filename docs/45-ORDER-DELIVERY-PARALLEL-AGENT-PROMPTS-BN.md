# Multi-Agent execution prompts — Ozzyl Credit Sales, Due & Delivery (2026-11-06)

**Agent 00 controls Git integration, contract, existing Fastify/app/stock/billing shared files and release.** Work only in isolated Git worktrees, based on the exact baseline SHA specified below. Never access production data or modify other concurrent Retail/Expense/Invoice/Super Admin worktrees. Do not use Hono/D1, split into microservices, add a queue/Durable Worker or create PRs. DO NOT PUSH / MERGE / DEPLOY independently. Final status: বাংলা.

## Wave 1 — Agent 01, Backend/API (start in parallel with Agent 02)

```text
AGENT 01 — CREDIT SALES + ORDER DELIVERY BACKEND
PROJECT: rahmatullahboss/ozzyl-billing-saas
ROLE: PostgreSQL + Fastify Domain Engineer
BRANCH: feat/order-credit-backend-20261106
WORKTREE: /data/pos/ozzyl-billing-order-backend
BASE: Agent 00's frozen main SHA (read from docs/44 and verify with git)
REPORT: বাংলা

FIRST READ: AGENTS.md, README.md, docs/44-CREDIT-SALES-DELIVERY-MASTER-CONTRACT-BN.md,
shared/order-delivery-contract.ts, sql/001_init.sql, sql/006_stock_barcodes.sql,
src/app.ts, src/db.ts, src/auth.ts, src/stock.ts, tests/api.test.ts.

EXCLUSIVE FILES:
 sql/021_order_delivery_credit.sql
 src/order-delivery-schema.ts
 src/order-delivery-repository.ts
 src/order-delivery-routes.ts
 tests/order-delivery-api.test.ts
 tests/order-delivery-security.test.ts

DO NOT EDIT shared source: src/app.ts, src/migrate.ts, src/stock.ts,
src/stock-repository.ts, web/main.tsx, web/BillingWorkspace.tsx,
web/MobileAppNavigation.tsx, AGENTS.md, or shared/order-delivery-contract.ts.
Do not modify existing/reserved migrations 001–020 (011–016 Retail; 020 Print). Do not create generic financial tables
that conflict with Expense, Subscription or existing invoice tables.

GOAL:
1. Implement additive schema 021 for tracked invoices, customer snapshots,
   dated append-only payment history, partial handover events/lines,
   reserved physical inventory and minimal tenant-safe grants.
2. Retain existing invoices untouched and interpreted as fully paid/delivered.
   No invented historical payment timestamps or silent backfill.
3. POST tracked order using existing invoice sequence and calculated poisha;
   initially pay 0..total, due=total-paid. Authenticate and revalidate
   membership/subscription inside scopedTx.
4. GET filtered/paginated orders/detail, POST installment collection,
   POST partial/full handover, POST ready, limited cancel and owner-only
   summary/report/export endpoints matching the frozen contract.
5. Strict RLS FORCE, composite (shop_id,...) FKs; use shared
   idempotency_keys and audit_events, fixed-order row locks,
   overpayment/overdelivery rejection, immutable financial events.
6. Coordinate explicit stock interface with Agent 02 but do not edit its
   reserved engine files. If tests cannot run without integration,
   test module in a fake dependency-injected isolated harness and declare
   this limitation; do not fabricate PASS.
7. Migration handles stock_movements multi-handover limitations carefully.
   Do not remove uniqueness/constraints unless a safer replacement index
   and dedicated immutable handover identity are included. Preserve
   legacy SALE/VOID invariants. Zero physical stock cannot be reserved.
8. Payment and delivery are entirely independent. Cancel only unpaid
   zero-delivered tracked orders; never auto-refund or reverse a delivered sale.
9. Prove safe money, duplicate/concurrent payment, 5-piece reservation,
   2+3 handovers of same invoice line, tenant cross-access denial,
   old invoice backward compatibility, date-correct collection reports.

TEST on isolated PostgreSQL only, no production: migrations twice, local
PostgreSQL API/security, typecheck and build where possible. If the
existing shared app integration is needed, send a minimal patch proposal
to Agent 00. Commit your branch, report exact SHA, tests and blockers.
```

## Wave 1 — Agent 02, Stock reservation / handover engine (run alongside Agent 01)

```text
AGENT 02 — STOCK RESERVATION & PARTIAL DELIVERY ENGINE
PROJECT: rahmatullahboss/ozzyl-billing-saas
ROLE: PostgreSQL transactional stock engineer
BRANCH: feat/order-stock-reservation-20261106
WORKTREE: /data/pos/ozzyl-billing-order-stock
BASE: exact frozen main SHA assigned by Agent 00
REPORT: বাংলা

READ: AGENTS.md, docs/44-CREDIT-SALES-DELIVERY-MASTER-CONTRACT-BN.md,
shared/order-delivery-contract.ts, src/stock.ts, src/stock-repository.ts,
sql/006_stock_barcodes.sql, current invoice posting and void routes,
stock regression tests.

EXCLUSIVE FILES:
 src/order-stock-engine.ts
 src/order-stock-types.ts
 tests/order-stock-engine.test.ts
 tests/order-stock-concurrency.test.ts
 (new scoped documentation only)

DO NOT EDIT: sql/021, src/stock.ts, src/stock-repository.ts,
src/app.ts, src/migrate.ts, src/db.ts, any web/* or other agent files.
Agent 00 will integrate your reusable functions into stock and old
checkout paths. If changes to existing constraints are needed, specify
them clearly to Agent 01, who owns migration 021.

MANDATORY invariants:
 physical stock_on_hand >= reserved_pieces >= 0;
 available = physical - reserved;
 never reduce available below 0 in legacy checkout / stock adjustment;
 reserve once on tracked invoice post;
 delivery transfers reserved units to actual physical sale;
 each partial handover uses a unique immutable event and stock movement;
 no movement on marking READY or merely collecting payment;
 release reservation exactly once only when no delivery and no payment;
 canonical product row lock order for concurrent stock operations.
 Services and untracked free-text goods have no physical reserve, but
 delivery status can still be tracked.

Use strict per-piece quantities for stock-tracked products, exact
tenant-scoped transactions, idempotency and append-only audit. Test
last-unit concurrency across 2 simultaneous invoices; 5 units reserved,
deliver 2 then 3; two installments do not affect stock; cancellation
before handover releases 5; legacy STOCK OUT/SALE respects reservations;
attempted overdelivery and replay do not change stock. If schema
dependency prevents full test, provide mock-injected tests and declare
what awaits Agent 01.

Deliver source + isolated tests, commit SHA, required Agent 00 integration
patch instructions. Do not merge/push/deploy.
```

## Wave 2 — Agents 03 and 04 (DO NOT START before Wave 1 integration contract validated)

- **Agent 03 UI:** owns `web/TrackedOrders.tsx`, `web/TrackedCheckout.tsx`, `web/tracked-orders.css`, `web/order-delivery-api.ts`, `web/TrackedOrderPrint.tsx`, `web/tracked-order-print.css`, focused browser tests. Existing `web/main.tsx`, `web/BillingWorkspace.tsx`, receipt components and mobile nav remain Agent 00-owned. Mobile 320/390, customer name + phone, pay-full/advance/none, pickup date, partial delivery, due collection and separate payment receipt/handover challan.
- **Agent 04 Reports:** owns `src/order-tracking-reports.ts`, `web/OrderTrackingInsights.tsx` and report tests. Must distinguish invoice/collection/due/stock. Integrate with Agent 01 routes via Agent 00; no duplicated routes or shared file edits.
- **Agent 05 independent QA** after merged local QA: untouched implementation; create new `tests/order-adversarial*.test.ts` and `browser-tests/order-*.spec.ts`; real isolated PostgreSQL, replay, permission, 2+3 handover, reports cross-date, 320/390 mobile, print and old Billing/Stock/Expense regressions. Do not deploy.

**Agent 00 final release:** all tests + frozen Contract, legacy parity, clean Docker build, fresh encrypted R2 backup/download/checksum/isolated restore, additive migration and production smoke. Owner standing approval applies only after these gates PASS.
