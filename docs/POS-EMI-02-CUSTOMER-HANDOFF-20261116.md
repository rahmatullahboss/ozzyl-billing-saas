# POS-EMI-02 — Customer workflow completion / A00 handoff

Date: 2026-11-16
Repository: rahmatullahboss/ozzyl-billing-saas
Task branch: task/chatgpt-pos-emi-02-customer-review-20261116
Base: integration/a00-electronics-showroom-20261116 at 44d1621d92f3fd9a98f0026da96c61801f163205
Scope owner: POS-EMI-02, read-only customer-facing API contract; **no money writer**.
Deployment: none. A00 owns shared routing and activation.

## Source delta

- src/showroom-emi-customer-read.ts (new): server-side shop-scoped customer name/phone/invoice-number search using parameterized SQL; pagination includes exact total/hasNext; accurate direct invoice-to-EMI plan lookup even if outside currently paginated list; immutable revision, installment and audit-event history with sum reconciliation.
- src/showroom-emi-routes.ts: add owner-authenticated read endpoints:
  - GET /api/shops/:shopId/showroom-emi?q=...&limit=...&offset=... (additive list contract including customer name/phone/invoice number, total, hasNext)
  - GET /api/shops/:shopId/invoices/:invoiceId/showroom-emi (exact invoice link)
  - GET /api/shops/:shopId/showroom-emi/:planId/history (immutable terms/history).
- web/showroom-emi-api.ts: typed transport / DTOs; no client-side totals.
- web/ShowroomEmiDashboard.tsx: removes first-page client search intersection, uses authoritative server search and exact invoice focus, displays original/current revisions and event timeline. Inactive/returned/voided agreements cannot collect through this screen. Uses existing canonical tracked-order receipt/history.
- web/showroom-emi.css: corrected 390 px horizontal overflow.
- tests/showroom-emi-customer-read.test.ts: 5 focused read, historical drift and cashier-denial tests.
- browser-tests/emi-customer-{harness.html,harness.tsx,spec.ts,config.ts}: 3 Chromium browser cases with mocked HTTP, including 390 px viewport, exact outside-page invoice focus and cashier screen denial.

## A00 integration instructions

1. Preserve other agents' branches and review diff against 44d1621d. Integrate this branch non-force only after source/security review; A00 owns app route registration and any collision with concurrently edited customer-read modules. This branch adds **no numbered SQL**.
2. A00-owned web/main.tsx must connect existing CustomerManagement.onOpenEmi(invoiceId) to an owner-only /app/emi view and pass focusInvoiceId to ShowroomEmiDashboard; the callback currently exists but is not wired. Clear the focus when shop changes.
3. Existing owner-only backend auth is deliberately unchanged; cashier API access returns 403. Only actual membership and subscription policy enforced by canonical A00 runtime can authorize writes.
4. Dashboard Today/Upcoming/Overdue filter is still page-local and clearly labeled. Cross-shop COMPLETE status filtering needs approved full-shop canonical reconciliation; do not label the current-page subset as a complete shop filter. Search by customer/phone/invoice is server-wide, unlike the status filter.
5. Critical A00 report candidate task/pos-a00-emi-fullshop-report-20261116 (e8fba9a6) remains HOLD: its handoff documents only 151-plan fake-data tests; PostgreSQL 18 real 1000+/2000+ tests, performance, concurrency, tenant RLS and authoritative all-shop total evidence are NOT provided. Do not silently remove the partial warning or merge the candidate.
6. Run actual disposable PostgreSQL 18 owner/cashier/revoked-owner/two-shop, concurrent collection, returned/voided invoice, exact 1000+ plan scalability, browser with integrated routes, Capacitor Android emulator and physical printing. The UI browser test uses mock HTTP and does not certify financial posting.

## Task branch verification

- TypeScript strict typecheck: PASS.
- Focused owner-read/API tests: 5/5 PASS (parameterization, exact invoice, immutable history, corrupted history rejection, cashier 403).
- Chromium browser harness: 3/3 PASS (390px, full server search, outside-page invoice focus, owner/cashier isolation).
- npm run build: PASS (Vite and esbuild).
- Actual PG18 migration/RLS and >1000 performance: SKIP (A00 release gate).
- Android emulator/device and signed APK: SKIP; UI source is shared Web/Capacitor, not a separate app.
- Main integration/live deployment: NOT DONE.

No production activation, no financial writer changes, and no claim that page-local report slices equal all-shop totals.
