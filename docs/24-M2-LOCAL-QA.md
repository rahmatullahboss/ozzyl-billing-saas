# M2 — Browser, CSV, staff revocation and local restore (2026-11-05)

**Scope:** Local QA. Billing-only; no inventory. Not a production readiness certification.

## Delivered
- Chrome Playwright E2E: owner sign-up, staff creation, logout/login, cashier posting ৳50 bill, receipt, print-media display, own-today summary, unauthorized owner-report request (403), owner report/CSV, void, staff disable and blocked re-login
- Separate mobile 390px Chrome flow with ৳42.50 bill and receipt
- Fixed owner-to-cashier login UI: previous owner-only page no longer persists
- Owner-only CSV download with spreadsheet formula injection escaping, UTF-8 BOM and 10,000-row limit, and direct cashier request denied
- Owner staff disable control, confirmation and roster refresh
- Local-process rate limits for registration/login/staff creation; distributed or edge limit remains pending
- verify:local now includes Chrome E2E after TS, PostgreSQL/API/unit and production build
- restore:qa: custom pg_dump from isolated synthetic QA, restore to new temporary network-isolated PostgreSQL 18 container, compare invoice/user/shop/payment/audit counts and invoice hash; forced RLS parity
- verify:release-local: local verification, restore drill, npm production-dependency audit. NO GitHub CI.

## Verified evidence (pre-merge; repeat on local main)
- npm run verify:local — TypeScript PASS, 7/7 unit + PostgreSQL/API tests PASS, Build PASS, Chrome E2E 2/2 PASS
- npm run restore:qa — PASS. 11 synthetic invoices, 43 fake users, 23 QA shops, payment totals and invoice hash equal; RLS forced on restored tables. In-memory compressed 45,364-byte dump only. This is NOT offsite backup.
All figures are test fixtures accumulated in isolated QA, NOT real business data.

## Remaining production blockers
- Verified email and secure staff invitation/password setup, reset, platform admin MFA
- Full SaaS super-admin subscription renewal and policy, payment verification
- Actual physical thermal 58/80mm test and fiscal invoice/NBR applicability check
- Independent security review, multi-instance rate limits, abuse monitoring
- Encrypted offsite backup and separately credentialed restore
- Pilot deploy authorization, UAT, refund/cash reconciliation policy
- Disabled cashier shop access is rejected at API; account login itself can still be valid without a shop membership

## Version workflow
Local feat/m2-browser-security. Test branch, local non-force main merge and retest, only push main to private GitHub source backup. Actions disabled.

## Official sources
https://playwright.dev/docs/best-practices
https://playwright.dev/docs/browsers
https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
https://www.postgresql.org/docs/18/app-pgdump.html
https://www.postgresql.org/docs/18/app-pgrestore.html
