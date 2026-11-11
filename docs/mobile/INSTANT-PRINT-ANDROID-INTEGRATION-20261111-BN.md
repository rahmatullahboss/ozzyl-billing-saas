# Ozzyl Billing — Instant Ticket + Existing Capacitor Android Integration QA
**Date:** 2026-11-11 (Asia/Dhaka) · **Status:** Internal/local QA candidate only; not merged to main or deployed.

## Source reconciliation
- Initial main source: `a1dbb0e8e190505966801dddb7088637471befdf`; further merged the newer `main` at `1c9997e9c4b011d3c329d1b75f681317e48d821c` using non-force, conflict-free Git merge `1b39bd30e40bc2e9e23e3fdb17debc5f5b4452da`. The upstream main now contains the Capacitor Android branch independently; do not duplicate or overwrite that work.
- Existing Instant Print: `task/reuse-invoice-instant-print-20261111` at `94abd04a841fa4cda2ea39511d19911dd0f99926`.
- Existing Android Capacitor: `task/capacitor-android-shell-20261110` at `162ed90390e77a45728210b3ee89d3e2add1191b`.
- New isolated combined Integration branch is based on these three exact sources. Merged without file conflicts; existing Android Java SPP driver and existing Fastify/PostgreSQL fiscal endpoints remain unchanged.

## What this integration actually adds
1. `web/native-classic-printer.ts`: a new `printClassicCanvas(canvas)` helper shares the **same `receiptEscPosCommands` raster codec, 4,096-byte native SPP chunking, non-retrying write and user-selected paired printer** as existing POS receipt printing. `printClassicReceipt()` is now a wrapper over the shared helper. No extra Bluetooth driver or native plugin.
2. `web/NativeClassicPrinterControls.tsx`: accepts either an existing server invoice or an explicit ticket canvas factory; the same established pairing, connect/disconnect, progress, partial-print warning and manual retry controls remain.
3. `web/InstantPrintWorkspace.tsx`: on Android Capacitor, use existing Classic SPP control for 58/80mm Doctor, Queue, Pickup, Service and General information tickets; in web Chrome, preserve existing BLE POS and browser Print/PDF. Do not imply these manual references are scheduled appointments or payment receipts.
4. `web/instant-ticket-pdf.ts`: raster-embeds the ticket in a bounded PDF at exact POS58/POS80, A4/A5 or Letter page dimensions using existing `pdf-lib`. Browser-shaping preserves Bengali conjuncts as bitmap; prevents accidental font loss. Rejects huge/unrenderable pages.
5. `web/native-file-export.ts`: uses existing Capacitor Filesystem Cache + Share for user-chosen PDF sharing; no patient name in filename, auto-upload or persistent draft. On the **next export**, only exact Ozzyl ticket-cache filenames older than 24 hours are deleted; the current share is not removed while recipients may need it. Shared copies in other apps are beyond our control. The Android screen discloses this retention.
6. `android/app/src/androidTest/java/com/ozzyl/billing/OzzylUiBillingE2ETest.java`: within existing real Android React WebView + Fastify/PG18 E2E, verifies authenticated navigation to Instant Print, reference entry, ticket preview and existing native SPP/PDF action presence. Does **not** assert actual printed paper or open the external Share UI.
7. `tests/instant-ticket-pdf.test.ts`: validates five paper sizes and PDF contents, bounds, and existing private cache PDF byte encoding.

## Local QA evidence on combined source
| Gate | Outcome |
| --- | --- |
| `npm ci --ignore-scripts` and `npm run typecheck` | PASS |
| `node --import tsx --test tests/instant-ticket-pdf.test.ts tests/instant-print-contract.test.ts tests/native-classic-printer.test.ts tests/native-file-export.test.ts` | **13/13 PASS**, including exact ticket-cache cleanup allowlist |
| `npm run mobile:android:sync` (bundled Vite + Fastify + native copy) | PASS |
| `npm run mobile:android:release:preflight` | PACKAGE_CONFIG_PASS (not Play authorization) |
| `ANDROID_HOME=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 android/gradlew -p android :app:assembleDebug --no-daemon` | BUILD SUCCESSFUL / internal debug APK only |
| `npm run mobile:android:qa` | Emulator policy, session, cookie, private PDF URI, scanner and login QA PASS |
| `npm run mobile:android:qa:fastify` **after final Android sync** | ANDROID_REAL_FASTIFY_QA_PASS: 2/2 instrumentation; real WebView checks Instant Print and existing authenticated checkout; 3 QA invoices, no duplicate replay, tenant/cashier denied, disposable PG18 database removed |
| `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts` | PASS: schema/permissions, 8 stock guard, 18 operations tests, TS & production build; disposable PostgreSQL |
| `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=3 OZZYL_E2E_END_BATCH=3 npx tsx scripts/verify-pos-isolated-release.ts` | PASS: existing Billing and Bluetooth receipt browser suites; disposable PostgreSQL |
| `npx playwright test browser-tests/instant-print.spec.ts` | **1/1 PASS** after UX polish: Bengali/English, ephemeral recipient, POS58/A4 PDF, 390px mobile and **rapid double-click sends just one ESC/POS job** |
| `git diff --check` on integration source, excluding upstream Windows Gradle wrapper CRLF | PASS; `android/gradlew.bat` retains original CRLF and is the sole full-tree whitespace warning |

## Polishing and review since initial integration
- Print and Connect commands now have synchronous in-flight guards, preventing duplicate writes and overlapping BLE device choosers. A browser mock clicks the same button twice in one event tick and asserts exactly one ESC/POS reset command.
- Doctor information is clearly identified as an unverified **serial token**, never a confirmed appointment. Other business tickets do not misleadingly mention medical records. Error messages and native SPP controls follow the ticket's Bangla/English selection while existing Bengali POS receipt defaults remain unchanged.
- On latest reconciled runtime source `1b39bd30e40bc2e9e23e3fdb17debc5f5b4452da`: TypeScript, 13/13 targeted units, 1/1 browser ticket, production Vite/Fastify build, Capacitor sync and **Android Fastify E2E 2/2 PASS**. Existing POS core and Billing/Bluetooth regression also passed on preceding merge `50a7eca...`; the subsequent main merge touched only an unrelated dark-modal browser test. No production writes.

## Safety and release holds
- **P0 remains manual, non-fiscal tickets only.** No patient booking, queue sequence authority, healthcare record, doctor licensing, payment, stock change, POS invoice issue or official government tax invoice.
- **Real physical SPP/BLE printer acceptance NOT performed**: paired POS58 and POS80, actual Bengali rendering/feeding, disconnect/partial strip, thermal heat and paper-feed checks are required. Native PDF share destination/file-open QA and device restart checks also remain.
- Existing Capacitor plugin only supports paired Classic SPP, not every BLE, Wi-Fi or USB printer. Never assert global hardware support.
- Doctor tickets expose patient names on-screen and in user-exported PDF. App now displays an explicit cache-retention notice, and next export cleans only exact ticket-cache files older than 24 hours. Android cache may persist indefinitely if the app never exports again; shared copies stay at third-party destinations. Play Console health declaration/privacy policy and real user-consent review remain OPEN. No diagnosis or clinical records.
- Original shared local PostgreSQL schema was stale (`catalog_products.unit_code` missing). **Do not mutate that shared QA DB or production.** Only disposable PG18 runs counted as successful billing acceptance.
- Full application independent review, all affected browser coverage, production encrypted backup/restore, physical UAT, release signing and Play Console declarations remain OPEN. **No main push/deploy** from this integration evidence alone.
- Pro/Free global invoice maker entitlement remains separate, **not implemented by this instant ticket feature**. Do not advertise standalone invoice support as shipped.

## Next owner actions
1. Existing Android owner: review this small Canvas/Share adapter on the integration branch rather than create competing SPP code; accept/reject with exact SHA and physical printer evidence.
2. Invoice Maker owner: reuse receipt template/domain components; no second invoice/POS posting engine. Keep web and Android in one React feature module.
3. Integration owner: reconcile latest main SHA before any attempted fast-forward/non-force merge; review branch diff, run production-safe release gates and only then publish an approved app. This QA merge is a candidate, not authority to release.
