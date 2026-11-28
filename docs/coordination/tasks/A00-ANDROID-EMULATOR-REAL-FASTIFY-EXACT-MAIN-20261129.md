# A00 — Android current-Main native + real Fastify/PG18 acceptance (isolated)

**Exact source SHA:** `ee752d94cb75b4872d2de4195496f18bf20e8cfd` (verified origin/main and local checkout; unchanged product source throughout). **Date:** 2026-11-29 Asia/Dhaka. **Deployment:** no Production deploy, no Production migration, no merchant data writes.

## Fresh exact-SHA Android evidence

Created a **new** dedicated AVD `ozzyl_a00_ee752d94_qa` using already-installed Android 35 Google ATD x86_64 image/KVM (serial `emulator-5584`). Original `mfs_e2e_api35`, `ozzyl_agent03_p1_qa`, `ozzyl_billing_cap8_qa` were not modified or used. Synced Android assets from current Main with `npm run mobile:android:sync` (exit 0) and ran `npm run mobile:android:release:preflight` (PACKAGE_CONFIG_PASS).

Command:
```sh
ANDROID_HOME=/opt/android-sdk OZZYL_ANDROID_QA_EMULATOR=emulator-5584 npm run mobile:android:qa
```

Exit 0, **11/11 instrumented PASS** on the fresh AVD: restart-persistent cookie (2), native HTTPS login/session/logout/expiry token redaction, private PDF share URI, USB host/transport and bundled WebView discovery without physical printer (2), camera product-list/keyboard layout, visible login/public API, guest draft persistence after WebView restart, public-route-only guest print/share and explicit Android system document-picker consent. Offline Gradle Android debug APK and AndroidTest APK were rebuilt and installed only in fresh QA AVD. The test's final Android summary says no physical printer or actual merchant UAT is tested.

## Real authenticated Android → Fastify/PostgreSQL acceptance

Command:
```sh
ANDROID_HOME=/opt/android-sdk OZZYL_ANDROID_QA_EMULATOR=emulator-5584 \
 OZZYL_ELECTRONICS_DISPOSABLE_QA=YES NODE_ENV=test \
 node scripts/verify-electronics-disposable-pg18.mjs android-real
```

Exit 0 and `A00_ANDROID_REAL_FASTIFY_EVIDENCE`:
```json
{"status":"ANDROID_REAL_FASTIFY_QA_PASS","androidInstrumented":"2/2","verifiedUsers":3,"isolatedShops":2,"postedInvoices":3,"idempotency":"one invoice per owner/cashier/UI request","access":"cross-tenant+cashier denied","noProductionChanges":true}
```

`A00_ELECTRONICS_DISPOSABLE_PASS suite=android-real nativePG18=true` and `A00_ELECTRONICS_DISPOSABLE_CLEANED suite=android-real` both observed. Uses temporary isolated PG18, actual Fastify and native Android transport with synthetic identities. No live customer or payment write, nor real external provider. Backend positive invoice count and negative cross-shop/cashier/idempotent attempt evidence are real disposable tests, not mock-only assertions.

## Cleanup and release boundary

`adb -s emulator-5584 emu kill` succeeded; dedicated AVD deleted by `avdmanager delete avd -n ozzyl_a00_ee752d94_qa`, and AVD listing reverted to its three original names. Disposable PG18 was automatically removed. Local Git worktree clean. No full V1 certification, no physical Android 10 scanner, Bluetooth/USB POS58/POS80 printer, real operator cashier/stock handover, signed production keystore, or merchant witnessed acceptance. These cannot be marked PASS from emulator evidence. Actual 145 proposed forward migrations remain review-only and Production DB remains at canonical installed 72.
