# POS-EMI-02 — UI + A00 Integration Handoff

Date: 2026-11-16
Repository: rahmatullahboss/ozzyl-billing-saas
Branch: task/pos-emi-02-ui-20261116
Base: origin/main 31d8e757a5f545039977db9cd517b646f4298dfc
Upstream POS-EMI-01: task/pos-emi-01-backend-20261115, cfbbcfde205faad9db2cf170e7244bb2506705b2
Status: Isolated UI source only. NOT merged, NOT deployed, not feature-enabled.

## Owned files

- web/showroom-emi-api.ts: typed EMI-01 API client, validation, canonical same-origin sessions; no financial writes.
- web/ShowroomEmiSetup.tsx: preview from server, explicit plan confirmation after a saved canonical invoice, stable idempotency retry, BN/EN.
- web/ShowroomEmiDashboard.tsx: Owner list, due KPIs, paginated plan detail, server balances, collection and receipt, reasoned reschedule, payment timeline, A4 printable statement and mobile layout.
- web/showroom-emi.css: responsive scoped UI and printable statement styling.
- web/TrackedCheckout.tsx: optional Full Payment/Due Sale/Installment Sale flow. Downpayment is included in existing canonical tracked invoice, never posted twice. emiEnabled defaults false pending A00 activation.
- web/CustomerManagement.tsx: optional onOpenEmi(invoiceId) customer shortcut, intentionally unconnected pending central route and server invoice-plan lookup.
- tests/showroom-emi-ui.test.ts: focused 7 validation checks.

Unmodified, owned by A00: web/main.tsx, web/retail/app-location.ts, web/i18n.tsx, src/app.ts, migration manifest, numbered SQL, canonical finance writer, Android native modules.

## Safe A00 integration tasks

1. Integrate POS-EMI-01 backend according to docs/POS-EMI-01-A00-HANDOFF-20261115.md. Reserve fresh additive migration ID; test SQL FORCE RLS, restricted roles and replay using disposable PG18. Register registerShowroomEmiRoutes in Fastify via existing owner shop authentication and active membership checks. No backend route is registered in canonical app yet.
2. Owner-only AppView emi with /app/emi in routing, owner navigation label in i18n, lazy ShowroomEmiDashboard import and rendering in web/main.tsx. Keep the normal full-screen Billing UI unchanged.
3. Only after live API is certified, pass emiEnabled=true to advanced TrackedCheckout. Default disabled is intentional safe fail-closed behavior. Do not widen cashier permissions without an explicit separate authorization decision.
4. Wire CustomerManagement.onOpenEmi(invoiceId) to the EMI route and focus the matching plan. EMI-01 does not yet provide a shop-scoped invoice-to-plan read endpoint. Add authorized lookup e.g. GET invoices/:invoiceId/showroom-emi. Current dashboard can focus only an EMI plan in its current 25-item page.
5. For full customer-wise searches and fast dashboards, enrich EMI plan list with canonical customer name/phone/invoice number and support server-side search. Current UI searches tracked invoices then intersects current page, explicitly reports scope. Full reporting should aggregate all plans; EMI-01's report handles only FIRST_100 and returns partial=true, which UI warns about. Include immutable revision/event history for full reschedule timeline.
6. Confirm Web + Capacitor Android with existing shared code. Android PDF native sharing/physical printer is NOT certified; current customer statement supports web print/Save to PDF. SMS status explicitly says API not connected. Only send reminders after server authorization, reminderEligible and real delivery evidence are verified.
7. Combined QA: real owner/cashier/revoked-owner RBAC; shop RLS; concurrent cashier payment; stale balance; replay; partial/over payments; returns, voids, discounts, cash shifts; Android emulator and physical printer, 390px desktop/mobile browser. A00 owns deployment and migration gates.

## Safety invariants

Server is the only source of installment schedule, due/paid/overdue and financial balances. No second invoice, collection engine, stock writer or ledger. EMI setup confirms terms AFTER canonical tracked invoice POSTED, with original downpayment recorded there. Backend collection uses canonical collectOrder and idempotency keys. If EMI plan confirmation fails, the tracked invoice remains valid as a due sale; do not claim plan saved. Owner rescheduling is server-mediated and audited.

## Task-branch QA

| Verification | Result | Detail |
| --- | --- | --- |
| npm run typecheck | PASS | TypeScript strict project check |
| node --import tsx --test tests/showroom-emi-ui.test.ts | PASS | 7 of 7 |
| npm run build | PASS | Vite frontend + Fastify esbuild; existing chunk-size warnings |
| EMI-01 isolated PG18 | REUSED | Agent01 reported 7/7; not re-run as combined integration |
| Real authenticated PG18 API + browser | SKIP | Backend routes not in canonical app |
| 390px Chromium screenshot, Android emulator/device | SKIP | UI not in main app route; no verified device evidence |
| SMS and native PDF export | SKIP | Notification API / native EMI export absent |
| Main merge and production | NOT DONE | Task specifically forbids independent deployment |

A00 may integrate only after reviewing exact diffs and independent combined-SHA tests. No production claim from isolated UI build.
