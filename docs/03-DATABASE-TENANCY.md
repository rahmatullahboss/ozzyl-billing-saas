# 03 — Current PostgreSQL data model, tenancy and invariants

**Historical baseline:** 2026-11-07, application source `a512738`: 021 discount, **022 Customer**, **023 Order/Credit/Delivery**, **024 invoice-counter RLS** and 20 checksum-locked migration ledger entries. Actual schema: `sql/`; migrator: `src/migrate.ts`. Verified [production release evidence](52-20261106-CUSTOMER-CREDIT-DELIVERY-PRODUCTION-RELEASE-BN.md); see [engineering guardrails](50-ENGINEERING-GUARDRAILS-BN.md).

**Latest live verification (2026-11-08):** source `ddbd4e6` deployed; migration ledger **24 entries**, **24 FORCE-RLS tables** and migration `028_catalog_sku_normalized_unique.sql` protecting nonblank per-shop SKU values. See [release and independent recovery evidence](pos-quality-20261108/12-LARGE-CATALOG-SKU-PRODUCTION-20261108-BN.md). The counts below for earlier releases are explicitly historical.

## Actual tables

Tables use `public`. Original proposed `control.*`/`billing.*`, `plans`, `subscriptions`, `invoice_counter`, `payments` and `audit_log` names are not the implemented schema. Entitlement is stored on `shops` with platform settings/audit; tenant key is `shop_id`.

| Domain | Implemented tables | Forced RLS in source |
|---|---|---|
| Identity | users, sessions, identity_tokens, google_identities, google_auth_nonces | No; shared identity/auth boundary |
| Tenant/control | shops, memberships, platform_admins, platform_subscription_audit, platform_settings, platform_settings_audit, platform_policy_audit, platform_google_config_audit | No; explicit control-plane authorization |
| Billing | invoices, invoice_lines, invoice_payments, idempotency_keys, audit_events | Yes, all five |
| Customer (022 live) | customers; invoice customer_id/name/phone/address snapshots | Yes; shop-scoped forced RLS |
| Counter | invoice_sequences | Yes, FORCE RLS via migration 024; broader F8 identity/control-plane boundary remains PARTIAL |
| Catalog/stock | catalog_products, catalog_categories, stock_movements | Yes — 028 adds shop-local normalized nonblank SKU uniqueness (no new RLS table); release evidence in `docs/pos-quality-20261108/11-LARGE-CATALOG-SKU-RELEASE-BN.md` |
| Expenses | expense_categories, expenses, expense_payments | Yes |
| Media | product_media, product_media_events | Yes |
| Refund/tax | refund_records, shop_tax_policies, invoice_tax_snapshots | Yes |
| Tracked order/delivery (023 live) | invoice_handovers, invoice_handover_lines; invoice/line/payment reservation and handover fields | Yes, both new tables |

Historical pre-022 baseline: 16 distinct forced-RLS tables. Customer 022 adds one and Order 023 adds two. The current running Production database independently verifies **20 FORCE-RLS tables**. Schema history is versioned and checked, not inferred from a fixed table count.

## Relations and evidence

- `memberships` PK `(shop_id,user_id)`; OWNER/CASHIER with active/revocation evidence.
- `customers` (022): UUID id; `shop_id` tenant FK; required name and normalized Bangladesh mobile, nullable address, active status; unique `(shop_id,phone)` and `(shop_id,id)` with RLS. Only owner may edit/archive/reactivate/view cross-invoice totals; cashier may search/create to complete a bill. Sensitive records are never exposed across shops.
- `invoices.customer_id` references `(shop_id,id)` of customers, while `customer_name`, `customer_phone`, `customer_address` are immutable bill-time snapshots; historic no-customer invoices remain nullable. On first sale with a new phone, creation/reuse is inside the exact same invoice transaction and idempotency scope.
- `invoices`: UUID id, shop-unique invoice_no, cashier, total/paid poisha, POSTED/VOIDED/REFUNDED status/void metadata; discount amount/mode/rate in 021.
- `invoice_lines`: description, NUMERIC(12,3) quantity, integer unit price/line total, optional product identity. Composite invoice/product FKs include shop_id. Current catalog price never reconstructs old financial amounts.
- `invoice_payments`: invoice/method/amount and (023) later collection date/actor/reference. Legacy rows retain NULL event-date fields, with explicit report fallback. Normal fully-paid checkout enforces payment sum=total; tracked orders permit partial payment and append immutable payment events.
- `invoice_sequences`: last_number per shop updated atomically. `idempotency_keys`: unique shop/action/key, request hash and response.
- `stock_movements`: signed delta, before/after, actor and optional invoice-line; tracked handover SALE uniqueness is tied to immutable `handover_line_id` (023), while historical SALE/VOID uniqueness remains on legacy lines. Physical stock and reservations remain distinct.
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
| Tenant invoice/product relationship | Composite FK + RLS; counter FORCE RLS via 024 | F8 wider control privilege contract |
| No negative tracked stock | Product locks/checks/movement ledger | Preserve under reservations/partial delivery |
| One full refund/reversal | Invoice lock + unique constraints | F4 event-date reports |
| Internally coherent multi-query report | Sales/Expense/Retail/Customer read-only REPEATABLE READ; tracked order read RR | F3 entire HTTP report under concurrent post/void/payment/refund still needs acceptance |
| Large aggregate exactness | Sales plus Customer and tax historical money safe bound; other Number aggregates remain | F7 broader checked/string contract |
| Schema upgrade history | 20-entry SHA-256 ledger + advisory lock live | F1 ongoing operational monitoring / immutable migration history |
| Application recovery | Encrypted R2 restore + 17 financial fingerprints/20 RLS + app tenant probes | F2 nonempty real media, PITR/RTO and full API restore smoke |

Proposed multi-currency/timezone columns do not exist; receipts/reports use BDT/Asia-Dhaka. Customer 022 and tracked credit/delivery 023 are live. Customer statements join immutable invoice/customer snapshots, while payment-day collected and issued sales are distinct. Optional later collections and handover events follow the [credit/delivery contract](44-CREDIT-SALES-DELIVERY-MASTER-CONTRACT-BN.md); full refund-date cashflow reconciliation remains open.

## Required future DB validation

**A01 candidate, not applied/verified:** forward migration
`025_tracked_order_returns.sql` adds `invoice_order_returns` (one full credit
per shop/invoice, linked to that invoice's existing refund record) and
`invoice_order_return_lines` (original whole-line quantity, released reservation,
physical restock constrained to zero). Both use FORCE RLS, tenant-composite FKs
and app SELECT/INSERT grants only. It makes no historical backfill or money
mutation. The application posting boundary validates original discounted total,
payment sum, no prior refund/handover/stock-sale evidence, then writes the entire
return atomically. Direct-writer cross-row reconciliation remains part of F5.
The local retail restore manifest now includes both new tables, customers,
handovers/lines and the migration ledger; execution remains blocked in the A01
sandbox. Other production recovery tooling still needs A00 review before release.

Use disposable fresh and restored-copy databases. Check upgrade/re-run, roles/grants, two-tenant RLS/composite-FK rejection; last-unit/payment/refund/retry concurrency; financial/stock reconciliation and recovery manifest. Inspect representative query plans. Record exact SHA/commands/PASS/FAIL/SKIP; unavailable DB is not PASS.

[PostgreSQL RLS](https://www.postgresql.org/docs/18/ddl-rowsecurity.html), [constraints](https://www.postgresql.org/docs/18/ddl-constraints.html), [isolation](https://www.postgresql.org/docs/18/transaction-iso.html).
