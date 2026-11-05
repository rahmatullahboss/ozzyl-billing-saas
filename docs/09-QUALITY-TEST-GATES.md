# 09 — LOCAL tests only: quality matrix
NO GitHub Actions / GitHub CI / remote runners. All build/typecheck/lint/unit/PostgreSQL integration/Playwright browser/security/concurrency/restore checks execute in /data/pos/ozzyl-billing-saas on an isolated local QA setup.

## Test types
A. Unit: quantity*price exact, discounts, rounding, date ranges, today scoping, RBAC and subscription policy.
B. Real PostgreSQL integration: migrations, RLS, composite tenant FKs, idempotency, unique sequence, void, transaction crash rollback.
C. API: schema errors, 401/403/404/409/422, staff vs owner, two tenants, excessive date range, CSV injection.
D. Browser Playwright: cashier 5-line bill, print preview, owner history, cashier today, disabled account, expired plan, mobile/tablet.
E. Concurrency: duplicate browser click, same idem key, two cashiers posting, void and print concurrently, post/expiry race.
F. Recovery: backup encrypted, restore into clean isolated PostgreSQL; verify shop + billed sum + invoice IDs.

## Mandatory role tests
- Cashier GET /reports/range -> 403, including direct guessed URL.
- Cashier GET /reports/export.csv -> 403.
- Cashier GET another employee's invoice -> 404/403 without existence leak.
- Cashier GET own yesterday invoice -> deny unless separate explicitly authorized receipt-retention policy. Default: owner handles historical reprint; today-own only.
- Cashier today summary excludes other cashiers.
- Owner sees all shop invoices but none from other shop.
- Platform admin forbidden from merchant invoice content unless separate audited support grant.
- Subscription expired prevents POST bill even if frontend bypassed.
- Void cashier denied; owner void idempotent and audit correct.

## Money tests
2×15 + 1×20 = ৳50 exact; rounding for 0.333 quantity policies; negative/NaN/too large amounts invalid; discounts cannot make total negative; sum payments exactly equals invoice total; duplicate same key one sale; same key different body 409; print 20 times makes no new invoice; void exactly once, net reports reconcile.

## Evidence and gates
G0 Docs/requirements signed.
G1 FIRST end-to-end bill + receipt locally.
G2 Owner/cashier data separation, two-tenant adversarial tests.
G3 Subscription bypass/void/duplicate tests.
G4 Independent DB restore + real printer sample.
G5 Owner UAT and fiscal review.
G6 OWNER explicitly approves deployment; never say passed before actually running.

## Performance targets are hypotheses
Pilot p95 billing API <1s on tested hardware/network excluding print dialog; avoid adding arbitrary timeout to force target. Measure local trace and PostgreSQL query stats under realistic dataset; report environment and percentiles. No code or tests exist yet for this document pack.

## Commands to implement as future local package scripts
npm run lint; npm run typecheck; npm run test:unit; npm run test:db; npm run test:e2e; npm run test:security; npm run build; npm run verify:local. No GitHub workflow YAML.
