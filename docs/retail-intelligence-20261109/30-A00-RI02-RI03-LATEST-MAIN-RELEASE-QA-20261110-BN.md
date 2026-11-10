# A00 — RI-02 + RI-03 Current-Main Integration & Independent Release QA

Date: 2026-11-10 (Asia/Dhaka)
Repo: `rahmatullahboss/ozzyl-billing-saas`
**Exact independently tested integration SHA:** `5cfe2be9b3bc1d8754715a0841ce2adaf0292d74`
**Source main base:** `ab48c70954a58d86dd343c2db97991a5598e2b59`
**Reviewed imported source:** `integration/a00-ri02-ri03-main-sync-20261110`
**New branch:** `integration/g11-m0-ri03-latest-main-20261110`

## 1. Scope and source audit

A00 merged the previously independently tested, additive RI-02 Product Intelligence and RI-03 Customer Intelligence candidate into the **current** GitHub main-derived isolated worktree. Git merge **no conflicts**. The latest POS walk-in header/settings and barcode changes in main remained intact.

Changed source paths are only Owner read-only intelligence services/routes, contracts, UI navigation/panels, and related independent test harnesses/docs. No `sql/` file, `src/migrate.ts`, `src/retail/purchase-routes.ts`, `src/retail/cash-refund-*`, `src/retail/order-*`, `src/db.ts` or financial/stock posting logic was changed.

- RI-03: Owner-only customer lifetime cohorts (repeat/one-time/top/zero-purchase); explicit customer_id join; no phone matching inference; returns/refunds netted once; 30/60/90-day Asia/Dhaka views; archived/history flags; data completeness warnings; exact numeric monetary aggregation.
- RI-02: Owner-only item velocity, fast/slow/unsold/zero-sales, reserved-aware available stock, 30/60/90 days, no unsafe reorder when unit/cost history unknown; returns handled explicitly.
- Both use active membership recheck inside tenant-scoped READ ONLY REPEATABLE READ, OWNER role, pagination bounds, and no writes/marketing sending. Marketing Consent RI-07 and coupon redemption are **not** included or activated.

## 2. Independently rerun on the exact combined SHA

Verified with the existing `scripts/qa-a00-ri-batch.mjs`, using the guarded local PostgreSQL 18 source on `127.0.0.1:55492`, `flock` for shared heavy QA, random scoped disposable databases, migrations and executor roles removed in every batch.

| Gate | Files/Batches | PASS | FAIL | SKIP |
|---|---:|---:|---:|---:|
| Full native test discovery | 88 files / 11 isolated batches | **366** | **0** | **7** |
| Full Playwright browser | 46 specs / 10 isolated batches | **83** | **0** | **1** |
| RI-02 standalone Chrome harness | 1 additional run | **1** | **0** | **0** |
| Focused combined RI-02/RI-03 native | 5 files | **24** | **0** | **0** |
| RI-03 real PostgreSQL integration | 1 file | **1** | **0** | **0** |
| RI-02/RI-03 pure and owner route tests | 4 files | **23** | **0** | **0** |

Each 11 Native and 10 Browser QA batch independently performed 35 clean migration apply + 35 immutable replay skip with executor rights/SQL SHA checks, all disposable databases/roles dropped. Actual test output is retained in local untracked `docs/retail-intelligence-20261109/a00-ri-batches/`, not bulk-committed to Git (no customer secrets).

**Original seven Native SKIPs remain seven**; they are opt-in suites. Independently rerun:
- R10 specialized nested R06 audit, R02 private-media image and R09 tax: nested **3/3 + 5/5 + 11/11** PASS;
- R10 Chrome: **3/3** PASS;
- dedicated weighted stock native **14/14** and browser **1/1** PASS.
- Browser's one intentional RI-02 standalone harness SKIP separately ran via `node node_modules/@playwright/test/cli.js test --config browser-tests/ri02-product-intelligence.config.ts` and **1/1 PASS**.
- These supplementary executions are not secretly added to the counted original full suite.

`npm run typecheck` **PASS**; `npm run build` **PASS** (existing Vite >500 KB bundle advisory, not a failure).

## 3. Release boundaries

- No new SQL migration or Cloudflare config; live 039 DB schema can remain unchanged.
- The prior A00 26-* report described production as 27 migrations and no cash executor. That is a **historical pre-039 snapshot**, superseded by actual 039 rollout documents; do not treat it as current live deployment status.
- Still requires GitHub latest-main fast-forward reconciliation, fresh encrypted PostgreSQL+private-media R2 backup/independent restore, versioned Docker image, isolated app-only update and postdeploy Owner/Cashier/tenant guard checks. No actual customer outbound marketing or coupon sending.
- Hardware scanner/printer/cash drawer UAT belongs to user and is separate Issue #11; software deployments must not label hardware as tested.

**Current status at document authorship:** CURRENT-MAIN RI-02/RI-03 SOFTWARE INTEGRATION QA ACCEPTED. No main merge or production deployment claimed by this report until observed separately.
