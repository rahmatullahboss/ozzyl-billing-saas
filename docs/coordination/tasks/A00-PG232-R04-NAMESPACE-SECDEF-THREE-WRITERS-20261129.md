# A00 — Local R04 PostgreSQL 18 isolation and authenticated SQL writer boundaries

**Date:** 2026-11-29. **Repository:** `rahmatullahboss/ozzyl-billing-saas`. **Reviewed base Main:** `ad7396a74a8a69b2ae6413d8ca354ba2cbe21f99`.

## Why this change is required

The previous original R04 authenticated analytics test passed once on a hand-created PostgreSQL 18 QA service, but its new repeatable runner could not bind host port `127.0.0.1:55492` reliably. The original test deliberately requires that exact loopback endpoint and exact `ozzyl_owner`/`ozzyl_app` login names; changing its port/role guard or targeting Production is forbidden.

Only test-owned files are changed. No `src/`, registered 87 SQL, pinned forward 145, `src/migration-manifest.ts`, `web/`, `android/`, Docker Production config or live money/stock data was edited.

## R04 fixture root cause and durable correction

`scripts/a00-r04-analytics-local-pg18-qa.mjs` now creates two uniquely labeled disposable Docker containers using cached local `postgres:18` and `node:22-bookworm-slim`, with **no host port publication and `--network none`** on PostgreSQL. The Node container shares only the PostgreSQL container's isolated network namespace. PostgreSQL listens on **127.0.0.1:55492 from the original test's perspective**; there is no dependence on a host 55492 bind or host TIME_WAIT state.

The runner checks exact source SHA, required local QA opt-in, no inherited database URLs or GitHub Actions; waits for real PG18 final startup after PostgreSQL's temporary init-server restart; creates the NOSUPERUSER/NOBYPASSRLS `ozzyl_app` login; binds the source tree and existing POS worktree shared `node_modules` read-only; and runs the **unchanged original** `tests/retail-analytics.test.ts` using the original role and port guard. It checks one real PASS, zero failures and zero skips, then deletes only its own labeled containers. Host network isolation also prevents an accidental access to production, live R2 or outside services.

Run:
```sh
NODE_ENV=test A00_R04_LOCAL_PG18=YES node scripts/a00-r04-analytics-local-pg18-qa.mjs
```

**Two consecutive exact-source runs: 1/1 PASS each, `nodeRemoved:true`, `postgresRemoved:true`, `hostPortsPublished:false`, `productionModified:false`.** Original Fastify owner/cashier/unauthenticated/cross-shop behavior, historical prices, dates, current/verified valuation and actual restricted SQL RLS were executed. Source SHA at run: `ad7396a7...`. Container images were cached; no external image pull or CI runner was used.

## Three effective approved-writer PostgreSQL cross-tenant denials

Added a targeted negative extension to the disposable **232-review-only** SQL catalog harness `scripts/a2-independent-sql-232-pg18-qa.mjs`. Beyond the previously passed direct `ozzyl_app` table INSERT/role-switch denials, a **genuine `session_user=ozzyl_app` PostgreSQL LOGIN** with `app.shop_id=A` now invokes each actual final `SECURITY DEFINER` writer with `p_shop=B`:

- `g16_restore_original_full_tracked_return` (sealed/loose full return successor);
- `g16_serial_nonstock_disposition` (Nonstock receipt disposition successor);
- `g16_restore_nonstock_tracked_serial` (joint Nonstock salvage successor).

Each actual call rejects with SQLSTATE **42501 / `PRINCIPAL_DENIED`**, before any stock/finance mutation; each is isolated by a SAVEPOINT and rolled back. The source-owned SQL catalog confirms the corresponding functions actually have the approved poster owner/SECURITY DEFINER grants. This is SQL-level protection under the authentic app login, not HTTP 403 evidence, an artificial `SET ROLE` session or a mock function.

Executed original command:
```sh
NODE_ENV=test AGENT6_V1_DISPOSABLE_PG18=YES node scripts/a2-independent-sql-232-pg18-qa.mjs
```

Exit **0** and mandatory marker:
`A00_232_ACTUAL_APP_SESSION_APPROVED_POSTER_THREE_FOREIGN_TENANT_FUNCTIONS_DENIED_PASS`.

The original seven-function catalog, FORCE RLS, imported pack/GRN anomaly detectors, isolated 87→231→forced failure rollback→232→replay and historical checksum-tamper denial remain PASS, disposable cleanup PASS. **No excluded unnumbered alternative has been installed or admitted.**

## Remaining substantive and external acceptance boundaries

This scoped SQL test does **not** simulate a fully formed, internally consistent **same-XID fake Serial+Custody+Stock+Finance** graph under a compromised approved posting function. The independent A2 full seven-alternative equivalence admission therefore remains **HOLD**. Wrong-original authenticated positives/negatives, original Pharmacy 500 minor lot acquisition versus 543 posted WAC, mixed partial Nonstock, direct signatures and process SIGKILL evidence from unchanged source may be reused but are not mislabeled as new independent exact-SHA proof.

Read-only Production baseline unchanged: image `candidate-31d8e757`, healthy HTTP 200, canonical 72-row migration ledger SHA-256 `926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`; Finance/Stock deterministic counts/hashes consistent with previous baseline. Paired R2 database/media receipt is **metadata only**, not current exact-SHA independent ciphertext GET/decrypt/restore/failback; protected CP88 `CI=1` guard remains unbypassed. Owner-controlled non-CI Remote Desktop machines offline and no actual Android device/peripheral/merchant witness detected. No independent A6 complete 12-area GO. **Production SQL/runtime remain unchanged; release is BLOCKED.**

### QA and integration risk classification

Changes are **test-only/local QA**, with no effect on application transaction writers or migration hashes. Risk-based verification: two consecutive R04 original PG18 runs, one updated installed-successor SQL 232 negative suite, JavaScript source syntax check and GitHub ancestry/diff check. Existing positive source-identical full Finance/Pharmacy/Android suites are not blindly rerun merely to increase evidence counts. Main push is separate from Production deployment.
