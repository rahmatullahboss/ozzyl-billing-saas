# Ozzyl Billing — F4 Recorded Net Cashflow Production Release

**Date:** 2026-11-07 (Asia/Dhaka). **Runtime code:** `f174891`. **Live:** https://billing.ozzyl.com (Fastify, React/Vite, PostgreSQL 18, Cloudflare Tunnel). This release does **not** add a ledger, a payment-provider integration or a migration.

## What was shipped

The earlier F4 candidate `f90378a` contained useful recorded payment/refund/net concepts, but the current `a512738` runtime already queried both payment-received-date collections and refund-recorded-date outflows inside one read-only PostgreSQL `REPEATABLE READ` report. Instead of cherry-picking redundant old queries, `f174891` adds the additive `recordedFlow` response and a compact Owner report UI that reuses the same query results, preserves all existing fields and checks aggregate equality/precision with BigInt. A negative net on a refund-only day is intentional. Recorded refunds are **not** bank/mobile provider reversals, balances or profit. Owner/tenant authorization is unchanged. See [integration review 66](66-20261107-F4-CASHFLOW-INTEGRATION-BRANCH-CLEANUP-BN.md).

## Exact-source QA and immutable release

- Latest source on `main`/GitHub: `f174891`, fast-forward integration from updated `a82e46f`; old visual-evidence files from other agents were not staged or reset.
- Disposable PostgreSQL release runner: **106 PASS, 0 FAIL, 4 independent environment-gated SKIP**, migration replay twice PASS, isolated 22-table snapshot restore/17 QA forced-RLS checks PASS. The four default SKIPs are deliberate opt-in tests, **not** counted as PASS.
- F4 pure amount tests **3 PASS**; production-style integrated refund endpoint tests cover same-day and cross-date recorded refund, preserved original inflow and negative net. Owner report returns no additional DB query.
- Chrome browser suite **5/5 PASS**, including rendered recorded refund `৳100.00` and net `৳50.00` in the owner report after a refund; catalog, customer, staff and delivery checks remain PASS.
- Dedicated media R02 **4 PASS**, audit R06 **3 PASS**, QA-only tax R09 **1 PASS**; operations **18 PASS**; TypeScript/Vite/API build PASS; production dependency audit zero high-level findings. Vite bundle size warning persists at 622.66 kB.
- At release, shared `/data` had about **110 GiB free**, meeting the host's 20 GiB AND 5% deployment gate. No automatic cleanup or shared project deletion.

## Before-deploy R2 and restored production copy

- `2026-11-07T01:18:00.120Z` AES-GCM encrypted R2 archive `ozzyl-billing-2026-11-07T01-18-00.120Z-621a1bc5.pgc.gcm`, 190899 bytes: private R2 checksum MATCH, PostgreSQL RESTORE PASS and MEDIA RESTORE PASS (**0 live media objects / 0 metadata references**).
- Independent disposable PostgreSQL production-copy preflight: migrations attempted twice PASS, **17 financial fingerprints unchanged**, 20 FORCE-RLS, app least privilege, two-tenant isolation and Expense accounting PASS, 11 production invoices preserved. Encrypted archive SHA-256 `d353fa5458bd9953f621b5ccda0da17ec317387f174b6c4d050b04391709d44e`. No live database mutation in preflight.

## App-only production rollout

1. Preserved prior live application image `sha256:8565555a6acaf310550fcc20386c1bb4076ef3afa8a71027d4b17a6e98d16c9a` with tag `ozzyl-billing:rollback-pre-f174891-20261107`.
2. Built exact F4 source in clean Docker context as `ozzyl-billing:release-f174891-20261107`, image ID `sha256:6561979c241f9769e4203aa3f1ed648ce0a03037fb835e0a4663c6ab1e33cc1c`. The build copies only app source, shared contracts and SQL; excludes docs/visual-evidence.
3. Tagged `ozzyl-billing:public` and recreated **only** Compose `app` using `--no-deps --no-build --force-recreate`. Live PostgreSQL and Cloudflare tunnel containers were NOT recreated. No live SQL migration was run or required.
4. New running app image ID matches `6561979c`, Docker health status **healthy**, server bundle contains the `recordedFlow` response. Local `/api/ready` returned `{"ok":true}`; public-config signup available, 15 trial days; HTTPS `/api/ready` HTTP 200. Unauthorized Owner reports HTTP 401. Read-only live PostgreSQL: **20 migration entries, 11 invoices, 20 forced-RLS tables**.

## After-deploy recovery verification

- `2026-11-07T01:21:03.839Z` encrypted production R2 DB+media archive `ozzyl-billing-2026-11-07T01-21-03.839Z-a1491e91.pgc.gcm`, 190899 bytes. Download checksum MATCH; independent PostgreSQL RESTORE PASS; media RESTORE PASS (0 actual objects / 0 active metadata references).
- Restored-production-copy recheck passed twice: 17 baseline financial fingerprints unchanged, 20 FORCE-RLS, app least privilege, tenant probes, Expense integrity, 11 original invoices unchanged. Archive SHA-256 `5ab0c7412116f51949e939814e9b82f8d12329708783dc0455cb12243e3d80a0`. Production database was not changed by this check.
- After another agent merged the additive test-only F5 integrity gate at `a4fa5ac`, the same postrelease archive was independently rechecked from newer `main`: **7 finance/stock reconciliation checks, all zero mismatches**, alongside the same 17 fingerprints and 20 RLS checks. This does not assert full F5 closure or an additional runtime deploy.

## Cleanup and explicit remaining work

- The older F4 branch `fix/ozzyl-f4-cashflow-20261106` is **superseded** by the merged main implementation; deliberately **do not** re-merge `f90378a`, because its duplicate read path conflicts with current snapshot/query architecture.
- Prior unmerged branches include historical QA/review, patch-id-equivalent feature commits, paused Hono and unfinished MFA. Their checked-out worktrees and other agents' modified/untracked visual artifacts are preserved. No force reset, deletion, Docker prune or backup removal was performed. A branch appearing in `git branch --no-merged` does not imply that its behavior is missing from main.
- **Not fully production-certified:** authenticated real-merchant financial UAT, real POS58/POS80/USB/Bluetooth printer and scanner, nonempty real product-media + metadata joined restore, PITR/RTO, full F3 HTTP concurrency and F5/F6/F7/F8/F9 hardening. Tracked-order paid returns/refunds and tax-on-credit remain intentionally blocked, not silently implemented.

**Verdict:** Scoped F4 recorded flow is **MERGED, DEPLOYED and R2-RESTORE-VERIFIED**. It is *not* a certification that every branch, physical UAT or future feature has been completed.
