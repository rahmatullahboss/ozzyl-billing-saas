# POS V11-04 — Production Release Receipt (2026-12-04)

**Status:** IMAGE-ONLY DEPLOYED / READY / PUBLIC STOREFRONT LIVE VERIFIED. The owner's authenticated interaction with the new setup guide and real hardware are not asserted.

## Source and change boundaries
- Runtime source commit: `a71beafddd7ac34dc9e98c300dfcd1e6c8256534`.
- Previous app image: `ozzyl-billing:ui-v2-8569e170`.
- New app image: `ozzyl-billing:v11-04-a71beaf-20261204`, OCI revision label exactly `a71beafddd7ac34dc9e98c300dfcd1e6c8256534`.
- Functional delta: owner-only local advisory setup guide inside existing Account Settings (Retail/Grocery/Wholesale/Pharmacy/Electronics/Online). Existing module routes reused. `/app/billing` visual design, invoice, stock, auth, finance, print, SQL migrations all untouched.
- Frontend deployed bundle contains the Bengali guide heading, verified by read-only grep within running app container.

## Preconditions
- Main source fast-forward merge and GitHub push PASS.
- `npm run typecheck` PASS; `npx vite build` PASS; Docker build PASS after a first time-limited export was retried from cache; all relevant artifacts export and OCI label PASS.
- Unit guide 1/1; Playwright Chrome mobile 1/1; capability, barcode, camera and Android policy 18/18; receipt/Bluetooth simulation 6/6 PASS.
- `node scripts/a00-audit-backup-freshness-readonly.mjs --require-paired-media`: `FRESH_DB_MEDIA_RESTORE_MARKER` (existing scheduled backup; no manual backup initiated).
- `node scripts/storage-preflight.mjs`: HEALTHY (~319.92 GiB free, 22.58% at check).
- `node --import tsx scripts/storefront-live-ledger-readonly.ts`: 236 source/236 installed, no checksum drift or pending.
- `node scripts/v11-04-safe-image-release.mjs --dry-run`: `V11_04_IMAGE_ONLY_DRY_RUN_PASS`; existing 10 Compose overlays retained, current values matched, only app image differs. PostgreSQL healthy.

## Exact release
- `OZZYL_V11_04_DEPLOY=YES node scripts/v11-04-safe-image-release.mjs --deploy` returned `V11_04_IMAGE_ONLY_RELEASE_PASS`. Only `app` recreated; PostgreSQL container ID unchanged. Existing Compose configuration, Env, tunnel, media, cashier/finance writer overlays retained. No schema migration executed.
- New app `running healthy`; `GET http://127.0.0.1:18788/api/ready`: `{"ok":true}`.
- `node scripts/v11-02-live-storefront-public-readonly.mjs`: `LIVE_STOREFRONT_PUBLIC_PARITY_PASS`, enabled shop 1, visible/eligible products 2/2, disabled storefront 404. This is a public read-path smoke, not a published-product write.
- Rollback source image `ozzyl-billing:ui-v2-8569e170` retained locally, and the release script has fail-closed rollback logic. Rollback was **not** exercised because new app passed readiness.

## What this does NOT complete
- V11-01 live per-merchant capability authorization; V11-04 server-synced business preset and real merchant UAT; V11-05 connected billing/returns/stock/report end-to-end; V11-06 physical hardware/Android signed update; V11-07 offline commit protocol; all V11 P1/P2/P3 vertical work.
- No new automatic Feature activation, vendor payment provider, VAT certification, silent product publication, or off-device synchronized business type is claimed.

The V11-04 deployment's actual source is `a71beaf`. A later documentation-only Main commit may advance repository history without changing the running image.
