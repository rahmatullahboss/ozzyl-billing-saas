# Ozzyl Billing — Capacitor Android, প্রথম বাস্তব implementation

> **Historical implementation notes (2026-11-10).** Existing Capacitor code subsequently merged into `main` at `1c9997e`. For current source/release rules and the mandatory **reuse existing code, do not rebuild** decision, read the [shared Web/Android runbook](WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md); old branch, blocker and deployment status in this record is historical.

**তারিখ:** ১০ নভেম্বর ২০২৬। **Branch:** `task/capacitor-android-shell-20261110`। **Source base:** `a98c6d047c8b1a840453b12f6d828f587cad06c0`।

## কী তৈরি হয়েছে

- Capacitor 8.6.0, Android project `android/`, application ID `com.ozzyl.billing`, Vite build `dist/web`, Ozzyl launcher icon।
- একই React/Vite + Fastify/PostgreSQL codebase; দ্বিতীয় tenant database, session table বা native billing engine নেই।
- Bundled app origin `https://localhost`। Relative `/api/...` JSON calls Android native HTTP transport দিয়ে শুধু `https://billing.ozzyl.com`-এ পাঠায়। Browser/PWA-তে আগের same-origin requests অপরিবর্তিত। Native layer-এ সিস্টেম cookie manager ব্যবহার করা হয়; JavaScript কোনো session cookie read/store করে না। Existing Origin, `x-ozzyl-client`, server RBAC, RLS ও idempotency unchanged।
- Android Bluetooth Classic SPP paired-device list, explicit connect/disconnect, binary ESC/POS write 4,096-byte chunks, 58/80-mm বাংলা raster receipt। একবারের print request ব্যর্থ হলে auto retry হয় না; partial receipt warning থাকে।
- Android Google Identity embedded WebView-তে চালু নয়; email/password login দেখানো হয়।
- Android backup, mixed content, cleartext traffic disabled। Remote-WebView QA build release-এ block করার Gradle gate + Node release preflight যুক্ত।

## Local commands

```bash
npm ci
npm run mobile:android:sync
npm run mobile:android:release:preflight
ANDROID_HOME=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 android/gradlew -p android :app:assembleDebug --no-daemon
```

APK (local internal QA): `android/app/build/outputs/apk/debug/app-debug.apk`। Debug APK production signing নয়।

**Development-only remote preview:** `npm run mobile:android:preview:sync` করলে `OZZYL_ANDROID_LIVE_PREVIEW=INTERNAL_ONLY` দিয়ে published site WebView-তে খোলে; এই build release করা যাবে না। পরীক্ষার পরে অবশ্যই `npm run mobile:android:sync` দিয়ে bundled mode ফিরিয়ে নিতে হবে। Official Capacitor docs-এ `server.url` production-এর জন্য নয়।

## বাস্তবে যা যাচাই হয়েছে

- TypeScript, Vite + Fastify production build, Capacitor sync, Java 21 Gradle debug APK build PASS।
- Mobile release-config tests; native API URL/headers/abort/JSON/response tests; binary ESC/POS chunk encoder tests PASS।
- Dedicated Android 15 QA emulator-এ APK install/launch সফল; live `/api/public-config` থেকে 200 এবং unauthenticated `/api/me` থেকে প্রত্যাশিত 401 পাওয়া গেছে (কোনো production account ব্যবহার করা হয়নি)।
- Android Classic plugin native compile PASS। **বাস্তব দোকানের প্রিন্টার, session cookie persistence, confirmed bill write এবং authenticated tenant/RBAC E2E এখনো যাচাই হয়নি।**

## Release blockers — এগুলো বাদ দিয়ে Play Store/live app release নয়

1. **Authenticated end-to-end mobile QA:** Native HttpOnly session cookie store, login/logout, app restart, expired session, two-tenant isolation, owner/cashier API restrictions, bill confirmation/idempotency and recovery।
2. **Native hardware acceptance:** real POS58/POS80 Classic SPP printer, Unicode/Bengali raster, print disconnect/partial handling; BLE-only, USB OTG, Wi-Fi, 38-mm labels and scanner hardware need separate adapters and tests।
3. **Media/download support:** JSON adapter intentionally rejects PDF/CSV/binary export; private product images using `<img src="/api/...">` must be supported by a secure native media adapter before declaring parity।
4. **Authentication extras:** Android-specific Google Identity sign-in and emailed verify/reset deep links (website flow remains available)।
5. **Offline:** Bundled UI ≠ offline bill/stock/transaction sync. Offline sales are deliberately blocked until separate idempotent design and reconciliation QA।
6. **Production governance:** Independent review, real device/UAT, debug/nondebug separation, Play Store signing/key management, privacy policy and final release certification।

এই কাজটি **সক্রিয় Android implementation branch ও internal QA APK**, production-ready merchant release দাবি নয়। Repository-র live Fastify app এবং PostgreSQL schema এ পর্যায়ে পরিবর্তন করা হবে না।

## ১০ নভেম্বর সন্ধ্যার পুনঃযাচাই — Teal Branding + Latest main reconciliation

- Website branding (Deep Teal `#123944`, Primary Teal `#078875`, Mint `#18b99b`) আলাদাভাবে মূল `main` থেকে production deploy হয়েছে; Android branch-এ একই SVG/favicon/launcher/splash/PWA assets আছে।
- সর্বশেষ `main`-এর barcode-vector/PDF-label কাজ সঙ্গে আনার সময় `package-lock.json` conflict হয়েছে; `main`-এর `pdf-lib` এবং Android-এর Capacitor দুটো dependency বজায় রেখে lockfile পুনর্গঠন ও `npm ci --ignore-scripts` PASS হয়েছে।
- Combined TypeScript PASS; PDF label + native API + printer tests ১১/১১ PASS; branding/Android package tests ৭/৭ PASS; Capacitor sync PASS; Java 21/Gradle debug APK assemble PASS।
- Android 15 emulator `emulator-5560`-এ নতুন debug APK install/launch PASS এবং process active। আগে unauthenticated API reachability (public-config 200, /me 401) যাচাই হয়েছে; **এই smoke test authenticated login/cookie persistence নয়**।
- Production app/backend/DB-এ এই Android branch থেকে কিছু deploy করা হয়নি। Google native sign-in, private media/PDF export, offline bills এবং বাস্তব printer UAT এখনও blockers।

## Android P1 — Native session transport ও login-first launch (১০ নভেম্বর)

- পূর্বের generic `CapacitorHttp.request`-এর বদলে `OzzylNativeApi` Android Java plugin: dedicated OkHttp client, `https://billing.ozzyl.com/api/` host/path allowlist, TLS-only, redirects disabled, implicit network retries disabled, bounded 256KB JSON request/8MB response, restricted headers ও required `x-ozzyl-client=1` for writes। Existing Fastify RBAC/RLS/CSRF/idempotency unchanged।
- `HttpOnly` session token JS-এ পাঠানো হয় না। Android `CookieManager`-এ host-scoped cookie সংরক্ষণ/পুনর্ব্যবহার; raw `Set-Cookie` এবং cookie header JS response বা app log-এ প্রকাশ করা হয় না। Native HTTP client global Java `CookieHandler` ব্যবহার করে না।
- Capacitor `loggingBehavior=none`, `webContentsDebuggingEnabled=false` enforced in release preflight। QA emulator-এর Logcat-এ আগের debug API body output আর আসছে না।
- Android first launch `/` → `/login` (native-only); public website landing page এবং email-token hash routes অপরিবর্তিত।
- Android 15 emulator `emulator-5560`-এ `npm run mobile:android:qa` PASS: Java `OzzylApiPolicyTest`, synthetic (merchant credential নয়) cookie storage/restart ২/২, real WebView login screen + read-only public-config 200 and unauthenticated /api/me 401 ১/১। Android test runner shell status 0 হলেও `FAILURES!!!` detection করে fail-closed।
- Related `node --import tsx --test tests/native-api-bridge.test.ts tests/native-classic-printer.test.ts`, `npm run typecheck`, `npm run mobile:android:sync`, debug APK compile, release-config tests PASS। Public website/DB/R2/production app-এ এই branch থেকে কোনো পরিবর্তন হয়নি।

**অবশিষ্ট release blockers:** বাস্তব authenticated login→logout→restart/expired-session/tenant-role QA, financial bill write/idempotent replay, বাস্তব paired thermal printer, private media/binary export, Google login/deep links, store signing/UAT। Synthetic cookie test মানেই merchant login E2E PASS নয়। Android APK শুধু internal QA।

## Android P2 — HTTPS Session Transport Regression (১০ নভেম্বর)

- Production Android plugin এখন `OzzylNativeHttpTransport` class ব্যবহার করে। পূর্বের cookie propagation, bounded JSON response, non-retrying request, and redirect/content-type refusal নিয়ম অপরিবর্তিত। এই class-টি isolated Android instrumentation-এ পরীক্ষা করা যায়; test code transport-এর বিকল্প implementation ব্যবহার করে না।
- `MockWebServer`-এর synthetic TLS hostname `android-qa.test`, temporary in-app trust material এবং আলাদা cookie jar origin-এ login(200/set-cookie) → /me(200/session) → logout(204/expire-cookie) → /me(401/no-session) round trip **১/১ PASS**। Production account, server অথবা private token ব্যবহার হয়নি; cookie JavaScript response-এ ফেরে না। TLS trust extension কেবল Android **test APK** dependency।
- `npm run mobile:android:qa`: Java policy PASS, cookie persistence after app process restart ২/২ PASS, নতুন HTTPS session round trip ১/১ PASS, native WebView login/unauthenticated public API ১/১ PASS। Exact emulator Android 15 `emulator-5560`।
- Fastify/PostgreSQL 18-এ `OZZYL_A01_KIND=native OZZYL_A01_START=5 OZZYL_A01_END=5` disposable migration+auth/billing batch **৩/৩ PASS** এবং test database ও temporary login cleanup PASS। **এই server test এবং Android synthetic HTTPS test এখনো একই end-to-end authenticated flow নয়**।
- TypeScript, native API/printer unit, Android debug APK compilation, mobile release preflight এবং npm production dependency audit PASS; live DB/server untouched।

**বাকি:** Android UI-তে সম্পূর্ণ login→checkout interaction, physically paired POS58/POS80/38mm hardware, private media/exports, password-reset/deep links ও Play Store release governance।

## Android P3 — আসল Fastify/PostgreSQL + Emulator Network E2E (১০ নভেম্বর)

- নতুন `npm run mobile:android:qa:fastify` runner শুধুমাত্র local `127.0.0.1:55492/ozzyl_billing` QA PG18 endpoint অনুমোদন করে। প্রতি run-এ random disposable database, তিনটি Argon2 verified QA identity (দুই Owner, এক Cashier), দুইটি shop ও temporary 1-day TLS certificate তৈরি করে। Android emulator-এ `adb reverse` দিয়ে loopback-only HTTPS proxy-তে production `OzzylNativeHttpTransport` class চালানো হয়; test-only trust anchor APK-তে স্থায়ীভাবে যোগ করা হয় না।
- Android instrumentation আসল Fastify API-তে verified login 200 → `/api/me` 200 → নতুন transport থেকে persisted session 200 → Owner bill 201 → একই key replay 200 (same invoice ID) → mismatch 409 → Owner receipt 200 → shop B access 403 → logout → 401 পরীক্ষা করেছে।
- দ্বিতীয় Owner-এর cross-tenant receipt 403; Cashier অন্যের invoice 404, নিজস্ব invoice 201, replay 200, Owner-only report 403, own today report 200, logout-এর পর 401। সব HTTP calls Emulator-এর Android Java network/HttpOnly CookieManager দিয়ে সম্পন্ন; fake Fastify response নয়।
- PG18-এ final assert: **দুইটি বাস্তব QA invoice**; replay-এর কারণে কোনো duplicate invoice হয়নি। `ANDROID_REAL_FASTIFY_QA_PASS` ১/১ এবং migrations PASS; `DROP_QA_DB` PASS, TLS key/certificate ও ADB reverse cleanup। Production PostgreSQL, website ও merchant account অপরিবর্তিত।
- **সীমা:** এটি Android native transport ↔ আসল Fastify/PG18 E2E। Android-এর React screen থেকে login ও cashier checkout-এ tap/input দিয়ে পূর্ণ UI E2E নয়। বাস্তব Bluetooth printer, private media এবং Play Store signing আলাদা acceptance-এর বিষয়।
