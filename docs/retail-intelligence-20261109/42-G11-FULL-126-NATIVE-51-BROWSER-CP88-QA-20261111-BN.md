# G11 — Final 126 Native / 51 Browser / CP88 R2 Restored-Copy QA (2026-11-11)

**Release decision: Local integration QA PASS; PRODUCTION RELEASE HOLD.**
This is QA evidence for Draft PR #14, not permission to merge or deploy.

## Exact source and GitHub lineage
- **Exact source fully tested:** `a4e13e67677996d49da181ceacb84115e276427d`.
- Integration PR: `integration/g11-main055-dealer-secure-058-20261111` → `main`, PR #14 Draft.
- Safe merge parent: `457d1dc4cf12e7a651cef2551956fc27fb694ea1`. In `2028e7bd4ef8e93cc2de482765948b79ec5bc766` main's latest Android/Native scanner, dark operation/modal polish and CP88 paired-media integrity source were preserved. The **only source conflict** `scripts/verify-production-copy-preflight.mjs` was reconciled to preserve **both** CP88 media-reference digest/restore and G11 Dealer ACL/RLS validation. R2 wrapper accepted the CP88 canonical verified restored-copy receipt.
- The source difference `2028e7bd` → `a4e13e6` is one **test-only** correction to `tests/cp88-current-main-namespace.test.mjs`: pinned original 051-migration prefix plus newly appended 056–058. No runtime source, schema SQL, finance logic or UI changed by this final correction.

## QA execution & exact results
- Every Native and Browser batch used its own randomly named, loopback-only **PostgreSQL 18 Docker** database. Native QA Node ran in the database container's isolated network namespace and had a disposable Mailpit SMTP/inbox instance for required staff/stock mail tests. Disposable databases, app executor roles, Node and Mailpit containers removed after every batch. No production database or production media write.
- **126 native test files: 576 PASS / 0 FAIL / 8 SKIP.** All 13 non-overlapping file batches on `a4e13e6` finished green.
- **51 browser specs: 87 PASS / 0 FAIL / 2 SKIP.** All 11 non-overlapping browser batches on `a4e13e6` finished green, including the newly introduced `zzz-dark-mode-all-pages`, `zzzz-dark-modal-qa` and `zzzz-dark-polish-last-mile` specs.
- The two intentionally skipped RI-02/RI-07 browser specs are covered by separate 390px Chromium component harness tests, **2 PASS / 0 FAIL**, on the same local source. They are not counted as PASS in the batch totals.
- **17/17** Dark Billing Counter contrast samples PASS.
- `npm ci --ignore-scripts --no-audit --no-fund` synchronized local QA `node_modules` with the newer main's Capacitor package lock. Initial TypeScript missing-`@capacitor/core` error was a stale local dependency issue; full exact-source `npm run build` now **PASS** including TypeScript, Vite, esbuild API. Existing non-blocking Vite large chunk warning remains.
- Test-only pinned-manifest CP88 regression initially failed because the latest combined source has 54 migrations rather than ancestor 51; test was corrected to enforce **original 051-file immutable prefix + 056/057/058 suffix**, and full 126-file native suite rerun green. No migration was modified to satisfy this test.
- Zero code-test failures remain in fully run isolated suites. Native 8 and browser 2 intentional skips are disclosed, not included as passes.

## Actual encrypted production backup: database and private media evidence
- **On exact `a4e13e6`: `G11_MAIN055_058_PRODCOPY_R2_REHEARSAL_PASS`**.
- Verified 2026-11-11 R2 encrypted DB archive, SHA-256 `35e32cf2dfaf34dfa734402534260d55069a49f32cb0ff02005d0679fe1c360e`, downloaded read-only. Restored in disposable PostgreSQL18, candidate migrations upgraded/replayed twice. Temporary encrypted archive removed before reporting PASS.
- 20 original historical financial/stock/customer fingerprints retained, 12 original invoices, 23 original FORCE RLS plus four RI05/RI07 FORCE RLS and thirteen Dealer FORCE RLS, ordinary POS restricted app privileges, two-tenant isolation and finance/expense balance integrity PASS.
- **All 30 Dealer/Manual-SaaS Finance tables** denied raw table/column privileges for ordinary `ozzyl_app`. **13/13 shop-scoped Dealer relations FORCE RLS** and separate no-login Platform role. Restricted identity cannot read ordinary POS money, login session records or password hashes; 058 verified-user row lock accessible only to the Platform group. On isolated PG18 actual Dealer register → approve → member read → foreign tenant denied → suspend → revoked denied / Fastify API tests PASS (previous focused DB evidence, unchanged runtime).
- CP88 independent paired DB+private-media log marker current at `2026-11-11T03:25:01.845Z`, 1 media object and 1 active DB reference. The **exact G11 restored-copy test rechecked DB product-media reference parity but did NOT re-download and SHA-256 verify media object bytes**. Do not misrepresent it as a fresh end-to-end media byte restore in this same run.
- **productionDatabaseMutated=false**, no customer/shop accounts modified.

## Read-only live production ledger
- `READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS` from the running `ozzyl-billing-postgres-1`: **35/35 immutable recorded through `039_supplier_paid_return_receivables.sql`**, no unknown or checksum mismatch.
- Manifest 54 files; **19 future migrations 040–058 remain unapplied live**. No production schema/payout/marketing/commission/Dealer login created or enabled by PR #14.

## Explicit release blockers
1. [Merchant Hardware UAT Issue #11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11) is still **open**: real POS58/POS80 printer + cutter, 38 mm Code128/QR label, scanner (camera/HID) and cash-drawer acceptance. Chromium mock tests do not count as physical UAT.
2. Release engineering must review the global Platform role grants and 056 app ACL, with a safe **single approved window** to advance the live 35-migration ledger through 040–058. The existing 040–055 Developer features temporarily have ordinary app grants until 056; therefore do not run partial cutover with public Dealer routes enabled.
3. No server-only production Dealer credential/feature activation until independent authorization and business-policy review; public Dealer intake, external financial settlement and marketing sender stay OFF.
4. Require final release owner GO, current-main changed-file review, verified DB+media restore/failback evidence at cutover and post-deploy Owner/Cashier/tenant smoke. Draft PR must remain Draft until these gates pass.

**Decision:** Full local software QA at `a4e13e6` is green. **Do not merge or deploy to production yet.**