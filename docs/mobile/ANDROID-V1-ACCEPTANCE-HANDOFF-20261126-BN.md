# Ozzyl Billing — Android V1 acceptance handoff (26 November 2026)

**Source candidate:** `b0ebb2b31cf3b5c23ab1cb12f340e20af13f9572`

**Owner:** Mobile Agent, isolated `task/mobile-v1-acceptance-20261126`

**Scope:** Existing React/Vite + Fastify/PostgreSQL + Capacitor app, no new checkout or backend, SMS disabled, no production deployment.

## Exact-source reuse and executable evidence

| Capability / gate | Existing implementation | Disposition at this branch |
| --- | --- | --- |
| Android package/Android 10 source compatibility | `android/variables.gradle` minSdk 24; `android/app/build.gradle` app ID `com.ozzyl.billing` | **SOURCE PASS / RUNTIME BLOCKED**: API 29 is supported by minSdk; no connected Android 10 physical device or API-29 emulator was tested |
| Secure native login and checkout | `web/native-api-bridge.ts`; `OzzylNativeHttpTransport.java`; `scripts/verify-android-real-fastify.mjs` | **SOURCE TEST PASS / CURRENT-SHA NATIVE BLOCKED**: source-level API/idempotency tests pass; exact-candidate Android+authenticated Fastify/PG18 instrumentation not executed without connected emulator and isolated PG18 wrapper |
| Barcode, camera, quantity, serial-related source contracts | `OzzylNativeScannerPlugin.java`, `OzzylCameraActivity.java`, `web/NativeCameraScanner.tsx`, `web/retail/native-scanner-cart.ts`; existing EAN/QR/MUS code | **SOFTWARE PASS / DEVICE BLOCKED**: native scanner tests pass; actual physical camera, HID device and serial-label scanning not demonstrated |
| Bluetooth Classic SPP and BLE thermal print | `OzzylClassicPrinterPlugin.java`, `web/native-classic-printer.ts`, `web/bluetooth-printer.ts` | **SOFTWARE PASS / PRINTER BLOCKED**: encoding, chunk bounds, duplicate-reprint protection, cut-mode tests pass; actual Bluetooth printer output not observed |
| USB ESC/POS thermal print | Existing native Classic printer explicitly excludes USB; no Android USB host transport in source | **INTERNAL GAP / NOT IMPLEMENTED**: Android system print/PDF does not certify direct USB ESC/POS. Requires reviewed USB-host adapter or an approved USB printing provider, then real-device test |
| POS58/POS80 Bangla/English receipt | `web/thermal-receipt.ts`, `web/escpos-raster.ts`, `web/InvoiceTemplates.tsx`, `web/NativeClassicPrinterControls.tsx` | **SOFTWARE PASS / PAPER BLOCKED**: shared raster, receipt QR, photo templates and preview/print parity tested; print-head scaling and Bangla output need POS58/POS80 paper proof |
| Release packaging and signing | `scripts/mobile-release-preflight.mjs`; `android/app/build.gradle`; `capacitor.config.ts` | **PACKAGE CONFIG PASS / SIGNED APK BLOCKED**: guarded local web assets bundled; Gradle native build was unable to finish within the connector execution limit; release signing config/keystore and signed artifact absent |
| Ozzyl branding | `capacitor.config.ts` app name Ozzyl Billing, `AndroidManifest.xml` Ozzyl drawable reference, bundled Ozzyl assets | **SOURCE PRESENT / OWNER APPROVAL NOT VERIFIED**: package/display identity present; no separate owner-approved binary asset attestation or installed-device icon review |

### Commands executed on isolated worktree

1. `npm ci --offline --no-audit --no-fund` — **PASS**, 333 packages.
2. `npm run mobile:android:sync` — **PASS** (TypeScript, React/Vite and bundled Fastify build, Capacitor asset/plugin sync).
3. `npm run mobile:android:release:preflight` — **PASS**, `PACKAGE_CONFIG_PASS` after sync (configuration only, not release certification).
4. `node --import tsx --test tests/native-api-bridge.test.ts tests/native-camera-scan.test.ts tests/native-scanner-batch.test.ts tests/mus-a00-scanner-units.test.ts tests/native-classic-printer.test.ts tests/escpos-raster.test.ts tests/receipt-cut.test.ts tests/receipt-qr.test.ts tests/print-profile.test.ts tests/native-system-print-availability.test.ts tests/g10-web-android-client.test.ts` — **54 PASS, 0 FAIL**.
5. `npx playwright test --config browser-tests/receipt-ui-only.config.ts` — **10 PASS, 0 FAIL** after test-only repair. No real API/database in this harness.
6. `/opt/android-sdk/platform-tools/adb devices -l` — **0 connected devices**, therefore no fresh Android runtime attestation.
7. Android Gradle JVM test attempts `:app:testDebugUnitTest --tests com.ozzyl.billing.OzzylApiPolicyTest` — **NOT CERTIFIED**, both runs timed out after 120 seconds; never count as PASS.

### Reproduced test-harness correction

`browser-tests/print-raster-legibility.spec.ts`: receipt-only harness replaces unrelated login API requests. On POS58 the long synthetic customer name is correctly wrapped into multiple canvas `fillText` calls; the original test erroneously required adjacent words inside a **single draw call**. The corrected assertion still requires the **complete full name in draw order**, preserves cashier and printer-dot/font/bitmap assertions and does not change renderer/financial code. Full isolated receipt suite is now green.

### Historical evidence reused, not re-labeled as current-SHA proof

- `docs/mobile/CAPACITOR-ANDROID-UI-E2E-20261111-BN.md`: earlier 2/2 real native+Fastify+PG18 instrumentation, 3 disposable invoices, cross-shop and replay denial.
- `docs/mobile/ANDROID-MULTI-PRODUCT-CAMERA-SCANNER-20261111-BN.md`: earlier native camera and shop-scoped barcode emulator tests.
- `docs/mobile/THERMAL-SINGLE-RASTER-PARITY-20261115-BN.md`: earlier web raster/Android debug evidence, explicitly **not** physical paper acceptance.

These historical observations can support unchanged contracts; they do **not** establish this exact commit's Android device run or signed-release status.

## A00 handoff / outstanding actions

1. Treat task branch as **test-harness + evidence handoff**, **not an Android V1 release approval**. Apply only reviewed delta; no migration, billing/stock/auth writer or SMS changes.
2. On a connected **Android 10 (API 29)** device/emulator, run `npm run mobile:android:qa` after fresh sync, then isolated `npm run mobile:android:qa:fastify` with the mandatory disposable PG18 wrapper and opt-in flags. Do not aim tests at merchant production.
3. Assign the currently missing **USB ESC/POS Android host transport** a bounded implementation/review task; reuse the existing thermal receipt raster, explicit per-device selection, single-send and no-automatic-retry contracts. Validate on actual USB OTG thermal printers.
4. Physically check barcode/serial, camera, POS58/POS80 Bangla and English, Bluetooth Classic/BLE, USB printing, cut mode and duplicate confirmation. Capture anonymized device model/API, printer make/model/connection, photos of synthetic receipts and exact package SHA.
5. Create **signed release APK** only through owner-controlled signing credentials, verify signing certificate/upgrade compatibility, versionCode, installed package identity, clean install and safe update on Android 10. Never store/share keystore or credentials in source or QA reports.
6. Re-run affected native checks and freeze a combined exact SHA under A00; no production deployment and no public distribution before physical/merchant signoff.

**Final verdict:** local source and receipt software gates PASS; **Android V1 release acceptance = HOLD** pending current-SHA native/Fastify instrumentation, USB implementation, physical device/printer UAT, and signed installation proof.
