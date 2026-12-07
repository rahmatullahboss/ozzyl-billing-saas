# OPS-06 — System-wide inventory Android internal QA (2026-12-07)

Scope: existing shared React/Vite + Capacitor application, Android version bump, focused bundled catalog UI QA. No duplicate Android inventory implementation. Base Main `d614af6a69f381255d6e5591c9ea97f9f3bea61d`; built source `b9e549092e7eb60fd61b3d9222cd6613049e531c`; bundled UI test candidate `3ca3060cd7f5f8392dcc6a37b8b82de2f2f406a6` (only tests after build). Existing production backend already G07/G08 ALL_SHOPS and remains unchanged.

## Internal debug artifact

- Package `com.ozzyl.billing`, versionCode 43, versionName `1.2.40-systemwide-inventory-qa.20261207`.
- Local artifact (retained evidence worktree): `/data/pos/pos-ops06-systemwide-android-20261207/android/app/build/outputs/apk/debug/app-debug.apk`.
- Size 30,809,408 bytes; SHA-256 `7772bfaeb445118d48d8e10087eb7003dec9b8ccde66be9996e495202ecfddc6`.
- `npm ci --offline`, `npm run mobile:android:sync` (TypeScript + Vite + server build, Capacitor portable config 3 modules), package preflight PASS. No remote WebView preview, no mixed content. First Gradle invocation hit 120-second tool timeout; retry `ANDROID_HOME=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./android/gradlew -p android --offline --no-daemon --max-workers=2 :app:assembleDebug` BUILD SUCCESSFUL, 112 tasks.
- SDK36 aapt package/version verified; apksigner v2 verified, one signer (debug only). APK's 126 packaged Web files byte-identical to dist/web; StockCycleCounts and ProductVariantManager lazy chunks present. This proves packaging, not a physical device or signed production release.
- `node node_modules/@playwright/test/cli.js test --config browser-tests/inventory-capacitor-bundle.mock.config.ts`: 2/2 real Chromium PASS, 390px and 1280px. Browser loads actual synced Capacitor assets (byte-matched to APK) with synthetic API responses; both controls visible for Owner when available, independent OFF hides only relevant control, failed availability hides both. No live accounts, writes, or external network.
- ADB found no connected device or emulator. No device installation, native bridge/emulator run, scanner/printer or real merchant UAT performed. No external owner signing, public Play release, or APK publication attempted. Internal debug artifact retained locally; not for production users. Existing production app/PG remain healthy.

## Release disposition

Version/build and bundled UI verification complete; normal owner-controlled production signing/update distribution and physical-device verification remain separate. No server redeploy or new database migration required. Do not reopen pilot or add shop-level activation approval. Retain built worktree for evidence/artifact custody; no forced cleanup.

[System-wide live release](POS-OPS01-G07G08-SYSTEMWIDE-LIVE-20261207-BN.md) · [Master tracker](POS-MASTER-TRACKER-BN.md).
