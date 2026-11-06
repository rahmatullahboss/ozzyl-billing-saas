# Ozzyl Retail Integration — Release Gate (2026-11-06)

## Scope
Main Agent 00 integrates R01 catalog/cost (011), R02 product media (012), R03 stock alerts/damage (013),
R06 audit (014), R07 staff reactivation (no migration), R05 POS shortcuts/theme (no migration),
R04 owner-only analytics (no migration), R08 full recorded refunds (015), and R09 QA-only tax calculation (016). **Refunds are recorded-only; no external bank/mobile reversal.**
Expense Management integration from local `main` (Expense migration 010, routes and UI) was merged into the Retail candidate after its own agent's integration. This is still an isolated candidate, not a production release.
Existing Fastify 5 + PostgreSQL + React/Vite is unchanged.

## Source / freeze
Integration branch: `integration/retail-wave1-20261106`.
Initial local main: `cfd2e7bba2f914637ef97757568ef9c3b7b46e8c`.
Latest synchronized local main baseline: `1c5a98b915ae6c525a7540ad9cb0021a89941b35` (2026-11-06, print profile and thermal improvements). An exact new RC SHA must be read from the completed merge commit; do not reuse the earlier `f14d6da` candidate for final release sign-off.
Source commits R01 7c234bd7, R02 6a5dc3eb, R03 a5a4b71c, R05 e9302f26,
R06 89dc9942, R07 114fa42d, R09 64dbdb7e, R04 3f0e1d20, R08 a0c76f67; cherry-picked without force push.
These source branches stay unchanged. No production/customer data used in integration.

## Mandatory gates
- Expense migration 010 precedes Retail 011/012/013/014/015/016 and additive print profile 020 in the combined migration runner. Migration 013 remains repeatable after 015 upgrades stock constraints; reruns skip obsolete 007 after print-profile 020. Verify final current main parity and independent whole-candidate tests before release.
- Confirm encryption R2 backup, restore DB to an isolated throwaway DB, verify catalog,
  category, cost, stock ledger, audit, tax default-off, and shared finance invariants.
- Product media is **NOT** covered by a PostgreSQL-only backup: production upload cannot
  go live until durable host media storage and an encrypted media backup+restore test
  are verified alongside PostgreSQL. No reuse of the backup bucket as public media.
- Production media bind mount is optional via `compose.retail-media.yml`. Provision
  `BILLING_MEDIA_HOST_DIR` as a persistent absolute non-symlink directory, rootlessly
  owned by UID 1000 / GID 1000 with `0700` permissions; ensure the Docker runtime can
  write and read. Never use `/tmp`, container ephemeral layer or public asset folder.
- The product image API intentionally returns 503 if storage is not configured.
- Sharp must be a patched supported version and pass the production high-severity
  dependency audit; the code never accepts images without actual decoding.
- R09 tax activation is **hard OFF in production** even if a database policy says
  enabled. QA-only enable requires `OZZYL_TAX_QA_ENABLED=true` AND non-production.
  Real NBR compliance is not claimed. Full-sale refund evidence is immutable and historical tax snapshots are preserved.
- R07 revoked memberships are denied by `shopActor` and `/api/me` even if someone
  directly flips `active=true`. Disabled users' sessions are revoked at user level,
  including sessions used for other shops; login must be repeated.

## Test expectations
1. `npm run typecheck`, `npm test`, `npm run test:ops`, `npm run build`,
   and `npm audit --omit=dev --audit-level=high`.
2. Dedicated isolated PostgreSQL R02/R03/R06/R09 integration suites; ordinary
   multi-test runs may legitimately SKIP suites requiring isolated env variables.
3. All browser files, grouped with unique Fastify/Vite ports; existing billing,
   staff invitation, mobile catalog, BLE and invoice print regressions must pass.
4. End-to-end QA tax checkout on isolated PG verifies explicit confirmation,
   replay, original snapshot, stale quote rejection and zero production tax.
5. Owner/cashier/RLS adversarial verification on merged Expense+Retail candidate.
6. Release with non-force local main merge, push and controlled Docker deployment
   ONLY after every gate above; rollback must preserve original invoices and stock.

## Known pending issues
- Expense+Retail+print-profile candidate passes TypeScript, unit/API, build, 10 browser suites, local DB migration twice, and local backup/restore QA. However integration into local main, R10/R11 signoffs and production deployment are not completed.
- Media host directory and encrypted media backup/restore not provisioned; offsiteBackup=false during local QA restore. Do not activate uploads on production.
- R04 analytics + R08 refund routes, Dashboard/receipt and permissions are integrated locally. Tax remains forced OFF in production. Run the integrated QA helper on a fresh disposable DB with `OZZYL_RETAIL_BROWSER_QA=1 npx tsx scripts/verify-retail-qa.ts`: 60 PASS, 3 SKIP, 0 FAIL API; 10/10 integrated browser PASS (Billing, Expense, R05 POS UX, R08 Refund+R04 Dashboard, print catalog and POS58/POS80 Bluetooth thermal designs); migrations applied twice. Three specialized R02/R06/R09 suites require their own isolated credentials/gates. QA is not a production approval.
- Audit IP is nullable; past events cannot be retroactively attributed.
- Real hardware/image UAT and independent QA reviewers R10/R11 pending. No R10/R11 branch or worktree was present during Agent00's review; agents must audit a dedicated detached worktree pinned to the exact integrated commit.
- Repeated local QA restore drill: PASS, 36 verified metrics, FORCE RLS, offsiteBackup=false. This is NOT a production encrypted R2 restore.
- One intermittent existing test assertion for platform shop pagination failed once during concurrent work and passed on repeat; independent reviewer should probe deterministic ordering and re-run under concurrent shop creation.
- One Chrome sticky sidebar test required subpixel render tolerance (|top| < 1px); visual behavior verified in print/browser QA.
- The existing *shared local QA* DB had an unrelated `shops_default_template_check` violation on migration; the transaction rolled back, and no original rows were changed. Clean disposable QA migration twice PASS. A restored production-copy migration preflight remains mandatory.
- Vite reports a >500 kB client bundle warning; code-splitting is a performance improvement, not proof of release safety.
