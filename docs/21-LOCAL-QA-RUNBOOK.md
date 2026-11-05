# 21 — LOCAL-ONLY QA and evidence recording
**No GitHub CI.** Scripts below are intended after source implementation; not yet present or run.

## Isolation
Docker Compose project name unique to Ozzyl Billing (no NexoPOS volume/port overlap), disposable PG18, synthetic shops A/B, owner A, cashiers A1/A2, owner B, cashier B1. Separate DB credentials for migrations and app. Postgres test worker must run as non-owner role with RLS enabled. Never use customer data.

## Repeatable local commands (future)
- npm ci (lockfile exact), npm run lint, npm run typecheck
- npm run test:unit (calculation, owner/cashier/plan)
- npm run test:db (migration, RLS, idempotency, exact money, void)
- npm run test:e2e (Playwright owner/cashier/browser)
- npm run test:security (cross-tenant/role/expired)
- npm run build
- npm run verify:local (aggregates all, stops nonzero)
These scripts are requirements; commands will not work until agent implements apps/package.json.

## Required evidence for every local branch
Commit SHA, base main SHA, timestamp, exact command and environment, number PASS/FAIL, database version, screenshots of printed receipt (redacted), any SQL EXPLAIN traces, reviewer and unresolved blockers. Independent review not replaced by self-declared PASS.

## Employee confidentiality attack drills
Direct URL GET /reports/range; API curl with cashier session; manipulate shop_id/invoice_id; access another cashier's invoice; yesterday's personal report; export.csv; try POST /void; try PATCH staff. All denied. Try today own summary: only own figures. Owner with shop A cannot access B.

## Transaction drills
100 concurrent bills across two cashiers and 2 shops; invoice numbers unique per shop; response drop replay; 50 repeated key requests; modified body under same key; print 20×; expired subscription during posting; owner void conflict; failures show no partial payment or invoice. Reconcile bills and payments totals.

## Printer drill
At least one target thermal device 58/80mm, Bangla descriptions, narrow width, long name, last line totals, actual reprint on disconnected/reconnected printer. Browser silent print not required.

## Recovery drill
Encrypted offsite DB backup; restore on NEW isolated PG, compare invoice counts, money by shop/date, user memberships, subscription expiry and audit. No writing into live PG.

## Release evidence
Draft status 'DOCUMENTATION-ONLY' now; change to 'QA' only after code exists and local suite actually run; change to 'PILOT READY' only after owner UAT, restore, receipt compliance and explicit deployment authorization.
