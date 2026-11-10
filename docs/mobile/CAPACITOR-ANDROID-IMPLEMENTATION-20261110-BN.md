# Ozzyl Billing — Capacitor Android, প্রথম বাস্তব implementation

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
