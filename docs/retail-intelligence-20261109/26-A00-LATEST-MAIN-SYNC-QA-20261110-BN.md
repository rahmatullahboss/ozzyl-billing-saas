# A00 — Latest-Main RI-02/RI-03 Safe Integration & Independent QA
Date: 2026-11-10 (Asia/Dhaka).

## Provenance and merge decision
- First verified main at integration: `32892053065347872641549ddc9a68df629022c8`. A subsequent latest-main cron-only update at `52a31637ff9aed4b4974c60ca84c8d6ada86f81d` was independently merged into the feature branch without conflicts; new 9/9 backup-cron contract tests PASS, with no 039 financial runtime/SQL changed.
- Previous RI approved dev integration candidate `c35b45c8f971fdebce871c0d59b6e3a903655106` had **diverged** from newer main (ahead 25, behind 21 at comparison time). Never overwrite newer main financial or supplier routes using old whole-tree merge.
- A00 created `integration/a00-ri02-ri03-main-sync-20261110` **from current main**, restored **only** approved additive RI-02 and RI-03 module files, test files and UI, then wired only required new routes/Owner panels into current `src/app.ts`, `web/main.tsx`, `web/CustomerManagement.tsx`. Product save/customer mutation refresh paths maintained. Latest main `src/retail/purchase-routes.ts`, supplier allocation helper, SQL 001–039, cash payout and backend financial code **not changed or rolled back**.
- RI-02 original implementation `12ec00c11d423f59696248b2bd7ded1a4cbb6a49`; RI-03 `e09528e9deb68d57896acf3cefae91e1f0d5ac24`. A00 bug fix for negative reserved stock remains: classify as `UNKNOWN` and show no reorder rather than crashing entire report.
- A00 retains Owner-only API, tenant-scoped `READ ONLY REPEATABLE READ`, explicit active membership recheck, exact quantity and amount accounting, no media/cash/stock writes from intelligence panels.

## A00 independent test matrix on main-derived worktree
- Full native discovery: **85 unique test files, 355 executed cases** = **348 PASS / 0 FAIL / 7 environment-gated SKIP**, in 11 isolated PostgreSQL18 batches, all cleanups PASS.
- Full Playwright browser discovery: **45 unique spec files, 82 case outcomes** = **81 PASS / 0 FAIL / 1 intentional SKIP**, in 9 isolated batches, all cleanups PASS. RI-02 component-harness test belongs to own `ri02-chrome` Vite config; already separately **1/1 PASS**. The ordinary browser suite deliberately skips that spec rather than hitting an incompatible server.
- PostgreSQL18 migration manifest `001–039`: 35 clean applied, then 0 applied/35 replay skipped; 35 SHA-256 ledger entries; restricted executor grants and FORCE RLS checked. Every disposable batch removes its own DB and executor LOGIN.
- Combined focused RI-02/RI-03: **24/24 PASS** (including A00 Customer Intelligence real database integrity and RLS test); RI-02 separate PostgreSQL18 integration **1/1 PASS**; TypeScript `npm run typecheck` PASS; Fastify + Vite `npm run build` PASS.
- Fresh encrypted production DB backup `ozzyl-billing-2026-11-10T04-54-37.275Z-a395654f.pgc.gcm` inspected using the latest-main RI worktree `scripts/verify-production-copy-preflight.mjs` in an isolated restore: **PASS**, 20 historical metrics, 23 FORCE RLS tables, two-shop isolation, 7 finance consistency checks, 12 invoices, `productionDatabaseMutated=false`. Private media backup/independent restore was certified in prior A00 run; this specific database preflight reports `mediaObjectBytesCertified=false`, so do not falsely attribute media certification to the DB-only command.

## Live status (read-only)
- Docker production PostgreSQL: **27** applied migration entries; last `031_label_print_preferences.sql`, no `032–039` live.
- `ozzyl_cash_refund_executor` role **does not exist live**; protected executor secret/URL not provisioned. Cash payout confirmation must remain fail-closed.
- Hardware merchant UAT GitHub Issue `#11` remains **OPEN**; actual POS58/POS80/38mm barcode label/scanner/cash-drawer human witness and physical count reconciliation not supplied.
- Previous A00 strict release-readiness script is pinned to an old specific worktree directory and refused to run on this new folder. A00 did **not bypass** its path guard or claim a PASS; used explicit read-only live ledger query and isolated production-copy preflight instead.

## Release call
**FEATURE-SOFTWARE QA: ACCEPTED for a new development integration branch. MAIN MERGE / LIVE MIGRATION / PRODUCTION DEPLOYMENT: HOLD.** Before release, A00 must re-verify latest `main`, complete actual witnessed hardware tests, safely apply `032–039` after signed recovery approval, provision isolated restricted cash executor identity/secret, then final release smoke checks. No synthetic hardware fixture may be labelled real UAT.
