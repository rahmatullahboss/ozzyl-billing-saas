# POS V11-15 Reorder Scenario + V11-03 Shop-Scoped Owner Screens — Release Evidence

**Date:** 2026-12-04. **Owner scope:** read-only planning and non-Billing tenant presentation; no new financial/stock writer. Base GitHub Main: `724ebfc182e7b5f94516b620836b24a53707cab7`.

## Reuse-first implementation
- Reused existing `shared/product-intelligence-contract.ts` (physical sale/return units, history quality and exact integer base units), `src/retail/product-intelligence-service.ts`, `web/retail/ProductIntelligencePanel.tsx`, existing Owner-only `/api/shops/:shopId/retail/product-intelligence`. No duplicate reorder engine, stock route, extra database, purchase order or automatic replenishment.
- Extracted exactly the pre-existing 30 coverage + 7 estimated supplier lead + 3 safety day formula into a pure shared `reorderForScenario`. Original server default still calls this function and retains its response shape. The Owner's visual plan uses that same function with selected **lead 0–90** and **safety 0–30** integer days, fixed **30 coverage days**. These are bounded operator simulations, not supplier promises.
- Original 30-day observation minimum, physical-stock-movement net demand, reserved-stock exclusion, unknown-history prohibition, quantity/unit checks and max 1e9 base target all remain. Invalid numbers, mismatched units, stale history, no demand or mathematically untrustworthy evidence **fail closed** with no suggested quantity.
- Bilingual Owner UI with obvious “preview only, no PO/stock/financial mutation” disclaimer; Reset returns 7/3 defaults. Scenario is **session-local view state**, not a saved merchant setting or provider forecast.
- Keyed Shop-scoped remount for old unkeyed non-Billing Owner pages: Product Catalog, Categories, Stock Alerts (including pending damage adjustments), Audit, Branding, Tax, Account Settings, Staff Restore, Add Staff. This prevents state from a prior Shop identity being displayed during a future shop switch; no actual server privilege or API policy changes.
- Shared React UI is used by both Web and Capacitor Android. Internal Android QA version bumped **13→14** (`1.2.11-reorder-qa.20261204`); production package signing/Play distribution is NOT claimed.

## Verified local QA
- `node --import tsx --test tests/ri02-product-intelligence.test.ts tests/ri02-product-intelligence-service.test.ts`: **17/17 PASS** (old 14 plus new parity, exact KG and fail-closed scenario cases).
- `npx playwright test --config browser-tests/ri02-product-intelligence.config.ts`: **1/1 PASS** at **390px**. Server default 1.25 KG preview → changed scenario 1.8 KG → invalid 91 days hides preview → Reset restores default, no extra API query; no horizontal overflow.
- `npx playwright test --config browser-tests/admin-experience-v2.mock.config.ts -g 'stock, warranty, staff and audit'`: **1/1 PASS**, synthetic Shop and browser, desktop/mobile light/dark, no Billing UI changes.
- `node --import tsx --test tests/i18n.test.ts`: **13/13 PASS**.
- `npm run typecheck`, `npm run mobile:android:sync` (Vite + API + Capacitor), `npm run mobile:android:release:preflight` → **PASS**, `git diff --check` PASS.
- `ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk ./gradlew :app:assembleDebug --offline --no-daemon` → **BUILD SUCCESSFUL**; `aapt dump badging`: `com.ozzyl.billing` vCode 14, vName `1.2.11-reorder-qa.20261204`, targetSdk 36; `apksigner verify --verbose`: v2 verified; SHA256 local debug APK: `c813bfe0ebdd23665e17f1c8eea6febeb61a3200896310a3d030578e5caf78dd`.
- Existing G15 nonfinancial Offline/Recover local tests reused without changes: **38/38 PASS**, proving no silent posting, same operation UUID recovery and access fence.
- Production ledger read-only before release **237/237 matching, no pending**.

## LIVE Web Production release (actually executed)
- **Verified exact source Main SHA:** `d54290f8d4acd89af7062752865354ad76cddb4a`, image `ozzyl-billing:v11-15-reorder-d54290f-20261204`, OCI revision equals full source SHA. The image was built from the reviewed Main with existing `Dockerfile.pilot` (**BUILD PASS**). Prior image `ozzyl-billing:v11-01-settings-0f01bfe-20261204` preserved for rollback.
- New image-only overlay: `ops/releases/v11-15-reorder-d54290f.image.yml`; reviewed guarded script: `scripts/v11-15-reorder-image-only-release.mjs` (same release architecture as last successful Owner Settings rollout; differences are only exact image/source/label and 13-overlay baseline).
- Prior to cutover, `node --import tsx scripts/v11-15-reorder-image-only-release.mjs --dry-run` reported **`V11_REORDER_IMAGE_DRY_RUN_PASS`**, 13 existing Compose overlays, only `services.app.image` difference; backup `FRESH_DB_MEDIA_RESTORE_MARKER` dated **2026-12-04T04:18:18Z** (encrypted DB+private media), 237 immutable schema receipts, App+Postgres healthy, exact target OCI revision and rollback image.
- `OZZYL_V11_REORDER_DEPLOY=YES node --import tsx scripts/v11-15-reorder-image-only-release.mjs --deploy` reported **`V11_REORDER_IMAGE_RELEASE_PASS`**. Only app recreated through `docker compose up -d --no-deps --no-build app`; **PostgreSQL container unchanged**, other Compose config/volumes/environment unchanged, App healthy, 237 ledger unchanged, random unauthenticated Owner route returns 401, Storefront publication parity PASS.
- Post-deploy read-only `node --import tsx scripts/storefront-live-ledger-readonly.ts` → `SOURCE_LEDGER_MATCH`, 237 installed/237 source, 0 mismatch/pending. `node scripts/v11-02-live-storefront-public-readonly.mjs` → `LIVE_STOREFRONT_PUBLIC_PARITY_PASS`, 1 enabled Shop, 2 expected and visible products, disabled Shop 404.
- Post-deploy `--deploy` rerun reports **`V11_REORDER_IMAGE_ALREADY_LIVE_PASS`**, no restart. Actual authenticated merchant forecast review, external device tests and Android public installation are not part of this read-only live smoke.
- **Deployment distinction:** Web SaaS is live. Android v14 is a local debug QA APK only; app store and device update are not live.

## Scope limits
- Reorder suggestions are not automatic purchasing, verified supplier lead times, forecast accuracy or profit calculation. Real merchant forecast calibration and supplier delivery observation not performed.
- Android package is **debug-only** until Owner-held release keystore/Play/Test-track and physical device hardware evidence are present.
- P0/P1 V11 items still OPEN for real USB/BLE/Classic printer and scanner, completed offline **financial** sale, live bKash/Nagad PSP settlement, VAT fiscal compliance, complete general ledger and physical merchant UAT. No claim that all 17 tickets are complete.
