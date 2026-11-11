# Billing Counter Dark Mode — 11 November 2026

## Scope and code provenance
- Main integration commit: `9f9ca0d39e69b1b016ae8a130a87fdee74dc8e28`.
- Live-only, database-neutral hotfix source: `release/billing-dark-hotfix-20261111`, commit `c5cf59f`, based on the previously running source `37434c8ac2e3fb0d6ae78d3f2d55f079afd43b49`.
- The hotfix changes only `web/retail/theme-tokens.css` and adds `scripts/check-billing-dark-contrast.mjs`. No API routes, backend calculations, RBAC, schema or SQL migrations are changed.
- The live app image is `sha256:510d10b24a9a76dda29dfb82c17eba1c1ff06d9d5376995eca7adce0333f365d` (`ozzyl-billing:darkmode-c5cf59f`, retagged `ozzyl-billing:public`).
- Exact prior live image: `sha256:dd64faf5c44807fbe42b9d77da27e3b37283fcbb638d6eec40476954277b4da6`. Host-local rollback tag: `ozzyl-billing:rollback-pre-dark-20261111`.

## Why this narrow release
At the release, production schema had 35 migrations ending at `039_supplier_paid_return_receivables.sql`, while latest source main included forward migrations through 055. Deploying all main commits would broaden this visual-only fix into unrelated migration and backend releases. The narrow Docker image preserves the running backend source and avoids any database migration. The same CSS patch is committed in main, so the next separately qualified full-main release retains the fix.

## Verification
- Latest-main source: 106 native test files run in nine isolated PostgreSQL batches: 502 tests, 496 PASS, 6 SKIP, 0 FAIL.
- Main and hotfix source: isolated migration/permissions PASS, TypeScript and production build PASS, stock-guard 8/8 PASS, ops 18/18 PASS; focused Billing Counter browser tests (2 spec files) PASS.
- Chromium CSS contrast harness: 17/17 PASS, including customer labels, discounts, checkout buttons, navigation, barcode action, and white print paper.
- Host storage preflight: HEALTHY.
- Fresh encrypted R2 PostgreSQL backup, read-back SHA-256 and independent restore plus private media restore: PASS before release; PASS again after release at 2026-11-11T01:44:52Z.
- Deployed app image healthy, `/api/ready` returned 200, `/api/public-config` returned 200; the served CSS and locally verified CSS were an exact SHA-256 match.
- Schema ledger remained 35 through 039; shop, invoice, invoice-payment and product row counts were unchanged. Ten checked financial/tenant tables retained forced RLS.
- Cloudflare tunnel and database services were not restarted. The Compose operation recreated only `app` with the existing media and restricted cash-refund executor overlays.

## Outstanding UAT and next full release
- Production authenticated visual UAT with a real operator, including mobile dark-mode appearance and physical barcode camera/scanner, was not performed in this automated release.
- Full current-main deployment is a separate release and requires restored-production-copy migration rehearsal for 040–055, independent review and full release gates. Do not silently deploy full main as if it were this CSS hotfix.

## Rollback
On the authorized host, while preserving the current three-file Compose configuration and private environment:
1. Retag `ozzyl-billing:rollback-pre-dark-20261111` to `ozzyl-billing:public`.
2. Recreate **app only** with `--no-deps --no-build --force-recreate`.
3. Verify `/api/ready`, schema ledger and backup health. Do not roll back or touch the PostgreSQL volume.
