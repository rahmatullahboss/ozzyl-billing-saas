# Agent E — Original pharmacy batch recall contact trace (2026-11-23)

## Source and ownership

Repository `rahmatullahboss/ozzyl-billing-saas`, branch `task/final-agent-e-pharmacy-batch-20261122`, canonical fetched A00 `622999a23d943885172bff1ccf36d17c2ffe4fce`, main `bf792fff7ca4bcc079bc652b1770ef7f2d347340`. A00 retains the sole migration/release integration authority. Preserve its exact 87 registered migration receipts and its 105 ordered `QA_ONLY_NOT_ADMITTED` candidates; nothing is enabled by this change.

## What was added

The existing owner-only `GET /api/shops/:shopId/pharmacy/lots/:batchId/trace` now returns a separately paginated `affectedInvoices` collection, with `customerOffset` and `customerNextOffset`. No second route, receipt, notification, stock writer, finance writer or independent ledger. Joins immutable `pharmacy_batch_events(kind=SALE)` to its original movement/line/invoice in the current tenant. Quantities are integer base pieces, with `originalReturnedBase` separately from exact original `QUARANTINE_RETURN` event references; `unreturnedBase=sold-returned` is a **record-keeping difference**, not proof that anyone still physically possesses the item. Inconsistent returns fail closed. Bounded `limit` (1–200), existing owner membership and subscription, authenticated shop transaction and no public invoice/token exposure remain.

Shared React/Capacitor WebView `PharmacyCustodyPanel` now shows original affected invoice number/status, customer name/phone when actually recorded, original sale time and sale/return counts, explicit no-notification caveat and independently paginated current-page browsing. No customer messages are sent and no contact-success status is fabricated. Sensitive names/phones appear only on the owner-authorized route; staff/cashier/another tenant cannot access the response. Original receipt and customer-public invoice are unchanged.

New optional candidate `sql/candidates/agent_e_pharmacy_recall_trace_index_UNNUMBERED.sql` SHA256 `39161968a56b1a897970ecff50d82d66951ea1684ca4eb18638580aaa7998300`: a single btree index on immutable original lot event identity and original chronology (INCLUDE sale source/quantity). Proposed #106 in A00 chain, **NOT_ADMITTED**: do not assign a numbered migration or run on production without A00 review. No new permissions, RLS policy, money or physical movement.

## Actual targeted evidence

Fresh disposable PostgreSQL 18.6 `ozzyl-agent-e-recall-qa-20261123`, loopback port 55562, `g16qa`: exact A00 **105/105** ordered candidates installed, original **87** registered unchanged, no admission. New optional #106 `CREATE INDEX` installed transactionally with exact index-name verification, no source table mutation. Real original GRN, two-batch FEFO sale and authorized private digital invoice/revocation from `scripts/pharmacy-digital-invoice-pg18-qa.ts`: PASS. Added two distinct original customer invoices against the same immutable lot, validated contact/phone canonical normalization, 1-item pagination, stable first/next/empty pages, separate foreign batch isolation, anon and foreign-tenant denial, invalid bounds, no customer notification: **PASS**. Existing owner-safety stock and financial source unchanged; no spoofed historical sale event.

Local real Chrome headless 390px Web/Android-shared React UI with mocked **read-only** API, 51 synthetic affected invoices: 50+1 paging, previous navigation, immutable return caveat and no mutation request: **PASS**. TypeScript `npm run typecheck`: PASS. Earlier A00 105 whole-lot relocation/supplier return, pack and finance tests reused because source and SQL bodies unchanged; no unrelated full suites, restore or hardware claim. The browser mock does not independently verify physical Android hardware or real customer calls.

## Limits and handoff

Owner-only manual outreach tool; no mass SMS, no email, contact attempt history, delivery claim or proof of current possession. Existing individual batch trace remains bounded at 100000 offset/200 limit. Positive genuine expired-lot hold not rerun: fresh GRN disallows expiry on/before today, original expiry identity is immutable, and creating a fake expiration mutation would bypass safety proof; needs naturally aged historical evidence in a subsequent controlled environment. Canonical pharmacy RESERVE/HANDOVER/RELEASE, immediate customer refund and pharmacy regulatory inspected release still blocked pending A00 original writer reconciliation. No main merge, numbered migration activation, production change, external customer contact or physical device testing.
