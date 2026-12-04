# Ozzyl Billing V11-01 — Owner Settings Tenant-Switch Isolation LIVE

**Date:** 2026-12-04. **Scope:** Only existing Account Settings presentation; no Billing Workspace visual or financial workflow change.

## Source and behavior
- Source SHA: `0f01bfea7bf269100438b1c84da2600851d215b2`.
- In existing `web/AccountSettings.tsx`, `BusinessSetupGuide`, `CommerceCapabilitiesSettings`, `RefundPolicySettings` each receive `key={shop.id}`. Switching the selected shop resets draft/pending local form state and aborts old React component lifetime rather than letting prior-shop state appear while the new shop loads.
- No new backend route, SQL, database, feature entitlement, provider, module, billing UI, Invoice writer or stock writer. All existing feature settings remain explicit Owner-only audited action; no Business Type auto-activation.

## Local QA
- `npm run typecheck` PASS.
- `npx playwright test --config browser-tests/business-onboarding.mock.config.ts`: **2/2 PASS**, mobile 390px owner business-type save and capability activation/Cashier denial/other-shop separation.
- `git diff --check` PASS. This is a narrow presentation fix; full native/PG repeated regressions not required for unchanged backend.

## Actual LIVE release
- Built image `ozzyl-billing:v11-01-settings-0f01bfe-20261204` using `Dockerfile.pilot`, with OCI revision label **0f01bfea7bf269100438b1c84da2600851d215b2**. Docker build PASS.
- Preserved all **12 then-active** production Compose overlays; image-only appended overlay `ops/releases/v11-01-settings-0f01bfe.image.yml`. Guard compared rendered configs and required exactly one difference: `services.app.image`.
- `node --import tsx scripts/v11-01-settings-image-only-release.mjs --dry-run`: **V11_SETTINGS_IMAGE_DRY_RUN_PASS** before cutover. Ledger 237, private DB+media backup restore fresh, App and PG healthy, target image SHA exact, rollback image available.
- `OZZYL_V11_SETTINGS_DEPLOY=YES node --import tsx scripts/v11-01-settings-image-only-release.mjs --deploy`: **V11_SETTINGS_IMAGE_RELEASE_PASS**, source SHA 0f01bfe, App healthy, 237 migration receipts unchanged, PostgreSQL container unchanged, no other Compose drift, unauthenticated Owner API 401, live storefront public parity PASS.
- After cutover `--dry-run` PASS again with `alreadyLive:true`, **13 Compose overlays**, ledger still 237 and recovery ready.
- Old image `ozzyl-billing:v11-04-sync-3acf382-20261204` preserved; release script has image-only rollback on health/public smoke failure. No SQL migration or Postgres restart for this fix.

## Limits
- Browser test uses synthetic Owner/Cashier and mocked frontend API; live authenticated merchant shop-switch walkthrough not performed. The release validates deployed App image, schema, anonymous authorization boundary, public inventory listing, not external payments, VAT, offline financial commit, physical scanner/printer or signed native APK.
- Existing mobile browser and Android use the same React source, but native package distribution is a separate release task.
