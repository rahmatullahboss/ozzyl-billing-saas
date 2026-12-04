# POS V11-05 — Connected Public Order → Delivery → Return PG18 Acceptance
Date: 2026-12-04

## Scope and authority
**VERIFIED_LOCAL** on canonical Fastify + PostgreSQL 18 with synthetic merchants only. This is NOT a full merchant checkout/cash-close/expense/GRN/supplier/serial/payroll/hardware production acceptance. The test is an extension to existing `tests/storefront-publication-controls.integration.test.ts`; no separate billing engine, financial writer, schema migration, service, customer data or production role changed.

## Reused software
- Public shop catalog + publication policy: `src/storefront-routes.ts`, canonical catalog/products and `shared/storefront-policy.ts`.
- Buyer request/Owner acceptance: existing `POST /api/storefront/:slug/orders` and `POST /api/shops/:shopId/storefront/requests/:requestId/accept`.
- Invoice, money, reservation, handover and return: existing `src/order-delivery-routes.ts`, canonical `createOrder`, returned-credit preview, transaction-scoped stock and idempotency and PostgreSQL FORCE RLS.
- Disposable QA: `scripts/verify-storefront-fresh-cluster.mjs` → `verify-storefront-disposable-qa.ts`, port **127.0.0.1:55998**, fresh PostgreSQL 18 with random credentials, synthetic users, cleanup. Existing 55492/55493 ports were occupied and left untouched; protected legacy fixture was not edited.
- Legacy `tests/pos-elec05-canonical-pg.test.ts` serial/GRN/Handover acceptance exists but was **NOT rerun**: its disposable QA wrapper requires unoccupied 55492/55493. Earlier historical passing claims were not used as fresh evidence.

## Connected acceptance assertions
- Seller opt-in controls; customer public listing excludes private, disabled, inactive and incompatible unit, cross-tenant Owner/Cashier cannot publish.
- Buyer request: first submit **202 REQUESTED**, identical idempotency replay **200** same reference, changed payload same key **409**. No invoice or stock reservation before the Owner accepts.
- Cross-shop Owner acceptance returns **403**.
- Same-shop Owner acceptance produces one immutable canonical tracked invoice: exact **2000 poisha** with `paid_minor=0`, physical stock 3 and reserved quantity 2; replay returns same invoice, no duplicate booking.
- Out-of-stock public order cannot be placed using already reserved inventory: **409**.
- Owner partial physical handover of quantity 1 correctly changes physical stock 3→2 and reserved 2→1; identical idempotency key creates **one** handover event.
- Original invoice partial return preview + explicit Owner confirmed 2-piece return (physically received 1, previously reserved 1): canonical credit **2000 poisha**, physical restock 2→3, reservation 1→0, replay no duplicate; because no customer payment ever occurred, no fake `refund_records` cash event.
- Two concurrent buyer requests for the last available unit both get REQUESTED; two concurrent Owner accept attempts produce exactly **one 200 / one 409**, one invoice line and one reserved unit (cannot oversell).
- Pending request after the Owner edits the catalog price is rejected **409**, leaving **zero** reserved stock and **zero** invoice lines for that product.
- Synthetic second merchant never gains the first merchant's accepted invoice or published product.

## Test evidence
`node scripts/verify-storefront-fresh-cluster.mjs`: initial migration **237 applied**, independent strict no-op **237 skipped**, test runner **6 PASS / 0 FAIL / 0 SKIP**, `STOREFRONT_DISPOSABLE_PG_QA_PASS`. Includes this connected end-to-end test with actual network-free Fastify `inject` and PostgreSQL 18, not mock records. No external courier, provider payment or web production writes were attempted.

## Remaining verification
V11-05 broad suite still needs a fully connected Owner+Cashier shift/open/close, cash/bank collection, expense, purchase/GRN, branch/serial/batch return, reporting/export, net margin and cash reconciliation on current migrations. USB/BLE/Android physical evidence and provider-backed payments require actual devices/providers. Offline client is currently **draft/Hold only**; never claim posted offline cash.
