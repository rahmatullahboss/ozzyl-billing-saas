# Ozzyl Billing — Android previous bills + Google Sign-In (2026-11-19)

## Scope and source of truth

- One existing Fastify/PostgreSQL backend and React/Vite/Capacitor frontend; no second identity, ledger or invoice implementation.
- Existing `/api/shops/:shopId/my/today` remains unchanged. New `/api/shops/:shopId/my/bills?from=YYYY-MM-DD&to=YYYY-MM-DD&q=optional_digits` is read-only and scoped by authenticated shop membership and original `cashier_user_id`.
- The historical query uses the canonical Dhaka date-window helper, maximum 366-day range, 151-row fetch and 150-row displayed limit. Invoice-number search follows the displayed zero-padded numbering without truncating long numbers. Owner shop-wide results remain in the existing owner-only `/reports` route.
- On the same bill-history page the user selects Today / Previous Bills; past sales support 7/30/90-day presets, custom date range and invoice-number search; owners can navigate to shop-wide reports.

## Native Google implementation

- `web/GoogleIdentityButton.tsx` keeps Google Identity Services on browsers; Android invokes the existing Capacitor plugin `OzzylGoogleAuth` with the configured public Web Client ID and a fresh nonce from `/api/auth/google/nonce`.
- `OzzylGoogleAuthPlugin.java` uses Android Credential Manager's explicit Google button option and returns only the in-memory Google ID assertion to the existing `/api/auth/google` verifier. No Google access token, client secret, secondary session API or new credential storage.
- Existing native HTTPS transport now handles exactly two allowed cookies, the session and the one-time nonce, with URL-path-aware CookieManager lookup. It never returns Set-Cookie to WebView JS. Server-side issuer/audience/nonce/one-time replay/explicit account linking rules remain authoritative.
- Android App ID remains `com.ozzyl.billing`; the actual Android signing fingerprint and Google Cloud OAuth project must be validated with a real-device Google account. Google Login only shows when Super Admin has configured a valid Web Client ID.

## Verification and release boundary

- TypeScript: PASS.
- Shared Vite + Fastify build and `cap sync android`: PASS.
- Static source contract checks for history scope, Google nonce and cookie path: 3/3 PASS.
- Android release package configuration preflight: PASS; this does *not* certify login or device behavior.
- Initial attempt did not set `ANDROID_HOME` and therefore failed. Historical Android build environment uses `ANDROID_HOME=/opt/android-sdk`, `JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64`. With those explicitly set and Gradle dependency resolution online, `:app:compileDebugJavaWithJavac` PASS (68 tasks) and `:app:assembleDebug` PASS (112 tasks). Debug APK generated at `android/app/build/outputs/apk/debug/app-debug.apk`; SHA-256 `cd832bd81a19d808f413b12fb94de091bcf78316a7864c5ad9419b9b8c662f3a`. Real-device Google account acceptance remains **UNVERIFIED**.
- PostgreSQL runtime cross-tenant/permission acceptance must run against a disposable, isolated PG instance before release. Do not aim QA tests at production.
- **Release HOLD**: the debug APK is a developer build, not a signed production release. No production API or signed APK deployment until isolated authenticated PG/API QA, real-device Google sign-in + OAuth cert fingerprint, and owner-relevant release acceptance pass.

## Recommended independent acceptance

1. Cashier A creates a bill, opens it across dates, searches by padded bill number and reprints. Cashier B cannot view it; another shop cannot access it. Owner sees own bills in History and all authorized shop bills in Reports.
2. Test empty dates, invalid ranges, boundary of 366 days, over 150 invoices, created/post date boundaries near Dhaka midnight, and void/refund receipts without changing payment semantics.
3. On a signed QA Android build, connect an existing Ozzyl account in Account Security, then sign out and Google sign in. Check missing/expired/replayed nonce, Google cancel, network outage, wrong audience, and no token/cookie logs.
4. Verify that browser GIS login, Android email/password login and existing printer/scanner functionality remain unaffected.

No production migration required: this change adds only a read-only API, shared UI and native authentication adapter.
