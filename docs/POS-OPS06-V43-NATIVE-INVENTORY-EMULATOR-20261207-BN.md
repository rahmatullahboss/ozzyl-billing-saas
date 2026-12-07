# OPS-06 — V43 Android native inventory emulator acceptance (2026-12-07)

## Scope and identity
Prior internal v43 package unchanged: `com.ozzyl.billing`, versionCode 43, versionName `1.2.40-systemwide-inventory-qa.20261207`, SHA-256 `7772bfaeb445118d48d8e10087eb7003dec9b8ccde66be9996e495202ecfddc6`. Package originally built at `b9e549092e7eb60fd61b3d9222cd6613049e531c`; new instrumentation-only source `d08d4e4681bb780688de6933b623d06529d80591`, no production code/asset change. Main base `0538057b9f117f062674d2b1d44fa64edc34eb79`.

## Actual execution
- No connected devices initially. Existing local dedicated `ozzyl_billing_cap8_qa` AVD; KVM usable. Started own emulator-5560, read-only/no-snapshot/headless, verified AVD name and boot completion, installed unchanged debug APK + test APK. Reset only the disposable emulator's app/test data; no real device or merchant data touched.
- Offline Gradle `:app:testDebugUnitTest :app:assembleDebugAndroidTest` initial 120-second tool timeout; retry with max-workers=2 succeeded. XML readback: **28/28 JVM tests PASS**, 10 suites, zero errors/failures/skips.
- Actual ADB instrumentation: **6/6 PASS**, exact installed v43: native login page + public config HTTP 200 and unauthenticated /me 401; USB manifest/discovery without printer (2 tests); camera layout; synthetic HTTPS session transport; native PDF share. No production account login/write.
- Added focused instrumentation method to existing `OzzylStartupUiTest`, wired into existing `verify-android-emulator.mjs`; actual installed WebView uses synthetic API intercept confined to test code, no production credential or mutation. Owner login UI simulated, both G07/G08 catalog controls visible, navigation/readback with independent disable hides only intended feature, 503 hides both. `:app:assembleDebugAndroidTest` PASS, dedicated instrumentation **1/1 PASS**. Total newly executed emulator tests **7/7**. Earlier Chromium bundled checks and isolated PG18/HTTP evidence reused.
- Stopped only own verified read-only AVD. Production Docker/PG health checked; system-wide activation unchanged. No migration, server deployment, signing or production financial mutation.

## Remaining
Physical Android device, attached scanner/printer and owner signing/public package distribution not verified. Real merchant authenticated business workflow on a native phone not claimed; synthetic test is not real merchant acceptance. Public release is not performed. No per-shop activation or extra approval requirement; current Web/Backend remains system-wide live. No new runtime APK needed for this test-only change.

[Prior v43 build receipt](POS-OPS06-SYSTEMWIDE-INVENTORY-ANDROID-20261207-BN.md) · [System-wide live receipt](POS-OPS01-G07G08-SYSTEMWIDE-LIVE-20261207-BN.md)
