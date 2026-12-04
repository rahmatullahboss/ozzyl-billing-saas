# POS V11-06 — On-device Hardware Self-Test and Operator Evidence

**2026-12-04 · base Main 5433a7a37e1356fad7e1d837763ff31e2f4fc1d7 · source scope: nonfinancial Owner printer/scanner Settings self-test.**

## Reuse and implementation
- Extended the **existing** `web/retail/HardwareSelfTest.tsx` component mounted in `web/StoreTools.tsx`; no parallel scanner, Bluetooth printer engine, invoice renderer, backend, payment route, SQL migration or merchant account was created.
- Kept existing HID scanner Enter/Tab test, in-memory scanner counter/consecutive repeats and browser-only sample print. The synthetic sample title is now vendor-neutral `DEVICE PRINT TEST` and explicitly NOT A REAL SALE; no merchant brand or invoice is fabricated.
- Added an **operator-reported physical test checklist** for scanner suffix/product lookup, actual paper width, Bangla glyphs, margins/clipping, feed, cutter/tear-off and reconnect. All unchecked by default; checking them is an operator statement, **not** proof supplied by the software.
- Reused existing `web/native-usb-printer.ts` `listAttachedUsbPrinters()` only when the shared app runs in Android. Enumeration is read-only and the result is **count only**; no device name, vendor/product ID, permission bypass, connection, ESC/POS packet, auto-retry or print command sent. Desktop/browser explains native discovery is Android-only.
- A read-only local report shows UTC generation time, paper selection, HID input *counts* and operator checklist status, never the typed/scanned barcode, device identifiers, customer or invoice. Nothing is persisted, uploaded or sent to API; clipboard copy requires explicit user action, with manual-selection fallback. Any new scan, changed operator check or USB discovery invalidates a previous report. Changing the configured paper remounts the diagnostic, avoiding stale paper evidence.
- Bilingual Bengali/English and 390px/mobile responsive checklist. No Billing page visual edits.
- Android Web + Capacitor reuse: `android/app/build.gradle` internal QA `versionCode 16`, `versionName 1.2.13-hardware-qa.20261204`. This is **debug signer**, not production key or Play/Test-track delivery.

## Actual targeted test outcomes
- `node --import tsx --test tests/hardware-operator-check.test.ts tests/native-usb-printer.test.ts` → **7/7 PASS, 0 FAIL, 0 SKIP**; includes safe report defaults, invalid counts, no device/barcode identifier leakage, USB packet at-most-once + permission receiver.
- `npx playwright test --config browser-tests/hardware-diagnostic.config.ts` → **3/3 PASS**: previous HID scanner Enter/Tab/repeat, new local QA checklist/no POST/barcode exclusion/reset/390px overflow, and synthetic 58mm sample print. Uses standalone Vite-only harness; no database or production API.
- `npm run typecheck` PASS; `npm run mobile:android:sync` PASS (existing Web+API Vite/Capacitor assets); `npm run mobile:android:release:preflight` → `PACKAGE_CONFIG_PASS`.
- `ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk ./gradlew :app:assembleDebug --offline --no-daemon` → **BUILD SUCCESSFUL**. `aapt` reports package `com.ozzyl.billing`, **versionCode 16**, minSdk24/targetSdk36; `apksigner verify --verbose` confirms **v2 signature PASS** with QA/debug signer. SHA256 of local debug APK: `948305cf8629f3a0a28f4147ebe62d7a0617d1c95b5324fc8aa06c6782bef4c9`.
- Earlier 38/38 G15 safe Offline Draft/Recovery and connected 28/28 PG18 Cash/GRN/Refund regression evidence reused: **not rerun**, as no backend, finance, physical stock, offline writer or migration changed.

## Deliberate limits
- No USB/ESC-POS/BLE/Classic device attached during QA; no real printer output/cutter, QR scanner, native Android camera, physical USB permission, real-device reconnect, installed app or merchant UAT was proven. The operator checklist collects future evidence but **does not close physical acceptance**.
- Connected merchant terminals and permission/asset constraints are external to this headless QA. No Production-signed Android AAB/APK or Play distribution.
- G15 continues item-only Draft/Hold, **not** offline financial posting. General Ledger, provider-confirmed payment, VAT fiscal compliance and specialized V1.1 features remain OPEN.

## LIVE Web release verification (executed)
- Reviewed source Main SHA: `93d1e95b18f7877b97e44685348ec8bbcfaa9536`. Docker image built successfully with exact OCI revision label: `ozzyl-billing:v11-06-device-93d1e95-20261204`. Previous `ozzyl-billing:v11-15-po-handoff-139ffd1-20261204` image retained for rollback.
- Reused existing guarded image-only Compose release runner as `scripts/v11-06-hardware-image-only-release.mjs`, paired with `ops/releases/v11-06-device-93d1e95.image.yml`. Prior app had **15** canonical Compose overlays; only the new `services.app.image` value differs. No schema migration, environment, network, volume, finance writer or other service config change.
- Preflight `node --import tsx scripts/v11-06-hardware-image-only-release.mjs --dry-run` → **`V11_HARDWARE_IMAGE_DRY_RUN_PASS`**, 237 applied immutable migrations and exact checksums, healthy App/Postgres, verified encrypted paired DB/media recovery marker latest **2026-12-04T04:18:18.237Z**, exact image provenance and rollback image.
- Authorized `OZZYL_V11_HARDWARE_DEPLOY=YES node --import tsx scripts/v11-06-hardware-image-only-release.mjs --deploy` → **`V11_HARDWARE_IMAGE_RELEASE_PASS`**, App healthy, original PostgreSQL container unchanged, Compose invariant PASS, synthetic anonymous Owner endpoint denied 401, public storefront parity PASS.
- Post-release `docker inspect` confirms expected running image, exact OCI revision and **healthy**. Independent `node --import tsx scripts/storefront-live-ledger-readonly.ts` confirms `SOURCE_LEDGER_MATCH` **237/237** with zero mismatch/pending. `node scripts/v11-02-live-storefront-public-readonly.mjs` confirms `LIVE_STOREFRONT_PUBLIC_PARITY_PASS`: 2/2 expected published products, disabled shop 404.
- Repeated deploy invocation → **`V11_HARDWARE_IMAGE_ALREADY_LIVE_PASS`**, `productionChanged:false` (no extra app restart).
- Web diagnostic feature is **LIVE**. Real USB/BLE/ESC-POS/scanner and authenticated on-device merchant tests **not performed**; QA APK v16 stays local debug-only, not Production-signed Android/Play release.
