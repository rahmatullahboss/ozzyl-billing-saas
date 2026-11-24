# 02 — Current architecture and decisions

## 2026-11-24 — commercial architecture decision

Keep Fastify/PostgreSQL modular monolith, React/Vite and Capacitor; no Rust rewrite, second backend/database or competing ledger. Separate ordinary POS and Trading ERP via server-authoritative capabilities on shared transaction authority. Forward-compatible changes and POS regression mandatory. [Current roadmap](coordination/tasks/OZZYL-POS-ERP-RELEASE-ROADMAP-20261124-BN.md). Historical ADR below is a dated source snapshot, not current release scope.


**Updated:** 2026-11-07. Verified running application release and GitHub main: **`a512738`**; live migration ledger **20 entries**. Read [latest release evidence](65-20261107-FINANCE-CUSTOMER-REPORT-PRODUCTION-RELEASE-BN.md), [mandatory engineering guardrails](50-ENGINEERING-GUARDRAILS-BN.md) and [historical review](49-ARCHITECTURE-DATABASE-REVIEW-BN.md).

## Runtime and deployment boundary

React/Vite SPA and strict TypeScript → same-origin Fastify Node.js API → PostgreSQL. Canonical Docker Compose runs app, dedicated PostgreSQL and Cloudflare Tunnel. Email uses Resend/SMTP. Private product images use separately configured durable local storage; encrypted DB/media backup goes to private R2. R2 backup is not the application image CDN.

Keep the modular monolith. The Dockerfile currently uses Node 22; PostgreSQL image is 18. Use versions verified against lockfile/build/runtime; an old planning recommendation to move Node or Hono is not authorization to migrate. Hono/Workers experiments remain archived.

## Actual source layout

- `web/`: React billing, reports, staff/settings, expense/retail UI and printing.
- `src/app.ts`: shared hooks and existing identity/platform/catalog/billing/report routes, plus module registration.
- `src/auth.ts`, `identity.ts`, `google-routes.ts`, `mail.ts`: identity/session/email.
- `src/db.ts`: pool/tenant transaction helper; `src/migrate.ts` and `sql/`: schema bootstrap/upgrade. `src/http-error.ts` is the shared framework-independent API/domain error identity.
- `src/money.ts`, `bill-discount.ts`, `stock.ts`, `stock-repository.ts`: financial/stock logic.
- `src/expense-*`, `src/retail/`: expense, catalog/media, audit, staff lifecycle, stock alerts, refund/tax and analytics modules.
- `src/customer-schema.ts`, `customer-repository.ts`, `customer-routes.ts` and `web/CustomerManagement.tsx`, `CustomerPicker.tsx`: tenant-scoped customer directory and checkout identity (Customer migration 022 verified live).
- `shared/`: cross-layer contracts. Live tracked-order module includes `src/order-delivery-*`, `src/order-stock-engine.ts`, `web/TrackedCheckout.tsx`, `web/TrackedOrders.tsx` and migration 023.
- `tests/`, `browser-tests/`, `scripts/`, `ops/`: local checks, recovery/deployment tooling.

The original `apps/*` / `packages/*` layout plan was not implemented. Do not generate it merely to match old documentation. Improve framework-independent boundaries within the current repository.

## Business flow

Browser → identity/session → shop membership/role → write subscription entitlement → validated service → tenant-scoped transaction → committed invoice/receipt. Printer failure never rolls back a committed invoice. External email/image processing is outside financial posting transactions.

Legacy checkout is fully paid and applies tracked stock SALE movements. New checkout requests require a valid customer name and mobile number; optionally an address. Customer create/reuse and linked invoice snapshots commit atomically with the original invoice/stock/payment/audit/idempotency transaction. Old invoices without customer metadata remain readable and unlinked. Catalog is optional input; description/quantity/price/discount are historical evidence. Void/full recorded refund preserve invoice/payment history and reverse original tracked stock effects once. Tax snapshots exist, but production tax activation is OFF. Expense is owner-only and does not imply full accounting/profit.

Optional credit, later collections and partial/later handovers are now implemented and live under [the frozen contract](44-CREDIT-SALES-DELIVERY-MASTER-CONTRACT-BN.md). Normal full-paid checkout remains primary. Incomplete/refunded orders require explicit financial procedures; automatic refund-date cashflow is not certified.

## Architecture decisions

| ADR | Decision |
|---|---|
| 01 | Server-authoritative exact money/quantity/rounding; checked aggregates |
| 02 | Immutable historical financial snapshots and explicit correction/refund/audit events |
| 03 | Shared PostgreSQL tenant schema, composite tenant FKs, forced RLS and least-privileged app role |
| 04 | Secure server sessions, CSRF prevention and per-API authorization |
| 05 | Atomic invoice number, invoice/lines, payment, stock, audit and idempotency response |
| 06 | Cashier own-today and owner-only financial report boundary on server |
| 07 | Versioned migration ledger with SHA-256 checksums and transactional advisory lock deployed (F1 verified 2026-11-06) |
| 08 | Reprint reads existing invoice; branding currently comes from live shop settings |
| 09 | Merchant sales and platform subscriptions are distinct; renewal is manual without verified PSP charging |
| 10 | Local QA/Git workflow; GitHub private source backup, no Actions/CI |
| 11 | Read-only REPEATABLE READ report snapshots deployed; event-date cash-flow partly deployed; F3/F4 concurrent provider/merchant acceptance remains partial |
| 12 | Whole-application recovery, explicit RPO/RTO and bounded DB waits; OPEN F2/F6 |

## Reliability limits and next work

**A01 candidate, unverified/unreleased (2026-11-07):** owner-only
`POST /api/shops/:shopId/orders/:invoiceId/returns` supports only a complete,
fully paid, wholly unhanded tangible order return. The same transaction releases
reservations without adding physical stock, appends full credit/line evidence
and an existing manual `refund_records` event, and closes status as `REFUNDED`.
Partial payment/delivery/return and service credits fail closed. Original money,
payment and handover history remain intact. Migration 025 and A00 acceptance
are required; see [A01 Stage 3 verification](production-readiness-20261107/qa/A01-STAGE3-RESULT-BN.md).

Shared transaction helper keeps plain BEGIN for normal writes and uses explicit read-only REPEATABLE READ snapshots in Sales, Expense, Retail Analytics and Customer report paths. Existing tracked-order report also uses REPEATABLE READ but retains its membership row locking. Migrator uses a checksum-locked, ordered version ledger and advisory lock. Bounded waits/retries, full refund-date reporting, nonempty real media recovery and remaining safeguards still need separate acceptance. See [F1–F9 register](50-ENGINEERING-GUARDRAILS-BN.md).

Single-host Compose is not HA. Daily logical backup is not PITR; validate acceptable downtime/data loss and restore. Indexes alone do not establish supported shop count—measure representative query plans, concurrent checkout and report latency.

## Primary sources

[PostgreSQL RLS](https://www.postgresql.org/docs/18/ddl-rowsecurity.html), [isolation](https://www.postgresql.org/docs/18/transaction-iso.html), [PITR](https://www.postgresql.org/docs/18/continuous-archiving.html), [Fastify TypeScript](https://fastify.dev/docs/latest/Reference/TypeScript/).
