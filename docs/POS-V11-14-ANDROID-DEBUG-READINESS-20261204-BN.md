# POS V11-14 — Capacitor Android QA Package Acceptance (2026-12-04)

**Status: DEBUG_APK_BUILT + PACKAGE_CONFIG_PASS, not Play/Production release.** This document records an actual build from the canonical Fastify/PostgreSQL/React+Capacitor source; no second Android app/backend, merchant financial write, private signing credential, production deployment or app-store publication.

## Scope and changes
- Version reservation in existing `android/app/build.gradle`: `versionCode 12 → 13`, `versionName 1.2.9-usb-qa.20261126 → 1.2.10-v11-qa.20261204`. This is internal QA only. Package ID remains `com.ozzyl.billing`.
- Reuses existing `npm run mobile:android:sync` and `scripts/mobile-normalize-capacitor-settings.mjs`. Same `dist/web` bundle is embedded inside Capacitor Android; no remote website code URL in privileged WebView.
- The checkout initially lacked the generated `android/app/src/main/assets/capacitor.config.json`, so the preflight correctly refused before sync. Existing sync produced bundle, generated configuration and 3 portable Gradle plugin paths; no new plugin or Android framework added.
- The initial Gradle debug build lacked `ANDROID_HOME` even though host SDK exists at `/opt/android-sdk`. Re-running with `ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk` succeeded; no persistent Gradle/local.properties change or SDK download.

## Actual verification
- `npm run mobile:android:sync` → Vite/TypeScript/API build PASS, Capacitor copy/update PASS, `PORTABLE_CAPACITOR_SETTINGS_PASS` with 3 matching native plugins.
- `npm run mobile:android:release:preflight` → `PACKAGE_CONFIG_PASS`: expected app ID, bundled Web assets, no remote WebView, Android data backup/cleartext disabled, safe FileProvider.
- `node --test tests/mobile-capacitor-settings-portable.test.mjs` → **3/3 PASS**.
- `ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk ./gradlew :app:assembleDebug --offline --no-daemon` → **BUILD SUCCESSFUL**. Confirmed again after version bump.
- `/opt/android-sdk/build-tools/36.0.0/aapt dump badging` → package `com.ozzyl.billing`, **versionCode 13**, **versionName 1.2.10-v11-qa.20261204**, minSdk 24, targetSdk 36.
- `/opt/android-sdk/build-tools/36.0.0/apksigner verify --verbose` → **PASS**, one signer, v2 APK signature valid. This is a **debug key**, not a Production release signer.
- Built local private QA artifact: `android/app/build/outputs/apk/debug/app-debug.apk` (30,755,752 bytes). SHA-256: `cee00d4387f10e0737d17d9b7fd6cb08d7ef5a0545d690a81d51e8fca32f90af`.
- `/opt/android-sdk/platform-tools/adb devices -l`: **no connected Android device/emulator**; actual installed-launch/device/USB/BLE/camera QA not performed.
- Generated binaries and SDK-specific build outputs are ignored locally and **must not** be committed to source. Do not send this debug APK to merchant financial users as a Production release.

## Explicit remaining gates
A real target Android handset with printer/scanner for login, session, native camera, HID, USB ESC/POS, BLE/Classic print and local offline lifecycle; verified recovery when process killed; preflight + build from exact source + real-device smoke; secure owner-keystore release signing (`OZZYL_ANDROID_RELEASE_* ` variables supplied privately); versionCode/signing certificate compatibility and actual authorized Play/test track distribution. No unaudited OTA changes to native/JS bridges.

Android V11-14 code packaging readiness advanced, but **Production-signed AAB, app store publication and physical device acceptance remain OPEN**.
