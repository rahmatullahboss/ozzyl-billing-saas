# Ozzyl Billing — 2026-11-07 Partial/Full Tracked Return Production Release 68

**Runtime source:** `ef6efe2bd02aba2b0fa53044c075fd7a23c650c6` (frozen Code GO).  
**Production:** https://billing.ozzyl.com; Fastify/React/Vite, PostgreSQL 18, Docker Compose + existing Cloudflare Tunnel.  
**Runtime Docker image:** `sha256:010db7fee04018d7398dec6317bd56d8b3db4c921f2cccb8359b5525c8ab4a76` (`ozzyl-billing:release-ef6efe2-20261107` and `ozzyl-billing:public`).  
**Old runtime:** `sha256:6561979c241f9769e4203aa3f1ed648ce0a03037fb835e0a4663c6ab1e33cc1c`, preserved with label `ozzyl-billing:rollback-pre-ef6efe2-20261107` (**NOT safe for arbitrary rollback after 027 financial writes**).  
**Owner direction:** Explicitly proceed with qualified production deployment now; owner to undertake authenticated live tests afterward. No human merchant credentials supplied for automatic financial UAT.

## Changes

- Advanced tracked-order full return and repeatable item-wise `PARTIAL_ITEMS` returns; server-authoritative read-only financial quote, exact discount/credit/refund/due calculations and immutable event ledger for migrations 025–027.
- Inspected physical restock vs canceled reserved unit release, one-safe-action idempotency, synchronous UI double-submit fence, identical-key/payload retry after unknown commit.
- Receipt, Customer History, Sales CSV/event CSV, Owner report reconciliation of separate credit and actually recorded manual refund; no external PSP/bank reversal.
- Backend authorization/RLS guards, additive tenant-composite schema and append-only returns.

## Source and QA before release

- `origin/main` confirmed direct ancestor; `main` fast-forwarded to exact runtime SHA (26 commits), pushed to private GitHub `origin/main`, no force. Pre-existing dirty visual screenshots in main worktree preserved, never included in runtime image.
- Independent A04 actual native Chrome/Fastify/disposable PG at exact runtime SHA: **9 distinct PASS / 0 FAIL**, including original unchanged P0 double-click/lost ACK test, same key and body on 200 replay, no duplicate credit/refund/stock.
- A03 finance: 1 original adversarial QA PASS in exact source worktree; A01 regression at integrated source 149 PASS / 0 FAIL / 4 SKIP (with A03 uncommitted QA fixture). A07 independent security tests rerun in isolated exact-source test-only branch: **12 PASS / 0 FAIL / 0 SKIP**. Previous 4 opt-in SKIPs remain SKIP; physical hardware and approved merchant UAT not certified.
- Capacity gate `HEALTHY`, over 5% and 20 GiB minimum.

## Pre-deploy encrypted production backup + restored-copy gate

`node --env-file=.env.production scripts/backup-offsite.mjs` from isolated canonical billing live checkout:
- Predeploy offsite encrypted R2 archive `ozzyl-billing-2026-11-07T12-01-01.879Z-4ebc4eb2.pgc.gcm`: **PASS**, 191089 bytes, private R2 re-download checksum MATCH, PostgreSQL RESTORE PASS, MEDIA RESTORE PASS (0 live objects/0 references).
- Exact-runtime SHA new migration 025–027 on restored predeploy copy twice via `scripts/a05-verify-production-copy-025027.mjs`: **PASS**, 3 applied then 0 on replay, 23 migration ledger, 24 FORCE RLS, 30 critical inventory, 33 original row fingerprints unchanged, 17 financial metrics retained, 7 clean integrity checks, 11 original invoices retained, cross-tenant probes PASS. **Production DB NOT modified in this test**. Encrypted archive SHA256 `3a8261a09d9176606c5f3f425001f8dff91d6a83116e02a9377b31247a22bcb8`.

## Production rollout performed

1. Preserved old app image with dedicated rollback label.
2. Built exact `ef6efe2` from clean detached Git worktree using `docker build -f Dockerfile.pilot -t ozzyl-billing:release-ef6efe2-20261107 .`, exit 0, TS/Vite/API build PASS. Existing >500 kB Vite main chunk warning persists.
3. Tagged verified release as `ozzyl-billing:public`.
4. From original production Compose/env checkout, ran **only** `docker compose --env-file .env.production -f compose.yml --profile setup run --rm --no-deps migrate`: `MIGRATION_PASS applied=3 skipped=20 ledgerEntries=23`. Existing Postgres container and tunnel were not recreated.
5. `docker compose --env-file .env.production -f compose.yml up -d --no-deps --no-build --force-recreate app`: app recreated and started. Running container Docker image ID verified equals `010db7fe...`, health **healthy**.

## Post-deploy observations

- Actual localhost API `http://127.0.0.1:18788`: `/api/health`, `/api/ready`, `/api/public-config`, `/` all HTTP 200. PostgreSQL container HEALTHY, existing Cloudflare tunnel running.
- Real headless Google Chrome via `scripts/public-check.mjs` from dependency-equipped QA worktree: HTTPS homepage **200**, signup direct **200**, 15-day trial and signup CTA/form visible; no account/email/invoice/payment created. Datacenter-origin curl may encounter Cloudflare 403 Managed Challenge; Chrome access verified.
- Anonymous Owner-report GET 401; anonymous partial-return preview POST denied 403. These are denial checks, not authenticated role/tenant live UAT.
- Direct read-only production PG catalog: **23 schema_migrations entries**, **24 FORCE-RLS tables**, **0 partial-return events immediately after rollout**.
- Disk preflight again `HEALTHY`, ~100.32 GiB user available, 7.08%, meeting 5% + 20 GiB minimum.
- New postdeploy encrypted R2 archive `ozzyl-billing-2026-11-07T12-07-33.590Z-7d1220c7.pgc.gcm`: **PASS**, 215478 bytes, R2 checksum MATCH, PostgreSQL RESTORE PASS, MEDIA RESTORE PASS (0 objects/0 references).
- Independent postdeploy restored-copy preflight `scripts/verify-production-copy-preflight.mjs`: **PASS**, 17 historical metrics unchanged, all 7 financial integrity checks clean, 20 legacy RLS-set tests PASS (live direct catalog separately verified all **24**), 11 invoices retained, 2-tenant scoped probe PASS. Postdeploy encrypted SHA256 `b6e04fdfcdebd4bdeb970d6145aff84ecc913dd4bd18ba9eb47a65e5e1de221a`; `productionDatabaseMutated=false` for restore drill.

## Current operator acceptance and safety limits

**Deployment technical gate: PASS, production runtime updated. Authenticated live merchant UAT and physical hardware gate: STILL NOT RUN**. Owner explicitly elected to test these after release.

- In a separate approved own test shop, log in as Owner and Cashier; exercise one normal checkout, installment, deferred/partial delivery, one PARTIAL_ITEMS credit-only and one manually recorded refund on a returned inspected item, then verify receipts, due, stock, exports, history. Use synthetic customers, products and test money; **recorded bank/mobile refunds do not actually transfer funds**. Never create test transactions in other merchants' shops.
- Device-specific tests POS58/POS80 Bangla glyph, cutter, scanner, A4/A5 need actual physical device/operator signoff; browser screenshots are insufficient.
- Media archive has zero production media objects; **nonempty real-image+DB restore NOT certified**. Resend alert provider delivery previously confirmed; recipient acknowledgement remains pending.
- **Important rollback:** old pre-027 image reads only first refund row and is incompatible with multiple new 027 partial refunds. Once any new partial-return financial event commits, do not deploy old image, do not run destructive down migrations, do not erase financial events. Forward recovery requires 027-compatible code image and backups; before financial events, rollback also requires an explicit compatibility/reconciliation check. Old image is preserved only as contingency evidence, not as a blanket rollback authorization.
- Full F2/F3/F5/F6 resilience/load/PITR and physical UAT are not automatically closed by this release.

**No real merchant financial transactions were created by Agent00 during go-live checks; only three additive production schema migrations were applied and the application container was recreated.**
