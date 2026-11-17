# A00 — POS-EMI-02 + POS-INVOICE-03 Combined Customer Workflows

Date: 2026-11-16
Repo: rahmatullahboss/ozzyl-billing-saas
A00 reviewed base: integration/a00-electronics-showroom-20261116 @ 44d1621d92f3fd9a98f0026da96c61801f163205
Isolated combined candidate: task/chatgpt-pos-a00-customer-integration-20261116
Component source branches (kept separate):
- task/chatgpt-pos-emi-02-customer-review-20261116 @ 8de3c1ceaf387778c4b84b572a3f9a41ce119281
- task/chatgpt-pos-invoice-03-customer-review-20261116 @ 4ae1d618d495201d03a9acdfd162576f4068156d

## Combined integration

Sequential non-force merges into a NEW isolated A00 candidate branch only. No push or merge into production/main/official A00 branch.

A00-owned web/main.tsx now connects CustomerManagement.onOpenEmi(invoiceId) to owner-only /app/emi with an exact focused invoice lookup. No sensitive invoice ID is added to browser history, stale cross-shop focus is gated by shopId; manual EMI nav clears focus. Original full-screen normal POS remains untouched.

Agent02 owns server-side customer/invoice search, direct plan lookup, original schedule/revision/audit history, owner dashboard and tests. Agent03 owns secure customer share link controls, issuer status/revoke after refund/void, read-only public view PDF and tests. Both remain behind existing environment flags (defaults OFF).

## Focused combined QA

- npm run typecheck: PASS.
- node --import tsx --test tests/showroom-emi-customer-read.test.ts tests/showroom-emi-ui.test.ts tests/customer-invoice-routes.test.ts tests/customer-invoice-customer-workflows.test.ts: 25/25 PASS.
- Chromium browser mock suite: emi-customer.config.ts 3/3 PASS; invoice-customer.config.ts 3/3 PASS. Covers 390px, no horizontal overflow, exact invoice focus, cashier hiding, secure share issue/copy/revoke, public bearer fragment clearance and generated PDF signature.
- npm run build: PASS (Vite + Fastify esbuild, existing chunk-size warning).

## Mandatory A00 holds / unfinished external work

1. **EMI report candidate** task/pos-a00-emi-fullshop-report-20261116 @ e8fba9a6ad506d6ab9d2d8e421554703f3a29fd6 is NOT merged. Candidate handoff says only 151-plan in-memory test 5/5; native PostgreSQL 18 1000+/2000+ cases, mixed returns, concurrency, tenant RLS, query counts/latency and all-shop totals are NOT certified. Current report can be first-100 only and correctly labels partial. Never show partial figures as complete totals.
2. **Status filters** in EMI UI still apply to the currently loaded server page, clearly labeled. True full-shop Today/Upcoming/Overdue owner filtering requires a reviewed complete server-side read projection/aggregation, not arbitrary first-page filtering.
3. **SMS-04** runtime provider is not activated. Existing outbox wants a newly issued non-revoking private invoice URL inside dispatch; SQL 088 enforces at most one unrevoked share per invoice, and existing hash-only URLs cannot be recovered. Do not auto-revoke a customer's valid manually shared link or persist plaintext bearer in SMS jobs. A00 needs forward-only multi-capability design + real provider/sender approvals, explicit transactional consent, cost/segment and verified receipt callbacks. No real SMS sent.
4. **Security/finance**: independent real PostgreSQL 18 migrations/RLS, owner/cashier/revoked-member cross-shop tests, concurrent payment/refund/void/EMI reschedule and real authenticated Chromium remain mandatory. Mock browser and unit/API tests do not certify full app behavior.
5. **Android**: the shared React code is compatible by type/build; existing Capacitor native private-cache share helper handles PDF on Android. Actual emulator, OS Sharesheet, thermal printer, generated APK/signature and 390px device runtime are NOT independently verified for this exact SHA.
6. Actual A00 base remains at 44d1621d. Any future A00 main integration must fetch latest source, preserve other agents' unpublished changes, source-review this candidate, run applicable exact combined PG18/security/browser/native gates, approve feature flags and controlled rollout. No deployment from this work.

## Feature-state recommendation

Leave OZZYL_SHOWROOM_EMI_ENABLED, OZZYL_CUSTOMER_INVOICE_ENABLED,
VITE_SHOWROOM_EMI_ENABLED and VITE_CUSTOMER_INVOICE_ENABLED OFF until all live safety gates pass.
No second billing, collection, stock or finance writer has been added in this candidate.
