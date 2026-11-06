# Ozzyl Billing — Optional Credit & Delivery UI (Wave 2 Integration Checkpoint)

**Date:** 2026-11-06
**Workspace:** `/data/pos/ozzyl-billing-order-integration`
**Branch:** `integration/order-delivery-wave1-20261106`
**Live production:** NOT deployed by this UI work. No production schema or customer money changed.

## Owner UX contract

1. Normal checkout remains the primary visible button: **বিল কনফার্ম করুন**. Its original `POST /api/shops/:shopId/bills` payload, synchronous full payment, immediate delivery and reservation-aware stock deduction are NOT replaced.
2. Secondary **বাকি / পরে ডেলিভারি (ঐচ্ছিক)** opens advanced checkout without adding mandatory fields or steps to the normal flow.
3. Advanced modal asks for customer and phone; three payment choices (full / partial / none) and three independent delivery choices (take now / pickup later / ship later). Extra due date, notes, and free-text service flag hide under optional details.
4. Physical stock is reserved until actual later handover, then reduced once. Payment amounts and delivery quantities are separate states.
5. Owner-only **বাকি ও ডেলিভারি** page provides list, search, paid/remaining, delivery status, installments, partial handovers, ready, restricted cancellation, audit-visible history, payment receipts and handover challans. Cashier cannot access historical dues.
6. Special memo, installment receipt and delivery challan include POS58/POS80/A4/A5/Letter paper size choice. Ordinary instant POS print remains unchanged.
7. Existing ordinary receipt reprint now explicitly shows due and pending delivery for tracked invoices, without labeling unpaid invoices as paid.
8. Attempt ID and payment/handover event IDs survive safe idempotency replay. Do not infer which receipt to print from last row; use the exact returned new event ID.
9. Existing Sales Report invoice-issued totals continue to reflect invoice date. Payment breakdown now reflects actual `invoice_payments.received_on` date; pre-021 historic records alone fall back to invoice creation in Dhaka local day. Dedicated order summary explicitly displays issued, received, outstanding.

## Implementation file ownership

- New `web/order-delivery-api.ts`, `web/TrackedCheckout.tsx`, `web/TrackedOrders.tsx`, `web/TrackedOrderPrint.tsx`
- New `web/tracked-orders.css`, `web/tracked-checkout-button.css`
- Wiring: `web/main.tsx`, `web/BillingWorkspace.tsx`, `web/MobileAppNavigation.tsx`
- Financial safeguards: `src/app.ts`, `src/order-delivery-repository.ts`, `src/order-delivery-schema.ts`
- Reprint: `web/InvoiceTemplates.tsx`, `web/thermal-receipt.ts`, `web/ReportInsights.tsx`
- Tests: `tests/tracked-checkout-state.test.ts`, extended `tests/order-delivery-api.test.ts`, `browser-tests/tracked-orders-flow.spec.ts`

## Direct fresh verification

- `npm test` — **52/52 PASS**, including isolated native PostgreSQL regression and payment-day reporting.
- `npm run build` — **PASS**, TypeScript + web + Fastify.
- Dedicated Chrome E2E — **2/2 PASS** (desktop partial payment then later partial handovers and collection, mobile zero-paid delivery, due reprint, selected A5 page size).
- `npm run restore:qa` — **PASS**, isolated non-production PostgreSQL backup/restore metrics.
- A prior monolithic `npm run verify:local` run hit the per-command 120s ceiling. All **19 browser spec files were then executed separately in bounded port-isolated batches**, including old and new scenarios: **31/31 Chrome tests PASS**. One initial rerun encountered `EADDRINUSE` at a chosen QA-only port; fresh isolated-port rerun passed.
- `npm run qa:prepare` — **PASS**, 10 forced-RLS tables and privileges verified.
- `npm run test:ops` — **3/3 PASS**.
- `npm audit --omit=dev --audit-level=high` — **0 vulnerabilities**.
- Entire 19-spec Chrome suite was covered without disabling signup rate limits or replacing real DB operations with mocks.

## Release blockers — DO NOT silently deploy

1. All current browser specs passed in bounded isolated batches; if another agent changes main, rerun affected specs against that candidate before release.
2. Independent Agent 05 QA signoff: tenant RLS/role, 320/390px UI, overpayment, concurrent double-charge, handover over-delivery, partial/toggle stock, legacy void, all receipt sizes, asynchronous retry, refund-required cancellation.
3. Confirm concurrent Retail, Expense, Print, Super Admin and any active feature work merged into current `main` without conflicts; non-force merge only on a qualified main.
4. Pre-live encrypted production R2 backup, download/checksum, independent restore, safe additive Migration 021, Docker smoke and rollback readiness are mandatory before release.
5. Final owner ops must verify production API, signup, tenant RLS, subscription, stock and billing after deploying. Never claim deployment on a local-only test.

**Status:** Wave 2 checkout/due/order UI implemented and locally tested in isolated integration branch. Release remains pending independent QA and production gates.
