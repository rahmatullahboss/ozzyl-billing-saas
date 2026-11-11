# RI-06 Profit/Margin Reporting — Merge Review Handoff

**Date:** 2026-11-11. **State:** Local integration candidate QA complete; **remote main and production unchanged**. Independent code review, production encrypted backup/restore, release approval/checks remain outstanding.

## Identity and ownership

- Existing product: **Ozzyl Billing**, one Fastify/PostgreSQL API, React/Vite shared Web+Capacitor UI; no duplicate billing engine, endpoint namespace, data model or Android application.
- Feature: RI-06 source-backed *gross margin* (NOT audited or shop-wide net profit), read-only OWNER only. No new SQL migration or financial writes.
- Source task: `task/a00-ri06-verified-margin-ready-20261111`, code snapshot `ee1e4322f6119f820580f689c912e6f3df1d6552`. Additional task-branch documentation commit: `efc384f6be6159bf1a3a73a5e7afbf5bcab000ed`.
- Remote main when local integration constructed: `457d1dc4cf12e7a651cef2551956fc27fb694ea1`; main-added changes since task base were Android/runbook and other release **documentation only**. Local `main` had **0 unpushed commits**, was behind remote by 422 commits.
- **Non-force local merge-parent commit, exact tested combined runtime SHA:** `d1e5747fe6048c16dbb3f144125d5bdc6e914844`.
- GitHub **review candidate branch**: `task/a00-ri06-merge-candidate-20261111`. No PR (owner no-PR workflow), no GitHub Actions, no force push and **no write to remote main** at the time of this report.

## Source reuse map and unaffected boundaries

- `src/retail/cogs-evidence-routes.ts`: extend the existing COGS/OWNER-only route registration, use active membership + in-tx owner recheck and tenant-scoped read-only REPEATABLE READ.
- `src/retail/ri06-verified-margin-service.ts` and `ri06-verified-gross-margin.ts`: bounded per-invoice cost/revenue calculation on immutable sale+return COGS provenance; exact decimal-poisha strings/BigInt only.
- `web/main.tsx`: append the lazy-loaded `VerifiedGrossMarginPanel` to existing OWNER Product/Stock page without replacing scanner, invoice, discount, customer, auth or native navigation.
- `web/retail/VerifiedGrossMarginPanel.tsx`, CSS, existing native/UI tests: read-only per-invoice verified/unknown reasons, page and 30/60/90-day selector. Gross margin is withheld on missing historical cost, incomplete delivery, untracked service, unproven return COGS, over-returned quantity, tax/credit inconsistency, void/refund. No net profit claim.
- `tests/a00-ri05-ri07-pg.test.ts`, `tests/ri06-verified-gross-margin.test.ts`, `browser-tests/retail-ux-cost-staff-delivery.spec.ts`: regression reuse. No SQL migration, cash/bank posting, stock mutation from the RI-06 GET service.

## Exact local QA evidence

### Task runtime SHA `ee1e4322...`

- Native full matrix: **125 test files / 13 isolated batches**; **588 total, 580 PASS, 8 SKIP, 0 FAIL**. Script: `node --import tsx scripts/qa-a00-ri57-batch.mjs native OFFSET COUNT` (offset 0..120, step 10, count 5 at end). Every batch verified 51 PostgreSQL 18 migration ledger checksums/replay, FORCE RLS, scoped executor rights, disposable DB+role cleanup.
- Browser full matrix: **51 spec files / 26 isolated batches**; **89 total, 87 PASS, 2 SKIP, 0 FAIL**. Script: `node --import tsx scripts/qa-a00-ri57-batch.mjs browser OFFSET COUNT` (offset 0..50, step 2, count 1 at end). Both SKIPs intentionally require their own component harness, run separately as **RI-02 1/1 PASS** with `npx playwright test --config browser-tests/ri02-product-intelligence.config.ts` and **RI-07 1/1 PASS** with `npx playwright test --config browser-tests/ri07-consent-panel.config.ts`. Do not falsely count skips as standard-browser PASS.
- RI-06 exact money **11/11 PASS**; `npm run typecheck`, `npm run build`, 51 migrations/replay, 35 core and 1 real PostgreSQL scoped integration PASS; focused browser batch 17 PASS.
- Capacitor `npm run mobile:android:sync` PASS; `npm run mobile:android:release:preflight` PACKAGE_CONFIG_PASS; `npm run mobile:android:qa` emulator (cookie/session, native share, camera, startup screen) PASS; `npm run mobile:android:qa:fastify` real isolated local Fastify/PostgreSQL 18, 3 QA invoices, owner/cashier/tenant/idempotency PASS. Not a physical-printer or signed public-APK release.

### Exact local merge-parent candidate `d1e5747f...`

- `node --import tsx --test tests/ri06-verified-gross-margin.test.ts`: **11/11 PASS**.
- `npm run typecheck`: PASS; `npm run build`: PASS.
- `node --import tsx scripts/verify-a00-ri05-ri07-qa.mjs`: **51 migration+replay, 35/35 core, 1/1 real PG integration PASS**; disposable database deleted.
- `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=17 OZZYL_E2E_END_BATCH=17 npx tsx scripts/verify-pos-isolated-release.ts`: **2 focused browser spec files PASS**; local QA database deleted.
- `npm run mobile:android:sync`, `npm run mobile:android:release:preflight`, `npm run mobile:android:qa`, `npm run mobile:android:qa:fastify`: **PASS** on same merge-parent code; no real merchant data; disposable PG cleared.
- Full native+browser matrices were executed at runtime task SHA `ee1e4322`, not re-run at merge-parent SHA. Merge-parent introduces only prior remote-main documentation/runbook changes in addition to RI-06, **no independent runtime code from those intervening main commits**.
- The old all-in-one `npx tsx scripts/verify-retail-qa.ts` timed out its 110-second child command; the bounded full native+browser matrix above is the successful replacement. Do not claim all-in-one PASS.

## Independent review and release gates still pending

1. **Independent reviewer** must inspect exact merged diff for tenant/role access, immutable source cost validity, invoice tax/credit and partial-return semantics, correct safe-money bounds, per-invoice-only labeling, concurrency-safe read-only snapshots, pagination and Android shared React compatibility.
2. Recheck latest remote `main`, non-force merge only with expected-base guard. No force push, no PR unless owner changes explicit no-PR rule. Retest if new runtime commits land.
3. **Before live Docker release** run current encrypted production PostgreSQL + private-media R2 backup and independent restore, capacity/role/migration/readiness/release gates. No payment, refund, cash, bank, stock or ledger operation should be introduced; no new DB migration in RI-06.
4. After approved live deploy verify health, login/OWNER-only visibility, CASHIER 403, tenant isolation, unknown-cost suppression, asset SHA and rollback. Android UI update requires separately versioned/rebuilt APK/AAB; web Docker deploy does **not** update installed Android bundles. Physical printer/real-device rollout remains separate.

**No live deployment, GitHub main update, signed Android release or backup/restore certification is claimed by this handoff.**
