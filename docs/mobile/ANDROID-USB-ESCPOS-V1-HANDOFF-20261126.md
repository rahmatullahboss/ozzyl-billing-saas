# Ozzyl Billing — Android USB Host ESC/POS V1 implementation and A00 handoff

**Source integration base:** `005b9e16ab17ae34946c086d095d519479102acb`

**Task branch:** `task/mobile-usb-escpos-v1-20261126`

**Status:** USB software implemented; physical merchant OTG/POS58/POS80 and production signing remain separately gated.

## Reuse map and changes

- Existing React + Capacitor + Fastify/PostgreSQL application remains authoritative. No new billing endpoint, receipt renderer, ledger, migration, receipt database, offline queue or SMS behavior.
- Existing `web/thermal-receipt.ts` / `web/escpos-raster.ts` generate the exact shared Bangla/English POS58 (384 dots) and POS80 (576 dots) bitmap. `nativeEscPosChunks` in `web/native-classic-printer.ts` is now shared by **Bluetooth Classic and USB**; 4096-byte boundaries and cut-mode policy remain unchanged.
- `android/app/src/main/java/com/ozzyl/billing/OzzylUsbPrinterPlugin.java`: USB Host discovery, class 7/vendor-class Bulk OUT interface filtering, explicit device ID selection, foreground Android permission request, bounded bulk writes with partial-ack offset management, disconnect and error closure. USB acknowledgment is not physical print proof.
- `OzzylUsbPermissionReceiver.java` uses an **explicit, immutable PendingIntent** to receive the system USB permission result; receiver is manifest-declared, non-exported. The granted device identity, vendor/product and `UsbManager.hasPermission` are rechecked before opening; a missing permission response expires after 30 seconds rather than leaving the UI indefinitely busy.
- `OzzylUsbPacketPolicy.java`: pure 1–4096 byte validation and monotonic partial-transfer bounds, no resend on zero, negative or uncertain transfer.
- `android/app/src/main/AndroidManifest.xml`: optional `android.hardware.usb.host` (does not exclude phones lacking OTG); Android app ID, TLS, backup and Bluetooth permissions unchanged.
- `MainActivity.java` registers `OzzylUsbPrinter` without replacing `OzzylClassicPrinter`, `OzzylSystemPrint` or native scanner/auth plugins.
- `web/native-usb-printer.ts` and `web/NativeUsbPrinterControls.tsx`: native bridge, explicit device selector, permission/connect/disconnect, single-flight print, progress, conservative attempted-receipt identity, **manual confirmation before another copy**, cutter default OFF, informative partial print warning. Vendor-class devices require hardware ESC/POS confirmation.
- `web/NativeClassicPrinterControls.tsx` renders the USB panel within **existing receipt printer settings** (used by both posted invoices and Instant Print). `web/InstantPrintWorkspace.tsx` supplies stable ticket identity. No separate checkout/page.
- Android debug QA version bumped to **versionCode 12**, **versionName 1.2.9-usb-qa.20261126**, package `com.ozzyl.billing`.

## Software evidence (26 November 2026)

- `npm ci --offline --no-audit --no-fund`: PASS, 333 packages.
- `npm run typecheck`: PASS.
- `node --import tsx --test tests/native-usb-printer.test.ts tests/native-usb-printer-ui.test.ts tests/native-classic-printer.test.ts tests/escpos-raster.test.ts tests/receipt-cut.test.ts tests/receipt-qr.test.ts`: **21/21 PASS**, zero failed, including permission manifest, explicit selection UI, no-retry, POS58/POS80 QR and Classic/BLE compatibility.
- `npm run mobile:android:sync`: PASS — Vite + API build and bundled Capacitor assets.
- `npm run mobile:android:release:preflight`: PASS — bundled assets and fail-closed WebView configuration.
- `ANDROID_HOME=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew --offline --no-daemon :app:testDebugUnitTest --tests com.ozzyl.billing.OzzylUsbPacketPolicyTest :app:assembleDebug :app:assembleDebugAndroidTest`: **BUILD SUCCESSFUL**. Final independent JVM report: **2/2 PASS**, zero skipped, failed or errored.
- `npm run mobile:android:qa`: **11/11 PASS** on Android API 35 `emulator-5560`, including two USB Host smoke cases (non-exported permission receiver plus actual bundled WebView→native USB `listAttached` call), native cookie/session, HTTPS transport, sharing, CameraX layout, login and guest invoice instrumentation. **No USB printer attached to emulator**; no merchant checkout performed.
- `aapt dump badging android/app/build/outputs/apk/debug/app-debug.apk`: package `com.ozzyl.billing`, **versionCode 12**, `1.2.9-usb-qa.20261126`, minSdk **24**, targetSdk **36**. Debug APK SHA-256: `8dad80eceb830be32557e5db29cdd2eeddd9bf73c98b4569b3046f3d74279692`. This is a debug QA artifact only, **not** signed production distribution.

## Physical/merchant acceptance (NOT represented as software PASS)

1. **Android 10 (API 29)** actual USB OTG-capable device: clean install/update and install signature continuity, phone OTG settings/power and permission allow/deny/regrant.
2. Real **USB printer class 7** and, if required, a known ESC/POS **vendor-class 255** POS58 and POS80 printer: device discovery, explicit device choice, reconnect/disconnect, unplug during packet, resume only by deliberate new action, unknown interfaces excluded.
3. Real Bangla/English paper output with different customer name lengths, QR decoding, totals, cutter OFF/FULL/PARTIAL only on supported printer, readability of 384/576-dot raster. Capture anonymized paper photos, make/model, VID:PID and interface/endpoint class.
4. Trigger an uncertain/partial USB print to confirm **no automatic resend**, receipt check warning, explicit manual reprint confirmation.
5. Regression on one Bluetooth Classic SPP printer, one BLE GATT printer where supported, and Android system print to show no regressions.
6. Owner-controlled production signing key: certificate continuity, versionCode, release APK/AAB signature verification, clean install and upgrade, distribution approval. **Never store/share keystore or passwords in repo.**

## Rollback, integration and release boundaries

- A00 exclusively merges this task branch after review and re-runs affected combined-SHA gates. This patch has **no database migration**, no provider/merchant credentials and no production SQL.
- Roll back this isolated branch to base `005b9e16` if USB QA fails; existing Bluetooth Classic/BLE/system print remain the previously integrated transports.
- Installed Android bundles do not update from web Docker deployment: release requires a new approved signed APK/AAB.
- Production Docker deploy, SMS activation, merchant billing writes, physical printer proof and Play Store publication are **not authorized by this handoff**.
