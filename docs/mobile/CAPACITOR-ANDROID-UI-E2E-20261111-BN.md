# Ozzyl Billing Android — React WebView → Fastify/PG18 UI E2E

> Historical QA snapshot. Android source is now in GitHub `main` (integration `1c9997e`); phrases below such as “the feature branch remains Internal QA” describe the test/publication status **at that point**, not the current merge status. See [canonical update/reuse runbook](WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md). Physical printer and signed Play release remain separate gates.

Date: 11 November 2026 · Feature branch: `task/capacitor-android-shell-20261110`

## Scope and evidence

The new `OzzylUiBillingE2ETest` lives **only under `android/app/src/androidTest/`**. It opens the bundled React app in the Android emulator WebView, fills the real login inputs, enters customer details and a manually entered product/quantity/price, presses the confirm button, waits for the committed-bill UI, and uses UI logout.

The test-only Android `JavascriptInterface` forwards `/api/` requests through the real `OzzylNativeHttpTransport` to a **disposable Fastify/PostgreSQL 18** instance behind an ephemeral loopback TLS proxy. It does **not** mock API responses. The interface, QA certificate, and proxy URL are never bundled into the main application APK; they are instrumentation-only.

`npm run mobile:android:qa:fastify` runs both the previous native Owner/Cashier E2E and the React WebView UI E2E. Verified outcome:

- Android instrumentation: **2/2 PASS**.
- PostgreSQL: **3 posted QA invoices** (native Owner, native Cashier, UI Owner); replay did not create extras.
- Owner/Cashier RBAC, cross-shop access denial, response status, and logout checks passed.
- Every run generates three temporary Argon2-verified accounts, two temporary shops, a temporary PG18 database, and a short-lived TLS certificate. QA database was dropped successfully.
- Application TypeScript and Android instrumentation compilation passed.

**Clarification:** Inputs and button events in this test are programmatic WebView DOM interactions, not physical finger taps. This is real Android WebView + real Fastify/PG18, not a real Bluetooth printer or a production merchant acceptance test.

## Release boundary

No changes to production Fastify, PostgreSQL, live merchant accounts, or site deployment. The Android feature branch remains Internal QA only.

Remaining acceptance: real physical Android input/touch testing, Bluetooth Classic/BLE/USB thermal receipts and 38mm labels, private image/export support, identity deep links, installation/signing/Play Store checklist. Do not merge this QA shell into live production until release blockers pass.
