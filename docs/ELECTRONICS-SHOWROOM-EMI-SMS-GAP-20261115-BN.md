# Ozzyl Billing — Electronics Showroom EMI + SMS + Digital Invoice
Date: 2026-11-15. Branch: task/electronics-showroom-emi-foundation-20261115. Status: SOURCE ONLY; NOT LIVE.

## Verified reuse
Sales, customers, SKU/barcodes, optional inventory, credit/partial payment, handovers: current invoice/tracked-order system (migration 023).
Purchase, supplier, GRN and AP: src/retail/purchase-routes.ts and migrations 030–035.
Warranty policy/claims: migration 067 and src/warranty-routes.ts.
G11 marketing SMS webhook expressly does not activate outbound SMS. No EMI due-schedule table or secure customer public invoice link was identified in inspected current code. Existing due date is not an EMI schedule.

## Implemented in task branch
shared/showroom-emi-schedule.ts: read-only, zero-interest, exact-poisha schedule calculator, with WEEKLY/MONTHLY dates and chronological collection projection. No new payment writer.
tests/showroom-emi-schedule.test.ts: local targeted 6/6 PASS and strict TypeScript PASS.
src/customer-invoice-token.ts and tests/customer-invoice-token.test.ts: random 256-bit URL-safe token, SHA-256 storage hash and constant-time token comparison; isolated local runtime 2/2 PASS. Database expiry, revocation, route and PDF viewer remain NOT implemented.
Not persisted, connected to checkout, sent by SMS or deployed.

## P0-A: EMI persistence and payment integration (A00 owns contested writes)
- Reserve new forward-only migration numbers; append tables showroom_emi_plans and showroom_emi_installments. FORCE RLS, least-privilege, shop-composite foreign keys, unique active plan per invoice, immutable original plan terms and schedule.
- Explicit opt-in from an already-posted tracked invoice with positive due, not from every sale. Default interest-free. Snapshot invoice total, initial paid amount, financed principal, frequency, first due, count and instalment amounts. Do not add implicit fees or penalty interest.
- Existing invoice_payments is the only source of authoritative collections. Server-side transaction locks original invoice before plan creation/change; payments allocated oldest installment first; no second invoice, payment, stock, refund or GL writer.
- Reconcile partial/advance collections, void/return/refund, cancellation and fully paid schedules without rewriting immutable sale history; false reminders forbidden.
- Server routes for plan preview/create/list/read and existing collection flow. Web/Android advanced checkout only; keep quick POS compact.
- Test real PG18 forward/replay, RLS two shops, restricted roles, concurrency/idempotency, exact poisha, partial/full refund, leap/month-end dates and invoice parity.

## P0-B: Secure customer digital invoice link
- Per invoice generate cryptographically random 256-bit bearer token; store hash only, with shop binding, expiry, revocation/reissue, audit and access limits. Never sequential URL tokens.
- Read-only mobile-friendly customer view reuses canonical invoice renderer and immutable snapshots, supports save/print/PDF. No internal staff notes, supplier costs, other-shop records, or public tenant search.
- Noindex, no-store, minimized logs/referrer leakage. Test forged/expired/revoked/cross-shop tokens, privacy, cancellations, mobile download.
- Include invoice link in SMS only after token issue and customer phone verification/policy checks.

## P0-C: Transactional SMS worker (not the G11 marketing broadcast)
- Separate SALE_CONFIRMED event after commit, EMI_DUE event on due date, optional D-3/D-1 events, optional payment receipt. Asia/Dhaka local-date scheduling. Never send from inside invoice DB transaction.
- Durable outbox, exact recipient and shop scope, unique (shop,event,invoice,installment,local-date) dispatch keys, provider idempotency/retry/backoff, delivery result + cost evidence, failure queue.
- Before dispatch recheck plan active and actual remaining due; prevent paid, voided, refunded or cancelled messages.
- Use a real approved SMS gateway adapter, verified sender identity/contract, per-shop settings, secret isolation, channel preferences and appropriate consent/suppression. No invented credentials, no claims of verified delivery based on send request.
- Sandbox-only tests for repeated scheduler ticks, duplicate callbacks, timezone, provider failure, retry, multi-tenant leak and data privacy. Outbound OFF until real provider credentials, sender/template approvals, SMS cost limits and shop opt-in are certified.

## P1: Electronics serial and warranty
- Optional per-unit serial / IMEI / brand-model provenance from GRN, selection on handover, sale/warranty snapshot and exact return/exchange/repair matching.
- Prevent duplicate allocation and sale; respect partial delivery and stock restoration. No synthetic historical serials.
- Reuse warranty and supplier/GRN/stock systems. Two-shop RLS + concurrency negative tests.

## Screens/reports
Owner/cashier advanced flow: Full / Due / Installment; downpayment, number, first date, schedule preview.
Customer account: upcoming/overdue payments, receipts, optional SMS history, invoice link.
Owner dashboards: due today, next 7/30 days, overdue aging, collection progress, failed notifications and charges. Keep supplier payables distinct from customer receivables.
Web + Capacitor parity, with primary instant-sale flow preserved.

## Acceptance & ownership
A00 integrates shared checkout/routes/migrations and controls release.
Parallel task owners: EMI plan/PG; public invoice security; transactional SMS; serial/warranty. No unrelated file overwrites.
Local targeted PASS is not Human UAT, SMS provider certification, or production deployment. For live runtime/schema: exact combined SHA, targeted finance/tenant/negative/browser checks, current valid automatic backup and recovery proof, release smoke. STOP if required gate unavailable.
