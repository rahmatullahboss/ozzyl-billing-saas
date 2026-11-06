# Ozzyl Retail Integration — Release Gate (2026-11-06)

## Scope
Main Agent 00 integrates R01 catalog/cost (011), R02 product media (012), R03 stock alerts/damage (013),
R06 audit (014), R07 staff reactivation (no migration), R05 POS shortcuts/theme (no migration),
and R09 QA-only tax calculation (016). **No refund module (015) is integrated yet.**
Expense migration (010) remains owned by Expense Agent 00 and must merge before retail release.
Existing Fastify 5 + PostgreSQL + React/Vite is unchanged.

## Source / freeze
Integration branch: `integration/retail-wave1-20261106`.
Initial local main: `cfd2e7bba2f914637ef97757568ef9c3b7b46e8c`.
Source commits R01 7c234bd7, R02 6a5dc3eb, R03 a5a4b71c, R05 e9302f26,
R06 89dc9942, R07 114fa42d, R09 64dbdb7e; cherry-picked without force push.
These source branches stay unchanged. No production/customer data used in integration.

## Mandatory gates
- Before any retail migration: latest Expense Agent 00 candidate merged and independently
  tested, with migration 010 before 011/012/013/014/016. Migration 015 awaits R08.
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
  Real NBR compliance is not claimed. Full refund integration stays pending.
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
- Final merged candidate and production deployment not yet verified.
- Media host directory and encrypted media backup/restore not provisioned.
- R08 refunds and R04 product-level analytics still to be integrated.
- Audit IP is nullable; past events cannot be retroactively attributed.
- Real hardware/image UAT and independent QA reviewers R10/R11 pending.
