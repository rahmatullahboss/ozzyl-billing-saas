# OPS-06 — V43 Android signing readiness (2026-12-07)

Scope: actual existing release signing guard and disposable signed build on local pcare. Base Main `d7e06d0d7c03661ef5fcf54042c26b7849e14ed7`, tested task `686bcb20e75c4b3fe74aba24c6141f62c95d51ee`. Existing application runtime and exact previously verified debug APK unchanged.

## Actual QA

- Checked presence only (never printed values) of the four owner-controlled Android signing variables; none configured in this session. No production signing key used or created.
- Negative case: `:app:verifyOzzylReleaseSigning` correctly rejected missing credentials with `OZZYL_RELEASE_SIGNING_INCOMPLETE`, exit 1 as expected.
- Reused `scripts/mobile-android-signing-disposable-qa.mjs` with an explicit test-only opt-in, pcare hostname check, GitHub Actions/Codespaces denied, real owner signing variables required absent. Generic managed-terminal CI marker does not obstruct local pcare QA. Gradle offline/max-workers=2 uses local dependency cache.
- Command: `env NODE_ENV=test A00_ANDROID_SIGNING_DISPOSABLE_QA=YES ANDROID_HOME=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 node scripts/mobile-android-signing-disposable-qa.mjs`.
- Actual result: exit 0, `A00_ANDROID_DISPOSABLE_RELEASE_SIGNER_PASS`. Existing release Gradle task generated an APK with an ephemeral external QA key, apksigner verified the artifact; key and disposable release APK removed by the harness. Independent readback confirms no release APK retained. Existing v43 debug APK still SHA256 `7772bfaeb445118d48d8e10087eb7003dec9b8ccde66be9996e495202ecfddc6`.
- Current production read-only probe: `G07_G08_SYSTEMWIDE_LIVE_CONFIRMED`, app/PG healthy, 262 migration receipts, ALL_SHOPS and both compiled/runtime flags true, no allowlists, restricted settings writer configured, anonymous requests denied 401. No production write/deploy.

## Owner-controlled release continuation

Engineering signing flow verified. Production publication remains distinct: configure the existing secure operator environment with the legitimate external release/upload key (or establish a new owner-controlled key only if no previous signing identity exists). Do not substitute the disposable or debug key, and do not expose secrets through chat or Git.

Required variable names: `OZZYL_ANDROID_RELEASE_KEYSTORE_PATH`, `OZZYL_ANDROID_RELEASE_STORE_PASSWORD`, `OZZYL_ANDROID_RELEASE_KEY_ALIAS`, `OZZYL_ANDROID_RELEASE_KEY_PASSWORD`. Confirm package signing identity compatibility with any existing installed/distributed production package and choose the intended distribution channel. Use normal shared-source build/sync/preflight, then `:app:assembleRelease` for APK and/or `:app:bundleRelease` for intended Play distribution, verify artifact and record checksums. AAB, actual production-signed APK, public distribution and physical phone/scanner/printer remain unverified/not performed. Do not generate a new production identity merely to bypass missing credentials. This does not block existing web/backend system-wide operation, and no individual shop activation is required.

[Prior real native inventory QA](POS-OPS06-NATIVE-REAL-INVENTORY-20261207-BN.md) · [Shared source release runbook](mobile/WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md)
