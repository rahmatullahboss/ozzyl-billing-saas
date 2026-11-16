# MUS-FINAL — A00 integration handoff (2026-11-16)

## Authority and source
- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Target: `task/mus-final-canonical-integration-20261116`; **DO NOT MERGE main / DO NOT DEPLOY**.
- Current canonical starting main: `58977612f274a9f42e10a4d84e90714545a99ad2`.
- Reviewed MUS source: draft PR #45 at `1bfe5f7dea3145414c5da541d3a6040fab3751e4`, PR #42 at `455dc79dd9617e412b33984ebae9fd816eb7a1c1`, PR #43 at `5f0566b34bbf72fef084b1712bb44573200e50d4`.
- The source candidate was merged **non-force into the isolated task worktree** without conflicts. The five pure-module PRs #55–57 and #60–61 were already on main and were not rebuilt or individually re-applied.
- Candidate includes selling-unit catalog/retail-wholesale prices and barcode, nested conversions, canonical bill/credit/return, immutable invoice snapshots, physical pack and bundle adapters, EAN13 scale, supplier GRN, pharmacy custody migrations, Web/Capacitor UI, and tests.
- Historical SQL 001–086 was not intentionally rewritten. Candidate's A00-numbered 087–094 SQL is **proposal only**, not applied or certified against production; independent Electronics candidate namespace must first be reconciled.

## Fresh same-tree validation
- `npm ci --no-audit --no-fund`: PASS.
- `npm run typecheck`: PASS.
- Targeted MUS, stock, pack, bundle, EAN13, scanner test batch: **91 PASS / 0 FAIL / 0 SKIP**.
- Migration contract, A00 held unit, selected-unit scanner and presentation batch: **50 PASS / 0 FAIL / 0 SKIP**.
- Independent browser MUS-02B desktop/390px mobile HID/receipt/label harness: **2 PASS / 0 FAIL / 0 SKIP**.
- `npm run build`: PASS (pre-existing bundle-size and third-party annotation warnings).
- `npx cap sync android`: PASS; `npm run mobile:android:release:preflight`: PASS (package checks only).
- Additional discount, coupon, migration, historical print, return and stock regressions: **55 PASS / 1 FAIL / 3 SKIP**. The sole fail is `tests/stock.test.ts` because local test DB `127.0.0.1:55492` was unavailable (`ECONNREFUSED`), **not a code assertion failure**. Three skips require dedicated isolated DBs.

## Uncertified acceptance / HOLD
- A disposable PostgreSQL 18 container, bound only to loopback port 55499, was started and removed after verification planning. The migration command was **blocked by the execution safety check**, so **0 fresh PG18 migration runs** and **0 new PG18 RLS/concurrency/stock-conservation acceptance proofs** are claimed for this combined tree.
- Gradle `:app:testDebugUnitTest :app:assembleDebug --offline` **FAIL/ENVIRONMENT**: this checkout has no configured Android SDK (`ANDROID_HOME`/`sdk.dir`). Capacitor preflight and sync do not replace a native build or hardware QA.
- Browser's authenticated Fastify+PG end-to-end scenario was **not** rerun; only the isolated browser fixture passed. Device camera/keyboard scanner, 203-DPI thermal printer, scale, actual merchant Android UAT remain external.
- Pharmacy real dispensing remains OFF pending formal authorized operator/DGDA and batch disposal/returns/hardware certification. Do not enable from this task.
- Bundle + coupon/manual discount/loyalty combinations are intentionally fail-closed by the existing canonical `/bills` handler (`BUNDLE_PRICE_COMBINATION_PENDING`). Selected-unit loyalty pricing also fails closed (`SELLING_UNIT_LOYALTY_CONFLICT`). Do not state full combination parity without design review and finance PG proofs.
- A00 must own shared route and version reservation; 087–094 collide with any as-yet-unmerged Electronics proposals occupying the same numbers. Never renumber already deployed SQL.
- A00 needs fresh disposable PG18 forward/replay with populated older data, least-privilege/tenant RLS, cross-shop, concurrent last-stock checkout, tracked partial returns and cancellation, posted historical snapshots, discount/commission/credit parity, exact browser+native QA, and independent reviewer signoff before any runtime activation.

## Final disposition
**INTEGRATION CANDIDATE / RELEASE HOLD**. This task must not modify canonical main, enable MUS/pharmacy flags, apply SQL to live database, deploy or claim production readiness. The upstream draft PRs remain historical sources; A00 should review the exact task-branch merge commit and either approve its source with further QA or request a narrowly scoped correction.
