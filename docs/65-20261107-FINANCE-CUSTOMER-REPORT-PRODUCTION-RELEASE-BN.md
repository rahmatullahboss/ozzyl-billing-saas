# Ozzyl Billing — Finance Report Snapshot / Customer History / Tax Precision Production Release

**Date:** 2026-11-07 (Asia/Dhaka)
**Live application source:** `a512738aaca7e2a492b9da4c30ffd2e1f878f857`
**Baseline:** `c02129a` (live application formerly compiled from `5e14863`).
**Production:** `https://billing.ozzyl.com` (Fastify + React/Vite + PostgreSQL 18 + Cloudflare Tunnel).

## Released changes

1. Sales owner report, report CSV, cashier own-today list and total, Expense detail/list/reports/export, Retail Analytics and Customer search/history use explicit **read-only PostgreSQL REPEATABLE READ** snapshots. Existing normal posting transactions retain writable defaults. Expense read owner check no longer takes an invalid `FOR SHARE` inside read-only isolation; expense write owner/share locks, subscription gate and tenant filters are unchanged.
2. Customer detail uses checked minor-unit conversion instead of unsafe `Number()` for invoice totals/paid/due. Customer invoices include their persisted `tracked_order` property, and UI labels special credit/delivery memos.
3. Historical tax snapshot subtotal/tax/total reject unsafe integer conversion rather than producing rounded financial amounts. Production tax activation is still off.
4. Framework-independent `HttpError` eliminates repo `app.ts` bootstrap imports without changing public error class identity.

## Exact-source acceptance

- Disposable PostgreSQL migration twice and backend/unit: **103 PASS / 0 FAIL / 4 gated SKIP**. Isolated QA restore: 22 tables, 17 synthetic forced-RLS checks PASS.
- F3 native local PostgreSQL concurrency: read-only RR report holds same snapshot after parallel owner insert, with cross-tenant RLS denial; next report sees commit; read-only write fails PG 25006; normal transaction remains writable.
- Customer native PG test: ordinary bills, zero-paid special memo, Customer History `trackedOrder=true`, exact customer balance, tenant/cashier permissions, archival/recovery and tax-policy fixture cleanup PASS.
- Specialized isolated media/audit/tax QA: **8/8 PASS**. Dedicated R04 real PostgreSQL retail analytics **1/1 PASS**.
- Chrome UX (customer/owner checkout, Retail cost, staff, due/delivery, refund, catalog/printing): **5/5 PASS** over bounded individual batches.
- Typecheck/build PASS, ops **18/18 PASS**, production dependency high audit **0 vulnerabilities**. Existing large JavaScript bundle warning remains.
- Independent read-only exact SHA R11 review: **HOTFIX GO, no P0/P1 identified** for this patch; not independent full product certification.

## Recovery and deployment

1. Before rollout encrypted production DB archive `ozzyl-billing-2026-11-07T00-31-40.237Z-5be3e13c.pgc.gcm` uploaded to private R2, independently downloaded/checksummed and restored PASS. Encrypted SHA256 `69e36f41263a3d4d9cdc359158c69e6cae95b3a24be431cb33a98be8638bdbf2`.
2. Disposable restored-production-copy candidate preflight applied migrator **twice**, **17 financial baseline metrics unchanged**, **20 forced-RLS tables**, least-privileged app role and two-tenant isolation PASS; original 10 invoices unchanged. Production DB untouched during preflight.
3. Before rollout private media encrypted R2 archive SHA256 `ff4966be2c4628bed84bd85261ca14ed823d65a3ca5a9b93283ff0ed52e68826`, remote checksum and isolated restore PASS, **0 real objects and 0 metadata references**. This does not certify future nonempty media recovery.
4. Previous running image `sha256:3582d01d75d78269c632961e432ab3d045dd6e3404b69b4b96df3d102bfc33b9` retained as `ozzyl-billing:rollback-pre-a512738-20261107`. New clean committed source built as `ozzyl-billing:release-a512738-20261107` (new image `sha256:8565555a6acaf310550fcc20386c1bb4076ef3afa8a71027d4b17a6e98d16c9a`).
5. Non-force GitHub `main` push and local `main` fast-forward to `a512738` PASS. Retagged new image `ozzyl-billing:public` and ran app-only Compose recreate **without** DB migration/PostgreSQL/Tunnel recreation.
6. Live postdeploy app+Postgres Healthy, Cloudflare Tunnel running; compiled image contains refund guard, tax-on-credit guard, `TAX_SNAPSHOT_OVERFLOW` and `READ ONLY` token. Local homepage, public config, readiness 200; tenant Customer/Orders without auth 401; public Cloudflare HTTPS homepage, readiness and config each 200.
7. Live read-only PostgreSQL: **10 historical invoices, 0 tracked invoices, 20 migration ledger entries, 20 forced-RLS tables**.
8. Postdeploy R2 DB archive `ozzyl-billing-2026-11-07T00-35-42.723Z-7c0e861f.pgc.gcm` checksum/restored copy PASS (SHA `109c9348513765aadcfd6c635bc1b52d131db3f13de6e238c523303883b267e8`). Migrator run twice against isolated restored copy with **17 invariant fingerprints unchanged**, 20 RLS, two-tenant app role and Expense integrity PASS. Postdeploy media archive SHA `18f2e6890065537a698ab86f1bdb7189b316d15314ef9a6d89e0c943a60b7abe`, zero-object remote checksum and restore PASS.

## Still open (do not claim 100% completion)

- F3 **partial**: deterministic entire HTTP report response under concurrent post/void/payment/refund event interleavings and production representative latency not certified. Helper-level concurrent snapshot is verified.
- F5 database-level cross-row financial reconciliation/alternate writer boundaries; F6 slow-lock/pool contention and unknown-commit retries; F7 complete cross-module money precision; F8 broader control-plane privileges; F9 complete module restructuring and stale ERD/documentation; F2 PITR/RTO/recovery for nonempty real media.
- Dedicated tracked-order **paid** refunds/returns and tax-on-credit order posting remain unsupported and fail closed. Generic Retail refund must never be used to bypass the reservation model.
- Real authenticated merchant and physical printer/scanner end-to-end acceptance remains pending; no synthetic production sale was written merely to create evidence.
- No automatic bank/provider reversal or fully integrated settlement/General Ledger is implied. No Hono, worker, queue, second ledger or schema added.

**Verdict:** The scoped F3/F7/F9 + Customer history app release is **DEPLOYED AND RECOVERY-VERIFIED**. Entire SaaS backlog remains partially open as listed.
