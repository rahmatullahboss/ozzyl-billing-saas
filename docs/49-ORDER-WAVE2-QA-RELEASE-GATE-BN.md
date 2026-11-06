# Ozzyl Billing SaaS — Wave 2 Final Local QA and Release Gate

**Date:** 2026-11-06
**Scope:** optional credit, installment collection, reserved stock, deferred/partial handover and the normal POS checkout safety
**Working branch:** `integration/order-delivery-wave1-20261106`
**Live state:** NOT deployed; no production database migrations performed in this QA.

## Integration completed

- Merged current `main` into the isolated order integration branch at `601026e`, preserving the newer POS58/POS80 redesign, Bluetooth raster printing and the older instant checkout.
- Resolved only the two receipt merge conflicts (`web/InvoiceTemplates.tsx`, `web/thermal-receipt.ts`). Existing ordinary receipts retain the improved thermal presentation. Tracked receipts additionally show received amount, due and pending handover when applicable.
- Fixed two real issues found in a **320px Chrome adversarial test**:
  1. Sticky advanced-checkout submit button intercepted the delivery radio choice. Removed sticky positioning at narrow widths.
  2. The order management page overflowed horizontally (348px content within 320px viewport). Constrained the parent grid's intrinsic sizing and the mobile search form columns.

## Evidence from real isolated local PostgreSQL + Chrome

- `npm run qa:prepare`: **PASS**; migrations and 10 forced-RLS financial/shop tables.
- `npm test`: **52/52 PASS**; including exact money, reservation, delivery, idempotency, PostgreSQL API and payment-day reporting.
- `npm run build`: **PASS**; TypeScript and Fastify + Vite bundles.
- `npm run restore:qa`: **PASS**; independent disposable PostgreSQL data/stock/financial restore checks. This is **not** a production R2 backup.
- `npm audit --omit=dev --audit-level=high`: **0 vulnerabilities**.
- **35/35 current Chrome E2E tests PASS** (22 spec files), executed in rate-limit-safe isolated-port batches after the main receipt merge and 320px correction. Includes billing, stock/labels, POS58/POS80 printing, invoice studio, BLE, identity/login, Google, platform, subscriptions, expenses and all order scenarios.
- Added `browser-tests/tracked-orders-qa.spec.ts`: narrow-screen usability, replayed payment returns the same payment ID, overpayment and over-delivery reject, cross-tenant shop access denied.
- Added `browser-tests/tracked-orders-role-qa.spec.ts`: cashier can issue a credit memo and read their own same-day detail, but cannot list all dues, collect installments or hand over goods; owner can access order management.
- Existing `browser-tests/tracked-orders-flow.spec.ts`: desktop advance + later two-stage delivery + installments, mobile zero-paid memo, due reprint, A5 PDF size.
- Follow-up printer preference correction: optional memo and owner order page now fetch the shop's saved default paper (`POS58`/`POS80`/`A4`/`A5`/`LETTER`); explicit print-time changes are not overwritten by the delayed settings response. `browser-tests/tracked-orders-print-default.spec.ts` passed with a real saved A5 profile; the two original tracked browser flows also passed afterward. This new targeted test is additional to the prior 35-test full-suite tally.
- The tests used synthetic shops, not production patient/customer data.

## Historical pre-release gates (superseded by verified 2026-11-06 release)

This document records the earlier candidate hold. The application was subsequently independently reviewed and deployed as `347a69a`; see [final release evidence](52-20261106-CUSTOMER-CREDIT-DELIVERY-PRODUCTION-RELEASE-BN.md). The old numbered gates below describe the historical decision point, not the current live status.

## Release gates that were unfulfilled at this older point

1. A **separate reviewer/Agent 05 independent sign-off** is still required for the final release candidate. The additional black-box tests above are implementation-team QA, not independent human/agent sign-off.
2. Confirm no conflicting Retail/Expense/Print work has since landed in `main`; integrate without overwriting siblings or their uncommitted work.
3. Perform a fresh encrypted **production** R2 backup, verify downloaded checksum, and restore independently before deploying Migration 021 or changing live app code.
4. Finish live Docker/VPS deployment, readiness/tenant RLS tests, Cloudflare HTTPS/signup smoke and rollback drill only after the preceding gates pass.

**Recommendation:** keep `main` and production unchanged until independent review and live backup succeed. This branch is a tested release candidate but **not yet a shipped feature**.
