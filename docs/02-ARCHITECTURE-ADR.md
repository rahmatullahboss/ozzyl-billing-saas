# 02 — Architecture and reasons
## Optimize for speed + durability
React 19 compatible stable release + Vite SPA, strict TypeScript, Fastify API using validation schemas, PostgreSQL 18 and plain Docker Compose. Prefer a modular-monolith repository, not microservices, Kafka, k8s, Redis or complex monorepo generators. Version-pin at kickoff; Node 26 LTS if server works; no magic 'latest'.

## Architecture
Browser (Cashier POS / Owner Dashboard / Platform Admin)
  -> HTTPS / session cookie
  -> API middleware (identity, tenant membership, role, plan)
  -> Billing service / Reports queries / Tenant & plan services
  -> PostgreSQL: users, shops, memberships, invoice, invoice_line,
     payment, idempotency, audit, subscriptions
  -> Browser print committed snapshot

No inventory service, stock movement, purchase ledger or barcode dependency. This is deliberate.

## Architecture decisions (ADR)
ADR-01: Server-calculated invoice and payment, never frontend-trusted totals.
ADR-02: Store invoice lines as immutable snapshots (description, quantity, unit_price, tax/discount fields) even after a future catalog is introduced.
ADR-03: Tenant-scoped composite constraints & RLS defense-in-depth; application non-owner DB role and transaction-local context.
ADR-04: Simple sessions with HttpOnly/Secure/SameSite cookies + CSRF prevention; enforce role on backend on EVERY call.
ADR-05: Single PostgreSQL transaction for invoice number + invoice + items + money + audit + dedupe key; no third-party calls before commit.
ADR-06: Separate cashier APIs from owner reports to reduce accidental information leakage. Do not return owner fields then merely hide them in UI.
ADR-07: One schema with additive migrations; later product_id nullable FK on invoice lines. Old records remain readable without inventory.
ADR-08: Receipt printing reads posted snapshot; printer failure does not cancel committed invoice.
ADR-09: Initially manually verified SaaS subscription; backend denies suspended write operations. Subscription invoice is not merchant sale.
ADR-10: Development and testing ONLY local; GitHub is private offsite source backup, never CI.

## Repository layout
apps/web (React POS/owner/admin routes)
apps/api (Fastify routes, command handlers)
packages/contracts (typed schemas, error codes)
packages/db (migrations, scoped SQL, transaction helpers)
tests/unit, tests/integration, tests/e2e, docs/
Future optional worker lives in apps/worker ONLY when async work is actually needed.

## Why not database-per-tenant now?
One database reduces provisioning and upgrade steps for initial low volume. Use composite keys and RLS plus adversarial tests. Enterprise tenant-per-database is future migration work, not promised.

## Why not offline now?
Offline final billing risks conflicting invoice sequences and duplicates on sync; network-required V1 can be shipped sooner and audited more easily. Never pretend service worker cache means safe offline checkout.

## Official sources
https://fastify.dev/docs/latest/Reference/TypeScript/
https://www.postgresql.org/docs/current/ddl-rowsecurity.html
https://www.postgresql.org/docs/current/transaction-iso.html
https://nodejs.org/en/about/previous-releases
