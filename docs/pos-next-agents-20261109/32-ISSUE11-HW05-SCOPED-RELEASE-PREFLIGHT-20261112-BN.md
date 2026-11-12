# Issue #11 — HW05 Scoped Web-Only Release Preflight

**তারিখ:** ১২ নভেম্বর ২০২৬ (Asia/Dhaka)
**Ownership:** A00, production release integration
**Scope:** Independent, read-only, fail-closed inspection of a **prebuilt** web-only candidate. This is **not** deployment authorization.

## Why the normal main deployment is inappropriate

The running G11Coupon release has 60 applied canonical PostgreSQL migrations. The newly merged HW05 scanner diagnostic change is only a single browser component plus translation/test assets; unrelated source work in newer `main` includes **candidate migration 065 and G11 coupon financial workflow**. Building or deploying the moving `main` can therefore add unreviewed or pending financial changes. The specific isolated candidate was built from the running G11Coupon checkout, not from all future main commits.

The historical Auth064 `a00-064-release-readiness-readonly.mjs` also assumes the old `/data/pos/ozzyl-billing-release-auth064-20261112` checkout. It correctly fails closed when the actual live checkout is `/data/pos/ozzyl-billing-release-g11coupon-20261112`. **Never edit the old gate just to make it pass.** A scoped, read-only check provides a precise status for the web-only hotfix.

## Exact immutable candidate identity

| Evidence | Fixed identity |
|---|---|
| Git source / hotfix SHA | `33e47e0b2b80e6e769c1738569e2840a0394d72f` |
| G11Coupon live source parent | `df4f2ae26f8b743da01e421365a6b513a23cbb54` |
| Candidate Docker tag | `ozzyl-billing:qa-issue11-hw05-33e47e0` |
| Candidate Docker image ID | `sha256:9f77fa2f79792281b1479328d0d2d49fdc4f9081f0af40b111940099c276e490` |
| Observed running Docker image ID | `sha256:6915c04a21a3cb30ad103c860b197a9d25cb959cb8ba12d83b677be82dc4e89a` |
| Both compiled Fastify backend SHA-256 | `3040d167ed1feaa3fb62dc09ecc6f5f229884fba1603034dcfefdf1d18460c0e` |

Expected Git diff contains only `web/retail/HardwareSelfTest.tsx`, `web/i18n.tsx`, the test-only `web/__qa__/hardware-self-test-harness.tsx`, the browser test and the source evidence document (31). No SQL, server, payment, actor, supplier, stock or migration file differs between the running checkout and this candidate.

## Read-only, fail-closed status tool

Run from an isolated current QA checkout (with local npm dependencies installed):

```sh
node scripts/a00-issue11-hw05-hotfix-preflight-readonly.mjs
```

The script:
1. Confirms exact parent SHA and a strict allowlist of candidate changed paths; changing a SQL/backend file fails.
2. Confirms the candidate Docker immutable image ID and OCI revision label match exact hotfix SHA.
3. Confirms running Docker image ID, source checkout, source SHA and health. Any concurrent production release **invalidates** this inspection instead of being overwritten.
4. Hashes the **candidate** backend in an ephemeral Docker container with `--rm --network none --read-only`, and compares it against the **running** backend; both must match the independently recorded SHA-256.
5. Queries only the canonical, read-only production PostgreSQL migration inspector from an **isolated QA checkout**, not the live checkout (which intentionally lacks dev dependency `tsx`); requires all 60 migrations with matched prefix and zero unknown/pending/checksum mismatch.
6. Reads the paired encrypted R2 PostgreSQL + private media backup **marker log only**, not actual backup objects. Fresh marker is **not** a new exact-source independent recovery certificate.
7. Checks only whether the designated signed merchant-UAT directory exists; existence alone is not a witness or signature.

It always returns `HOLD_RELEASE_NOT_AUTHORIZED` and **exit code 2**, with `productionGo:false`, `productionChanged:false`, `dockerRestarted:false` and `realFundsMoved:false`. It cannot mark human approvals, independent actual archive recovery, hardware evidence or image promotion PASS. No production SQL writes, `wrangler` R2 PUT/DELETE, secrets retrieval or Docker application restart.

## Observed gate result — 12 Nov 2026

- Exact source scope: **PASS**.
- Candidate image ID and revision label: **PASS**.
- Running G11Coupon app image/checkout: **PASS**, healthy.
- Compiled backend identity: **PASS**, both SHA-256 identical.
- Live 60/60 migration ledger: **PASS**, zero pending/mismatch.
- Paired encrypted DB + media backup marker: **FRESH**, latest `2026-11-12T03:25:01.132Z` (read-only timestamp).
- Candidate-independent encrypted R2 DB + private-media **recovery certificate:** **MISSING / NOT APPROVED**.
- Signed release/rollback window: **MISSING / NOT APPROVED**.
- Signed Issue #11 hardware/merchant UAT directory: **NOT PRESENT**. Historical 039-era artifacts cannot be silently used for the current-source 14-case contract.
- Actual scanner, POS58/POS80 cutter and cash drawer witness: **PENDING**.

This is a release **HOLD**, not evidence of a billing defect. The candidate image has not been promoted or deployed; the running healthy image remains untouched.

## Local QA

- `node --test tests/a00-issue11-hw05-hotfix-preflight.test.mjs`: **9/9 PASS**, including forged parent/scope, image ID/revision, concurrent runtime change, backend SHA mismatch, ledger gap/checksum, stale backup and fake/absent UAT.
- `npm run test:ops`: **18/18 PASS**.
- Earlier exact-hotfix test evidence: scanner Chromium **2/2 PASS**, barcode/ESC-POS unit **11/11 PASS**, TypeScript and app build PASS.
- Initial preflight implementation incorrectly rejected a 64-hex backend SHA as 40-hex and attempted to import `tsx` from the minimal running Docker release source checkout. Both were corrected in the **preflight**, with no production changes. Final gate has no spurious backend/migration blockers.

## Release / rollback handoff

A00 must confirm a fresh independent **encrypted R2 DB + paired private-media restore** with **exact candidate source SHA**, preserve the running image by immutable digest, inspect live-only security and financial gates, obtain a signed release/rollback window and independent hardware witness rules, and ensure no other agent has changed the live image before any promotion.

If authorized, deploy **only** the exact already-built candidate image—not moving `main` or 065 financial source—using non-destructive app-only rollout with no migration. Verify the running image digest, `/api/ready`, login/tenant boundaries, an actual scanner in the updated self-test, and deterministic rollback to the previously recorded running image if failed. Never force-update the public tag from this script.

**Issue #11 remains OPEN.** The owner has already confirmed a printed PDF barcode scans physically; this remains a valid limited subflow, not a full HW05/physical printer or cash witness sign-off.
