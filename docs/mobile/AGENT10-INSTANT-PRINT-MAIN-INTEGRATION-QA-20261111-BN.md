# Ozzyl Billing Agent 10 — Instant Print + Android PrintManager A00 Integration Handoff

**তারিখ:** ১১ নভেম্বর ২০২৬ (Asia/Dhaka)  
**Source QA status:** `LOCAL_SOFTWARE_QA_PASS` | **Release state:** `HOLD_REAL_HARDWARE_AND_PLAY_SIGNING`  
**Module owner:** Agent 10 (G17 native hardware, printing, scanner bridge). Agent 03 owns Global Invoice Maker document logic. A00 retains final integration/release authority.

## Source identity, branch isolation ও scope

| Evidence | Exact identity |
| --- | --- |
| Canonical remote `main` reviewed | `6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df` |
| Original Instant Print/Capacitor QA source | `e359664c70d798fcffee4f3df45f29874547da77` |
| **Combined source tested in local QA** | **`7d5bc3a344673346808e77a60ff05687abb512eb`** |
| Task branch | `task/agent10-instant-print-main-reconcile-20261111` |
| Android app package | `com.ozzyl.billing`; versionCode `1`; versionName `1.0`; minSdk `24`; targetSdk `36` |

The old source and main diverged, so no force merge was used. A new task branch started from verified main; only the candidate's related files, plus small localized navigation/test repairs and the private-cache Android system-print adapter, were ported. Current main's i18n, RI, Dealer, billing and Fastify/PG18 code was retained. **No new backend, second POS/invoice engine, migration, database or Bluetooth driver.** No code is merged to `main` by this handoff and no production operation was executed.

### Reuse map and behavior

1. **One React/Vite/Capacitor client:** `web/main.tsx`, `web/MobileAppNavigation.tsx`, `web/retail/app-location.ts`, `web/i18n.tsx` integrate `/app/instant-print` with localized Bengali/English navigation.
2. **Five explicitly informational tickets:** `shared/instant-print-contract.ts`, `web/InstantPrintWorkspace.tsx`, `web/instant-print-thermal.ts`. Doctor Token, Queue Token, Pickup Slip, Service Job and General Ticket use caller-entered references. They are **not** confirmed doctor appointments, queue issuance, payment proofs, fiscal invoices or health records; no server financial posting from these tickets.
3. **Existing native Classic SPP and browser BLE:** `web/native-classic-printer.ts`, `NativeClassicPrinterControls.tsx`, `web/bluetooth-printer.ts`, `OzzylClassicPrinterPlugin.java`. They reuse `receiptEscPosCommands` raster and 4096-byte native chunks. Paired SPP device/user selection; no automatic replay of potentially partially printed data.
4. **PDF and Android Share Sheet:** `web/instant-ticket-pdf.ts` produces bounded one-page PDF dimensions for POS58/80, A4/A5/Letter while preserving Bengali conjuncts as raster; `web/native-file-export.ts` uses Capacitor private Cache and explicit user share. Old exact ticket filenames age out on a **later** export after 24h; never claim automatic background deletion. Copies in other apps are outside the app's control.
5. **New minimal direct Android PrintManager:** `OzzylSystemPrintPlugin.java`, `OzzylSystemPrintPolicy.java`, `web/native-system-print.ts`; registered in `MainActivity.java`. Uses the **same private PDF cache** as Share Sheet; validates exact `ozzyl-ticket-<13-digit-timestamp>[-8-hex].pdf` basename, canonical parent folder, 12 MiB cap and PDF header. Rejects arbitrary paths/URLs, unsupported media labels and background printing. `PrintManager` opens only on an explicit click and reports **dialog opened**, never “printed successfully.” Android OS/print-service decides printer compatibility. No Bluetooth transport created.
6. **Stock barcodes/scanner:** existing CameraX/ML Kit, `OzzylNativeScannerPlugin.java`, `web/retail/native-scanner-cart.ts` reused; real checkout remains server-authoritative after validation.

## Fresh local QA at combined source `7d5bc3a...`

| Gate | Verified result |
| --- | --- |
| `npm run typecheck` | PASS |
| Nine targeted TypeScript/JavaScript test files for ticket/PDF/raster/label/native Classic/file-export/scanner/release policy | **33/33 PASS, 0 FAIL** |
| `npm run mobile:android:sync` (includes React/Vite + Fastify build) | PASS; web assets bundled in Capacitor |
| `npx playwright test browser-tests/instant-print.spec.ts` | **1/1 PASS**, Bengali/English, nonfinancial semantics, Print/PDF |
| `npx playwright test browser-tests/hardware-self-test.spec.ts` | **1/1 PASS**, exact Bengali digits/accessibility labels |
| Isolated PG18 browser batch 3 (includes BLE receipt) | PASS, temporary QA DB dropped |
| Isolated PG18 browser batch 9 (Hardware Self-Test + BN/EN i18n) | PASS, temporary QA DB dropped |
| Isolated PG18 browser batch 10 (identity + Instant Print) | PASS, temporary QA DB dropped |
| `android/gradlew -p android :app:testDebugUnitTest --tests com.ozzyl.billing.OzzylSystemPrintPolicyTest` | BUILD SUCCESSFUL, policy JUnit executed |
| `npm run mobile:android:qa` | `ANDROID_QA_PASS` Android 15 emulator: cookie restart/synthetic HTTPS session, camera UI, private Share URI |
| `npm run mobile:android:qa:fastify` | `ANDROID_REAL_FASTIFY_QA_PASS` **2/2 instrumentation**, real React WebView + disposable Fastify/PG18, 3 QA invoices, 2 shops, 3 test identities, idempotency/tenant/RBAC, PrintManager control + plugin present, QA DB disposed |
| `npm run mobile:android:release:preflight` | `PACKAGE_CONFIG_PASS` — NOT Play release approval |
| `android/gradlew -p android :app:assembleDebug` | BUILD SUCCESSFUL |
| `android/gradlew -p android :app:bundleRelease` | BUILD SUCCESSFUL; **AAB is unsigned** per `jarsigner -verify` |

**Direct shared-db browser run warning:** An earlier multi-spec direct Playwright run recorded 7/10 PASS and missing receipt dialogs because the shared QA database did not match the current source schema. The same BLE and i18n receipt cases **passed** using the mandatory disposable PostgreSQL 18 runner. The Hardware Self-Test also had pre-existing stale localization test expectations (accessible name, Bangla numerals, selectors), corrected without altering financial code. Never use direct shared-db runs as production certification.

### Exact local artifacts from combined source

- Debug APK: `android/app/build/outputs/apk/debug/app-debug.apk`  
  SHA-256 **`21ab0774880bc41a69a7e394169226baa02734c6bf12c50a5bdd6444759b24bc`**. Internal debug signature only.
- Release bundle: `android/app/build/outputs/bundle/release/app-release.aab`  
  SHA-256 **`1533e65b03e4ade6c6df45ed22003e5d76d6258a435e52b3e7e510d10b0a91d0`**. Bundle compiled but `jarsigner -verify` returned **`jar is unsigned`**. It cannot be submitted as a signed Play release.

These artifacts exist in the designated local QA workspace, not a public downloadable store release. A source ref is not the same as an installed APK update.

## Owner-witnessed physical UAT matrix — **NOT TESTED**

[Issue #11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11) stays OPEN and authoritative. Actual merchant/owner with real selected Android device and printer must sign each case, record model/firmware/connection, paper dimensions, local Bangladesh date/time, expected vs observed (financial amounts in **poisha**), witness initials and redacted photo. Browser mock/emulator evidence must not be represented as paper acceptance.

| ID | Hardware/device acceptance | Current state |
| --- | --- | --- |
| HW01 | Actual 58 mm Classic SPP: Bengali ligatures, numerals, sums, paid/due, feed and reprint | NOT TESTED |
| HW02 | Actual 80 mm Classic SPP: cutter/alignment, disconnect, partially printed receipt, deliberate manual retry | NOT TESTED |
| HW03 | Real A4/A5 print: native Android PrintManager dialog, PDF destination, printer selection, margins/page breaks | NOT TESTED |
| HW04 | 38×25 mm stickers: QR and Code128, 203 DPI quiet zone, scan and ruler-measured physical size | NOT TESTED |
| HW05 | Real continuous camera/hardware scanner: multiple products, repeated scan, ± quantity, abort/return to cart | NOT TESTED |
| HW06 | Printer/scanner suspend/reconnect/retry without duplicate POS invoice or stock mutation | NOT TESTED |
| AND01 | Android permission denial/approval, Back, app background/restore and expired auth session | NOT TESTED on physical device |
| AND02 | User Share Sheet opened → destination PDF readable, Bengali print/embedded bitmap, explicit recipient privacy | NOT TESTED on physical device |
| AND03 | **New PrintManager** on installed APK: print dialog opens, authorized PDF spool, cancel/no printer handling, actual paper | NOT TESTED on physical device |
| AND04 | BLE-only, USB and Wi-Fi printer compatibility separately identified; no blanket support promise | NOT TESTED |
| CASH01–04 | Cash drawer/opening float/payout once/closing witness and real till reconciliation (finance owner) | NOT TESTED |
| SUP01–03 | Supplier refund/AP/recorded-only credit no fictitious payout (finance owner) | NOT TESTED |
| SEC01 | Real Owner/Cashier and foreign-shop isolation with synthetic data | NOT TESTED |

**Important limitations:** The Java system print unit test validates file scope, not that a printer was physically available. Real POS58/80 printing still depends on a compatible paired Classic SPP printer or a compatible Android print service. Real 38 mm label printer support is not certified. No native drawer pulse protocol is certified. PDF print chooser completion or SPP write acknowledgement is **not** physical paper completion.

## A00 integration, Play Store, Data Safety and release HOLD

1. Latest GitHub `main` and this branch are currently in a clean ancestor/ahead relationship (from base `6755a5f...`); recheck exact heads and do non-force review at actual merge time. Independent review of all changed source, permissions and Web/Android routing before allowing a source merge. A00 alone is final release authority.
2. **No public Docker restart, production migration, R2 mutation or Play publication** from this handoff. A new Android APK must be installed to receive bundled React/native changes; web deployment alone does not update installed APKs.
3. Current AAB is **unsigned**; obtain dedicated release keystore securely outside repo, bump versionCode, sign, verify artifact hash and test installation/update on actual devices. `PACKAGE_CONFIG_PASS` is not signing approval.
4. Data Safety/privacy review must cover cookies, customer/recipient names inside user-exported ticket PDFs, 24h cleanup only on a future export, third-party share destinations and any healthcare/doctor ticket content. Verify public privacy/account deletion, App Links, Google Identity/email returns and Play Console declarations before Play submission.
5. Real native .so/16 KB page compatibility, hardware/OS variations, camera, print service, PDF/Share destinations and actual receipt hardware need independent owner-witnessed QA.
6. The `PrintManager` adapter is a **small PDF/Android OS bridge only**; it does not duplicate Classic SPP or BLE code, implement merchant payment, official VAT/EFD invoice, patient appointment booking, remote media upload or an offline financial queue.

**A00 decision:** Review this exact branch, maintain the separate Agent 03 Invoice Maker ownership, and adopt the shared native PDF system print/share interface rather than creating a second printer stack. Leave Issue #11 OPEN pending real witnessed evidence. No Play publication without separate approval.

## Agent 10 follow-up security/reliability gate — 11 November 2026, 22:10+06:00

**Tested source before this document update:** `cd3babd1e45854b097fb5b207aa4753bcef26e4a`.

- **Print job lifetime:** `OzzylSystemPrintPlugin.java` now owns the single-thread PDF spool executor at the `PrintDocumentAdapter`/job level, not the Capacitor plugin level. Android Activity recreation can no longer close the executor via plugin `onDestroy` during a pending print job. The adapter closes/flushes the PDF before reporting `onWriteFinished`, handles cancellation and rejected callbacks without marking print complete, and shuts down in adapter `onFinish`. Actual OS print-dialog cancellation with a physical phone remains a hardware UAT item.
- **Separate feature availability:** `web/native-system-print-availability.ts` checks Android platform **and** `Capacitor.isPluginAvailable('OzzylSystemPrint')`, independently of the Bluetooth Classic plugin; no Android OS-print button in ordinary browser.
- **Regression:** 33/33 native/PDF/scanner/security targeted tests PASS, `browser-tests/instant-print.spec.ts` 1/1 PASS, TypeScript PASS, Gradle `OzzylSystemPrintPolicyTest` PASS, Capacitor React/API build + sync PASS, emulator `ANDROID_QA_PASS`, disposable real Fastify/PG18 Android UI `ANDROID_REAL_FASTIFY_QA_PASS` (2/2), debug APK/AAB compile PASS.
- **Final artifact checksums:** APK `21ab0774880bc41a69a7e394169226baa02734c6bf12c50a5bdd6444759b24bc`; release AAB `1533e65b03e4ade6c6df45ed22003e5d76d6258a435e52b3e7e510d10b0a91d0`. `jarsigner -verify` still reports **jar is unsigned**. Not a Play-ready bundle.
- **Remaining gates:** No real printed paper, hardware permissions, specific printer compatibility or Release Signing/Data Safety owner approval. Issue #11 stays open. A00 must review Draft PR and recheck latest main before any merge. No production deploy or main merge was performed.

## Agent 10 — final PrintDocumentAdapter cancellation / immutable-PDF gate (11 November 2026)

- Exact verified source before documentation commit: `7d5bc3a344673346808e77a60ff05687abb512eb`.
- Reviewed official <https://developer.android.com/reference/android/print/PrintDocumentAdapter> contract: output file descriptor must close and exactly one terminal callback must run after onWrite, including cancellation and I/O failure. Previous early cancellation could leave the descriptor open.
- `OzzylSystemPrintPolicy.snapshotPdf` now verifies strict app-private ticket basename, canonical cache location, PDF header and 12 MiB cap, then snapshots exact bytes before opening Android's PrintManager. Replacing/removing the cache file after a dialog opens **cannot** change that job's PDF content. A later new job still rejects missing/invalid PDFs.
- `OzzylPrintSpoolCopy` is a bounded 8192-byte writer that closes the destination stream before the Android callback and distinguishes `COMPLETED / CANCELLED / FAILED`. Plugin also closes the `ParcelFileDescriptor` on every path, including a rejected executor. A successful spool is only print-data delivery; paper output remains unverified.
- New Android unit test `OzzylPrintSpoolCopyTest` exercises complete write, immediate cancellation, mid-packet cancellation, write error, close failure and invalid document. Expanded `OzzylSystemPrintPolicyTest` exercises immutable cache snapshots, stale/missing files, oversized and truncated input.
- **Fresh gates:** targeted Android Gradle JUnit **PASS**; TypeScript **PASS**; native/PDF/label/scanner JS/TS **33/33 PASS**; Chromium Instant Print + hardware self-test **2/2 PASS**; React/Fastify build and Capacitor Android sync **PASS**; Android emulator **ANDROID_QA_PASS**; real disposable Fastify/PostgreSQL 18 Android E2E **2/2 PASS** (3 QA invoices, 2 shops, replay/RBAC verified); Debug APK and unsigned AAB **BUILD SUCCESSFUL**.
- **Latest final artifacts from this exact source:** debug APK SHA256 `21ab0774880bc41a69a7e394169226baa02734c6bf12c50a5bdd6444759b24bc`, AAB SHA256 `1533e65b03e4ade6c6df45ed22003e5d76d6258a435e52b3e7e510d10b0a91d0`. `jarsigner -verify` still reports **jar is unsigned**. These are local QA build outputs, not downloadable release artifacts.
- **Unchanged release gate:** physical Android PrintManager cancellation/preview/print-service destination, SPP/BLE printer output, 38-mm labels/scanning, signed AAB/Play Data Safety and witnessed Issue #11 acceptance remain **NOT TESTED / HOLD**. No `main` merge, production deployment, cloud mutation or Play publication.

