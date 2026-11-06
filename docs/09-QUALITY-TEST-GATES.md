# 09 — LOCAL tests only: quality matrix
**2026-11-06 update:** [Engineering guardrails](50-ENGINEERING-GUARDRAILS-BN.md) and its OPEN F1–F9 acceptance register extend this matrix. For documentation-only changes validate diff/whitespace, local Markdown links and source/schema consistency, then independent review; do not run DB migrations or restart production for documentation. Runtime/schema changes still require relevant real PostgreSQL/browser/recovery checks. Report skipped checks separately from PASS.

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
G6 Apply current AGENTS.md release authorization and backup/restore/post-deploy gates; never say passed before actually running. Documentation-only merge is not runtime deployment.

## Performance targets are hypotheses
Pilot p95 billing API <1s on tested hardware/network excluding print dialog is a target, not a verified capacity promise. Measure representative data/query plans, pool waits and percentiles. Bound connection/statement/lock waits using justified operational budgets; do not use artificial delays or timeouts to disguise failed work. Source/tests now exist; historical planning statements are not current evidence.

## Current local scripts
Check package.json before use: npm run typecheck, test:unit, test:db, test:e2e, test:security, test:ops, build, verify:local, verify:release-local. Some DB suites require disposable QA environment flags; inspect/refuse production targets before execution. No GitHub workflow YAML.

## Required additions for affected hardening work
F1 migration ledger/baseline/lock/checksum; F2 full current-schema restore + real app role/tenant/reconciliation/API checks; F3 controlled concurrent report snapshot tests; F4 cross-date collection/refund semantics; F5 invalid alternate-writer invariants; F6 bounded waits/deadlock/unknown-commit retry; F7 aggregate precision boundary; F8 counter isolation/runtime role/schema checks; F9 source docs/module boundaries. Follow exact acceptance conditions in document 50; this list does not assert those fixes exist.
