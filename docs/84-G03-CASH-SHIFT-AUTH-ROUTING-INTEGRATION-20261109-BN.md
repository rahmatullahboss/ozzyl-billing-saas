# Ozzyl Billing — G03 Cash Shift + Current Main Auth Routing Integration (QA only)

Date: 2026-11-09 Asia/Dhaka  
Integration branch: `integration/pos-g03-auth-routing-20261109`  
Parent feature: `task/pos-g03-shift-open-close-20261109`  
Latest verified canonical main integrated: `8841250cd6a0236bd39f7624d34a0925638ebfaa`.

## Integration work
- Non-force merge of `origin/main` into a **new isolated** Cash Shift integration task branch. The only textual merge conflict was `web/main.tsx`; preserved both main's signed-in URL state machine (login redirect, deep links, popstate and browser history) and the new optional walk-in policy/cash-shift navigation.
- Registered cashier/owner `shifts` with `web/retail/app-location.ts` as `/app/shifts`. The view is permitted for both OWNER and CASHIER; no other view permission was widened.
- Updated URL contract test to cover `/app/shifts`, and Cash Shift browser test to check direct address and refresh restoration.
- Retained main's authenticated-app-routing browser test and other latest main source.
- Migration order remains additive through `035_cashier_drawer_shifts.sql`; no production migration or data change.

## Exact disposable local QA evidence BEFORE merge commit
- `node --import tsx --test tests/app-location.test.ts` **2/2 PASS**.
- `node --import tsx scripts/verify-purchase-receiving-qa.mjs` **27/27 PASS, 0 FAIL, 0 SKIP** (supplier receiving, payables, returns, shift opening/counting, sourced cash collections, tenant/RBAC/idempotency). Disposable PostgreSQL 18 migration run: 31 applied then 31 skipped; QA DB dropped.
- `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts`: PASS, including TypeScript, stock guard **8/8**, operational tests **18/18**, Vite/API production build. Disposable PG DB dropped.
- Isolated browser batches **1, 4, 18, 20, 21**: **10/10 spec files PASS**, including authenticated routing, Cash Shift, supplier purchases, walk-in customer, tracked orders/roles and selected companion regressions. Each batch had its own disposable PostgreSQL QA DB.
- Browser tests validate the new `/app/shifts` pathname remains correct after refresh, in addition to existing `/app/billing` and related route handling.
- All status claims are LOCAL candidate results; not a full 43-file browser sweep or all finance native suites.

## Release blockers (not GO)
1. Independent finance/security code audit; source attribution verification for recorded-only refunds, expenses, supplier payments and multiple staff sharing a physical till.
2. Production-copy schema/data migration rehearse including 030–035, benchmark, non-privileged database grants and full regression against current main.
3. Fresh encrypted R2 database + private media backup and independent restored PostgreSQL/media consistency proof before any live mutation.
4. Merchant hardware/drawer UAT; verify cashier-specific shifts match physical operational procedures.
5. Review audit and reconcile immutable event sources; no fake cash/bank settlement.
6. Only after above gates: non-force reviewed main merge, qualified production deployment/health check.

Current status: **LOCAL QA CANDIDATE — NOT MAIN, NOT PRODUCTION**.
