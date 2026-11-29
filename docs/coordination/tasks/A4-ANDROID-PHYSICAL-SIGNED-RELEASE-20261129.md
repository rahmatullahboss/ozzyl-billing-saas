# A4 — Android 10 physical merchant and signed release acceptance
Date: 2026-11-29 (Asia/Dhaka). Remote main verified: 41c318ade4f84894dd54f41f8f8e325c68b3e2ba.
Disposition: **HOLD — physical and signed release gates BLOCKED**. Docs-only handoff; no application, SQL, production, merchant or signing-secret changes.

## Evidence observed now
- `git ls-remote origin refs/heads/main` exit 0 returned 41c318ade4f84894dd54f41f8f8e325c68b3e2ba; local origin/main matched.
- `/opt/android-sdk/platform-tools/adb devices -l` exit 0 returned only the header, zero attached devices. This is host-specific availability, not proof of absence elsewhere.
- `git log --format=%h:%s --name-only ee752d94cb75b4872d2de4195496f18bf20e8cfd..41c318ade4f84894dd54f41f8f8e325c68b3e2ba` showed eight commits touching only QA scripts and documentation, not product/native/web/SQL source. No unnecessary duplicate emulator run.
- [A00 Android evidence](A00-ANDROID-EMULATOR-REAL-FASTIFY-EXACT-MAIN-20261129.md) records 11/11 emulator and 2/2 authenticated real Fastify/PG18 tests on ee752d94cb75b4872d2de4195496f18bf20e8cfd, three disposable posted invoices, two isolated shops, idempotency and access denial. Reused as prior software evidence only; not final-schema or physical signoff.
- Current android/variables.gradle minSdk 24, targetSdk 36: Android 10/API29 eligible by source declaration, not verified runtime.
- [USB Host implementation](../../mobile/ANDROID-USB-ESCPOS-V1-HANDOFF-20261126.md) is present in integrated source; 21/21 focused historical software tests and 2/2 JVM USB packet tests recorded. USB direct printing is no longer an unimplemented source gap.
- Inventory of APK/AAB outputs in the existing A00 frozen QA, mobile acceptance, USB and real Fastify QA checkouts found debug and debug instrumentation APKs only, no signed production release artifact in those locations. No signing secrets were inspected; absence elsewhere is unknown. [Prior preflight](A00-V1-LIVE-LINEAGE-ANDROID-PREFLIGHT-20261127-BN.md) distinguishes PACKAGE_CONFIG_PASS from release signing.

## Physical acceptance matrix
| ID | Required test / dependency | Disposition | Acceptance evidence |
|---|---|---|---|
| H01 | Android 10 physical device, authorized ADB, clean install and upgrade | BLOCKED: no attached device | Anonymized model, API29, firmware/build, WebView version, exact release artifact hash, install/upgrade result |
| H02 | Native HTTPS login, force-stop/restart, logout, denied session replay | BLOCKED: H01 and disposable authenticated endpoint/account | Redacted request results, TLS success, no cleartext or logged secrets |
| H03 | Real HID barcode scanner, regular product + serial/IMEI, incorrect/duplicate label | BLOCKED: H01 and scanner/operator not available to test | Scanner model/firmware/transport; correct shop item/serial; reject duplicate/wrong serial; no extra posting |
| H04 | USB/OTG POS58 and POS80 as applicable | BLOCKED: H01, OTG/power and real printers unverified | VID/PID, firmware, permission deny/grant, reconnect, paper output |
| H05 | Bluetooth Classic SPP/BLE POS58 and POS80 as applicable | BLOCKED: H01 and physical printers unverified | Printer model/firmware, transport, pairing/reconnect, paper output |
| H06 | Bangla/English invoice, QR, reprint, cutter where supported | BLOCKED: H04/H05 | Redacted synthetic paper photos; matching invoice ID/totals; explicit duplicate confirmation |
| H07 | Disconnect/power loss mid-print, no automatic resend, explicit recovery, no duplicate money/stock | BLOCKED: H01/H04/H05 and disposable final-schema backend | Before/after original ledger, payment, stock/serial counts; identical posted invoice; no duplicate write |
| H08 | Owner-controlled signed APK/AAB, certificate continuity, version, provenance, secure distribution | BLOCKED: no production-signed artifact verified; owner signing ceremony/access and distribution authorization not attested | Public certificate SHA-256, artifact SHA-256, package/version/build source, signature verification, owner-approved restricted channel, install/update |
| H09 | Merchant/operator witnessed acceptance | BLOCKED: witness unavailable to this session | Named authorized role or pseudonymous witness ID, date, applicable device/printer matrix, signed acceptance or recorded defects |

No device model, firmware, paper output or witnessed result can be recorded until obtained. No physical test failed because none could run. No reproducible new software defect was identified, so no speculative source changes. Applicable POS58/80 transport exclusions require explicit merchant scope evidence, not silent N/A.

## A00 next actions
1. Coordinate a connected Android 10 device, HID scanner, applicable USB/OTG and Bluetooth thermal printers, and a merchant/operator witness. Confirm hardware models/firmware and availability; use isolated synthetic accounts/stock only, never production financial/stock writes.
2. Freeze final A00 source/schema candidate; compare against ee752d94 and 41c318ad, rerun affected checks only if relevant dependencies change. Build the bundled release with reviewed source, release package preflight and owner-controlled signing; do not access or expose private keys/passwords. Verify APK via apksigner verify --verbose --print-certs; if AAB, verify via jarsigner and compare public signing identity with the appropriate upload/app signing certificate. Record artifact SHA-256 and install/upgrade compatibility. No public distribution before acceptance.
3. Execute H01–H09, record actual results, attach anonymized synthetic evidence and use independent review. Reprints must reuse the same original invoice without any new payment, stock or serial movement. Fail closed on uncertain printer transport; confirm before any retry.
4. A00 owns merge/release; this document does not certify hardware, signing, final schema admission or production readiness. Keep release HOLD until required real evidence is obtained.

