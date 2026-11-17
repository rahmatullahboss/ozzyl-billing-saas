# A00 Android → Real Fastify → Disposable PostgreSQL 18 Certification

**Date:** 2026-11-17
**Repo:** `rahmatullahboss/ozzyl-billing-saas`
**Review branch:** `qa/a00-android-real-fastify-20261117`
**Parent verified integrated runtime:** `integration/a00-commerce-latest-parent-20261117@5bc5d2b9`
**Release status:** DRAFT / NO-GO. No production writes, migration deployment or real-provider calls.

## New executable test path

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm run mobile:android:sync
ANDROID_HOME=/opt/android-sdk ./gradlew :app:assembleDebug :app:assembleDebugAndroidTest --offline
OZZYL_ELECTRONICS_DISPOSABLE_QA=YES node scripts/verify-electronics-disposable-pg18.mjs android-real
```

The new `android-real` suite reuses the existing A00 disposable-PG18 runner
and its random postgres:18-alpine container, test-only credentials, tmpfs,
127.0.0.1:55492 binding, verified `ozzyl.qa=electronics-disposable` label
and fail-closed Docker cleanup. It invokes the existing Android end-to-end
`scripts/verify-android-real-fastify.mjs` only with two explicit
disposable-only opt-in environment guards. The suite refuses production
NODE_ENV, GitHub Actions and an occupied QA port. It explicitly clears
production-oriented cash-refund, G10 exchange and commerce-capability DB URLs
rather than inheriting any service executor secrets.

The Android harness itself verifies localhost PostgreSQL 18, opens a uniquely
named synthetic DB, applies current canonical 87 candidate migrations,
provisions two **temporary, restricted** authentication LOGIN roles, seeds
three synthetic verified QA users and two shops, starts loopback Fastify and
a self-signed ephemeral HTTPS reverse proxy with `adb reverse`, runs its two
real Android instrumentation cases on the dedicated
`ozzyl_billing_cap8_qa` AVD, checks exact invoice & media event counts, and
removes the test DB, roles, ephemeral TLS files and reverse mapping.

The parent runner now parses the child’s emitted authoritative JSON instead
of treating process exit code or an arbitrary PASS string as sufficient.
It requires **2/2** actual Android tests, **3** exact invoices, **3**
synthetic users, **2** isolated shops, no-production-change evidence, and
explicit successful disposal of the synthetic database. A failed assertion
keeps the suite red; native status is not overridden.

## Actual execution evidence on reviewed combined application source

- `npm run mobile:android:sync`: **PASS**, Web/API bundle and Capacitor
  assets copied to the Android project.
- `:app:assembleDebug :app:assembleDebugAndroidTest --offline`:
  **BUILD SUCCESSFUL** (140 Gradle actions); these are **debug/test APKs**.
- `node --check` of both new wrapper and the Android harness: **PASS**.
- `android-real` executed **twice** on the same reviewed combined app source.
  On the second run the outer runner independently parsed these exact
  evidence fields:

```json
{
  "status":"ANDROID_REAL_FASTIFY_QA_PASS",
  "androidInstrumented":"2/2",
  "verifiedUsers":3,
  "isolatedShops":2,
  "postedInvoices":3,
  "idempotency":"one invoice per owner/cashier/UI request",
  "access":"cross-tenant+cashier denied",
  "noProductionChanges":true
}
```

- Both executions ended with
  `A00_ELECTRONICS_DISPOSABLE_PASS suite=android-real nativePG18=true`
  and `A00_ELECTRONICS_DISPOSABLE_CLEANED suite=android-real`.
- The underlying harness checked the three resulting database invoice rows
  and one idempotent product WebP upload event, not only GUI status.
- The test created **no** shop/customer/financial record in the running
  production database and did not send merchant emails, SMS or payments.

## Explicit remaining release blockers

1. This is real **Android emulator** instrumented HTTP billing, not a
   physical Android phone with actual barcode scanner, USB/Bluetooth
   thermal printer/autocut or shipping signoff.
2. The APK is unsigned for release, has not been accepted by Play Store and
   lacks independent merchant UAT for production-like network conditions.
3. Live provider, customer consent, SMS delivery callbacks and owner
   external financial payout authorization remain separate.
4. Candidate numbered migration 087–101 and unregistered G10 079 require
   **all relevant installed-ledger** collision audit and independent
   security/Finance/backup/restore approval before any production apply.
5. The earlier combined native QA total was **1313 PASS / 0 FAIL /
   30 SKIP** on the reviewed parent runtime; these Android tests are an
   additional integration suite and should not be counted into that total.
6. Multi-unit BOX/CARTON >1 serial/IMEI allocation/return remains
   deliberately fail-closed pending physical-piece conservation certification.

**Disposition:** Android→real Fastify→PG18 synthetic merchant billing
integration certified in isolated QA; production cutover remains HOLD.
