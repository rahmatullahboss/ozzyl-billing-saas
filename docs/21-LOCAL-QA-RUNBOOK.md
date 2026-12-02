# 21 — Local QA and evidence recording

**GitHub Actions/hosted CI remains disabled.** Owner-authorized local CI runs only on Linux host `pcare`. Follow the current [Linux Local CI runbook](LOCAL-CI-LINUX-SERVER-20261201-BN.md); do not manually unset `CI`.

## Isolation

Use the dedicated Ozzyl Billing local PostgreSQL 18 service bound only to `127.0.0.1:55492`. Under `npm run ci:local`, the outer runner creates one unique `ozzyl_r08_qa_<16 hex>` database for the entire schema, backend and browser suite; `verify-retail-qa.ts` reuses it only with the explicit Linux `pcare` run-ID attestation, creates restricted Cash Refund/Auth Control/Auth Session logins, runs migration idempotency, all backend tests serially and isolated restore, then drops the temporary logins. The outer runner drops the database in `finally`. Outside Local CI, the harness creates and drops its own disposable database. Never use customer/merchant data or the shared default database for migration tests.

## Repeatable local commands (current)

- `npm run ci:local:preflight` — read-only host/repository/Docker/QA DB attestation.
- `npm run ci:local` — starts the detached local full test run.
- `npm run ci:local:status` — reads the run receipt and log tail.
- The launcher runs `npm ci`, creates a run-scoped PG18 database, `npm run verify:local`, pharmacy source/MedEx regression, dependency advisory audit and Android package preflight, then drops only that run-scoped database. Emulator and exact-SHA A00 acceptance run only when their explicit prerequisites are satisfied.
- `npm test` uses the disposable PG18/Auth integration harness. The Local CI browser suite continues using the same outer run-scoped database until every E2E batch completes. Do not run raw `test:serial`, standalone `qa:prepare` or `restore:qa` against shared `ozzyl_billing`.

## Required evidence for every local branch

Record commit SHA, base Main SHA, timestamp, exact command, host and database identity (not credentials), PASS/FAIL/SKIP counts, PostgreSQL version, redacted screenshots/receipt evidence where relevant, SQL traces, reviewer and unresolved blockers. The local runner stores its machine-readable receipt and log at ignored `test-results/local-ci/<runId>/state.json` and `run.log`. Independent review is not replaced by self-declared PASS.

## Employee confidentiality attack drills

Direct URL GET /reports/range; API curl with cashier session; manipulate shop_id/invoice_id; access another cashier's invoice; yesterday's personal report; export.csv; try POST /void; try PATCH staff. All denied. Try today own summary: only own figures. Owner with shop A cannot access B.

## Transaction drills

100 concurrent bills across two cashiers and 2 shops; invoice numbers unique per shop; response drop replay; 50 repeated key requests; modified body under same key; print 20×; expired subscription during posting; owner void conflict; failures show no partial payment or invoice. Reconcile bills and payments totals.

## Printer drill

At least one target thermal device 58/80mm, Bangla descriptions, narrow width, long name, last line totals, actual reprint on disconnected/reconnected printer. Browser silent print not required. Physical printer acceptance remains separate from browser QA.

## Recovery drill

The disposable local restore harness verifies local database recovery only. Encrypted offsite DB/private-media backup, R2 restore, measured RPO/RTO and failback remain separate CP88 acceptance gates; do not use this local CI runner to read or write R2.

## Release evidence

Current status: full Local CI run `2026-12-01T09-12-18-084Z-892953` completed with FAIL at browser batch 6; its run-scoped database was dropped successfully. Fresh schema migration (87/87), schema permission/10 forced-RLS checks, backend integration/restore (1,698 tests: 1,663 PASS, 0 FAIL, 35 SKIP), operations suite (18/18 PASS) and Vite/API build passed. Root cause was a missing OCR QA marker in the Playwright test worker. Targeted rerun of batch 6 passed 3/3; expense UI batch 9 passed 7/7 after fixing stale locators and dynamic API/web ports. The complete 72-batch Local CI rerun remains pending. Change status to QA only after the complete corrected local suite actually passes. Change to PILOT READY only after independent review, owner UAT, applicable real scanner/printer acceptance, restore/recovery evidence, receipt compliance and explicit deployment authorization. Local CI PASS alone does not authorize Main merge or Production release.
