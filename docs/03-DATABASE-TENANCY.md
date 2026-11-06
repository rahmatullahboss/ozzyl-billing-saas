# 03 — Current PostgreSQL data model, tenancy and invariants

**Updated:** 2026-11-06. Historical baseline: main `0a1361f`, through `021_invoice_discount.sql`. Customer Management adds the **additive `022_customer_management.sql` on a tested integration branch**; it is not evidence of a live production upgrade. Actual schema: `sql/`; runner: `src/migrate.ts`. Inspect live schema separately. Read [engineering guardrails](50-ENGINEERING-GUARDRAILS-BN.md) before changes.

## Actual tables

Tables use `public`. Original proposed `control.*`/`billing.*`, `plans`, `subscriptions`, `invoice_counter`, `payments` and `audit_log` names are not the implemented schema. Entitlement is stored on `shops` with platform settings/audit; tenant key is `shop_id`.

| Domain | Implemented tables | Forced RLS in source |
|---|---|---|
| Identity | users, sessions, identity_tokens, google_identities, google_auth_nonces | No; shared identity/auth boundary |
| Tenant/control | shops, memberships, platform_admins, platform_subscription_audit, platform_settings, platform_settings_audit, platform_policy_audit, platform_google_config_audit | No; explicit control-plane authorization |
| Billing | invoices, invoice_lines, invoice_payments, idempotency_keys, audit_events | Yes, all five |
| Customer (022 integration branch) | customers; invoice customer_id/name/phone/address snapshots | Yes; shop-scoped forced RLS |
| Counter | invoice_sequences | No; OPEN F8 |
| Catalog/stock | catalog_products, catalog_categories, stock_movements | Yes |
| Expenses | expense_categories, expenses, expense_payments | Yes |
| Media | product_media, product_media_events | Yes |
| Refund/tax | refund_records, shop_tax_policies, invoice_tax_snapshots | Yes |

Historical pre-022 baseline: 30 table definitions and 16 distinct forced-RLS tables. Customer migration adds one new forced-RLS table, so expected new-schema total is 31 tables and 17 protected relations (verify independently). These are not permanent acceptance constants; recovery QA now checks customer count, identity hash and linked invoice count.

## Relations and evidence

- `memberships` PK `(shop_id,user_id)`; OWNER/CASHIER with active/revocation evidence.
- `customers` (022): UUID id; `shop_id` tenant FK; required name and normalized Bangladesh mobile, nullable address, active status; unique `(shop_id,phone)` and `(shop_id,id)` with RLS. Only owner may edit/archive/reactivate/view cross-invoice totals; cashier may search/create to complete a bill. Sensitive records are never exposed across shops.
- `invoices.customer_id` references `(shop_id,id)` of customers, while `customer_name`, `customer_phone`, `customer_address` are immutable bill-time snapshots; historic no-customer invoices remain nullable. On first sale with a new phone, creation/reuse is inside the exact same invoice transaction and idempotency scope.
- `invoices`: UUID id, shop-unique invoice_no, cashier, total/paid poisha, POSTED/VOIDED/REFUNDED status/void metadata; discount amount/mode/rate in 021.
- `invoice_lines`: description, NUMERIC(12,3) quantity, integer unit price/line total, optional product identity. Composite invoice/product FKs include shop_id. Current catalog price never reconstructs old financial amounts.
- `invoice_payments`: invoice/method/amount. Legacy rows have no later-collection date/actor/reference fields. Full-paid checkout enforces payment sum=total in server transaction.
- `invoice_sequences`: last_number per shop updated atomically. `idempotency_keys`: unique shop/action/key, request hash and response.
- `stock_movements`: signed delta, before/after, actor, optional invoice-line and unique reversal link; DB arithmetic checks. One-SALE-per-line uniqueness must evolve explicitly for partial handovers.
- `expenses`: amount/paid cache/status/category/spent_on. Immutable expense_payments has payment date/method/actor. Payment recording locks expense; current API denies void after any payment.
- `refund_records`: one full recorded refund per shop/invoice with recorded_at/method. Original payments remain intact; no external reversal.
- `invoice_tax_snapshots`: subtotal/tax/total/rate/version evidence when authorized QA tax applies; production activation OFF.
- Product-media metadata stores private object key/hash; bytes live separately. Retained immutable objects protect recovery snapshots.

## Tenant/access rules

Authenticate actor/membership before scoped SQL. Financial mutations must revalidate mutable authorization evidence with appropriate consistent locks. `src/db.ts` uses transaction-local app.shop_id; never session-level tenant context on pooled connections.

Use explicit filters + RLS + composite tenant FKs. Cashier ownership/day policy is API-enforced; RLS is not a replacement. Global users/control tables cannot receive generic shop policy blindly. Runtime ozzyl_app must remain non-owner/NOSUPERUSER/NOBYPASSRLS; bootstrap/migrations use separate owner credentials.

Financial column grants restrict historical mutations/deletion. Some relations, such as invoice cashier to global users and stock reversal linkage, are not tenant-composite constraints; preserve service contracts and evaluate F5/F8.

## Atomic posting/reversal

1. Validate exact quantity/price; half-up round once per line, then bill discount and applicable tax.
2. Begin tenant transaction; verify membership/subscription; claim actor-scoped idempotency/hash.
3. Allocate invoice number; insert snapshots; lock sorted product IDs and apply valid stock effects.
4. Insert payments, audit and completed idempotency response; commit before success. Print separately.
5. Owner void/full refund lock invoice, validate state, reverse original SALE once and append audit/refund evidence. Never rewrite original money/payment history.

## Implemented protection versus open requirements

| Invariant | Baseline | Remaining work |
|---|---|---|
| Exact lines/payment matches checkout | Server computation + transaction | F5 alternate-writer/cross-row protections |
| Tenant invoice/product relationship | Composite FK + RLS | F8 counter RLS/control privilege contract |
| No negative tracked stock | Product locks/checks/movement ledger | Preserve under reservations/partial delivery |
| One full refund/reversal | Invoice lock + unique constraints | F4 event-date reports |
| Internally coherent multi-query report | Plain BEGIN | F3 coherent read snapshot |
| Large aggregate exactness | Invoice safe bound; some Number aggregates | F7 checked/string contract |
| Schema upgrade history | Replayed SQL list + replay guards | F1 ledger/checksum/migrator lock |
| Application recovery | Logical restore + partial integrity/RLS checks | F2 complete manifest/role/grants/business/API probes |

Proposed currency/timezone columns do not exist in baseline invoices/shops. Baseline receipt/report is BDT/Asia-Dhaka; multi-currency/timezone needs a migration/API contract. Customer directory/identity is now available in the integration branch via 022; **credit collection and delivery tables are still not part of the main-compatible Customer scope**. The Customer statement only sums linked, posted invoices; current full-paid checkout normally shows zero due. Follow the separate [credit/delivery contract](44-CREDIT-SALES-DELIVERY-MASTER-CONTRACT-BN.md), not UI-only relaxation.

## Required future DB validation

Use disposable fresh and restored-copy databases. Check upgrade/re-run, roles/grants, two-tenant RLS/composite-FK rejection; last-unit/payment/refund/retry concurrency; financial/stock reconciliation and recovery manifest. Inspect representative query plans. Record exact SHA/commands/PASS/FAIL/SKIP; unavailable DB is not PASS.

[PostgreSQL RLS](https://www.postgresql.org/docs/18/ddl-rowsecurity.html), [constraints](https://www.postgresql.org/docs/18/ddl-constraints.html), [isolation](https://www.postgresql.org/docs/18/transaction-iso.html).
