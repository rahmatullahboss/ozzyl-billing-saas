# Ozzyl Billing — Web + Capacitor Android: Shared Codebase, Reuse-First & Update Runbook

**কার্যকর:** ১১ নভেম্বর ২০২৬ · **Owner decision:** একটি Ozzyl Billing product, একটি React/Vite codebase, একটি Fastify/PostgreSQL backend; Android হলো একই পণ্যের Capacitor client। **Status:** repository/workflow contract; কোনো নতুন app feature, স্বয়ংক্রিয় update service, production deploy বা Play Store publication নয়।

**Canonical reading order:** [AGENTS.md](../../AGENTS.md) → **এই নথি** → [GitHub-first/local QA](../GITHUB-FIRST-LOCAL-QA-AGENTS-20261108.md) → [engineering/financial guardrails](../50-ENGINEERING-GUARDRAILS-BN.md) → module-specific implementation evidence। নির্দিষ্ট runtime behavior-এর কর্তৃত্ব **সর্বশেষ যাচাইকৃত `main` source code + tests**, পুরোনো handoff snapshot নয়। কোনো নথি code-এর বিপরীত হলে আগে source দেখে নথি সংশোধন করতে হবে।

## 1. বর্তমান সিদ্ধান্ত: কী করা যাবে/যাবে না

1. **Existing-first বাধ্যতামূলক।** নতুন functionality-এর আগে `web/`, `src/`, `shared/`, `android/`, `tests/`, বিদ্যমান migrations এবং সংশ্লিষ্ট documentation-এ খুঁজে লিখিতভাবে reuse map তৈরি করবে। যেখানে logic আছে, সেখানে একই module/component/API/contract **extend বা polish** করবে। বিদ্যমান feature-এর দ্বিতীয় screen, পৃথক Android billing engine, copy-paste route, duplicate schema বা parallel business logic বানাবে **না**।
2. **এক module = একজন implementation owner/agent।** একটি feature-এর Web ও Android presentation একই module-এর কাজ হলে এক owner coordinated change করবে; প্রয়োজন হলে native adapter-এর interface review করবে। একই module-এ দুই agent দিয়ে competing implementation নয়। ভিন্ন module-এর কাজ আলাদা owner; অন্য module ছোঁয়ার আগে coordination। বিদ্যমান [Invoice Maker handoff](../MOBILE-INVOICE-INTEGRATION-HANDOFF-20261111-BN.md) নিজস্ব module ownership/বিশেষ boundary বহাল রাখে।
3. **Android native শুধু platform-specific adapter।** Camera, Bluetooth, permission, Android Sharesheet, scoped file access, safe native networking, Android Back/system lifecycle-এ native Java/plugin থাকবে। Catalog, customer, tax, discounts, inventory, payment, invoice totals, RBAC ও billing rules Web/Android আলাদা করে implement হবে না; আগের Fastify server-ই authoritative।
4. **পুরোনো বৈশিষ্ট্য নষ্ট নয়।** Web/PWA-তে browser input, barcode HID scanner, A4/thermal receipt, desktop UI ও multi-tenant authorization আগের মতো চলবে। Android native UI যোগ করার সময় `Capacitor.getPlatform()` দিয়ে প্রয়োজনমতো capability guard দেবে, browser path না ভাঙিয়ে।
5. **No silent financial offline queue.** সংযোগ না থাকলে draft বজায় থাকতে পারে, কিন্তু server 2xx/ack, idempotency, stock/permission confirmation ছাড়া “বিল সফল” নয়। কোনো client-side discount/tax বা stock count server-side final authority-এর বিকল্প হবে না।
6. **No duplicate app/rewrite.** নতুন Flutter project, আলাদা Android app backend/DB, নতুন POS checkout, দ্বিতীয় customer/order/invoice table বা “client demo app” তৈরি নয়। নতুন standalone Invoice Maker এখনো proposal/নিজস্ব product scope; POS-এর posted invoice engine নকল করা যাবে না।
7. **No undocumented rollout.** GitHub `main` merge ≠ production Docker deploy ≠ ফোনের APK update ≠ signed Play release। প্রতিটি স্তরের আলাদা acceptance, SHA ও rollback প্রমাণ দিতে হবে।

## 2. বর্তমানে কোথায় কোন code আছে — duplication আটকানোর map

| প্রয়োজন / existing authority | পুনর্ব্যবহারের জায়গা | পরিবর্তনের সীমা |
| --- | --- | --- |
| Web + Android app entry, route, shared login/billing shell | `web/main.tsx`, `web/SecureAuth.tsx`, `web/BillingWorkspace.tsx`, `web/CustomerPicker.tsx` | UI same shared React; native-only adjustments capability guard-এ |
| Shop product/catalog, price, stock, customer lookup | `web/StoreTools.tsx`, `web/main.tsx`, `src/app.ts`, `src/customer-routes.ts`, `shared/` | নতুন catalog/customer service নয়; reuse API ও canonical queries |
| Invoice issue, idempotency, total, receipt, ledger/stock effects | `src/app.ts`, `web/InvoiceTemplates.tsx`, receipt/print modules, existing SQL + RLS | server computation/transaction unchanged unless scoped financial review |
| Barcode scanner (native continuous multi-product) | `web/NativeCameraScanner.tsx`, `web/retail/native-scanner-cart.ts`, `android/app/src/main/java/com/ozzyl/billing/OzzylCameraActivity.java`, `OzzylNativeScannerPlugin.java` | camera upper, list lower, quantity ±, existing cart merge; **no new checkout** |
| Barcode lookup and shop access | `GET /api/shops/:shopId/products/scan/:code` in `src/app.ts` | caller may read; tenant/RBAC/stock check server-authoritative |
| Session/JSON HTTPS on Android | `web/native-api-bridge.ts`, `OzzylNativeApiPlugin.java`, `OzzylNativeHttpTransport.java`, `OzzylApiPolicy.java` | pinned origin, HttpOnly session, no JS cookie leak; no second auth mechanism |
| Private product image | `web/retail/ProductImageEditor.tsx`, `ProductImageThumbnail.tsx`, `web/native-product-media.ts`, `OzzylNativeMediaPlugin.java` | existing WebP server storage and role checks |
| PDF/38 mm label and export | `web/StockLabels.tsx`, `web/native-file-export.ts`, `web/native-report-export.ts`, `OzzylReportExportPlugin.java` | website output remains; Android private cache/Share sheet |
| Receipt/physical printer | `web/InvoiceTemplates.tsx`, `web/BluetoothPrinterControls.tsx`, `web/NativeClassicPrinterControls.tsx`, `OzzylClassicPrinterPlugin.java` | renderer reuse; native transport only; real device UAT required |
| Theme and mobile UX | existing `web/retail/theme-tokens.css`, dark/mobile CSS and UI components | one theme, no parallel native-only UI design system unless essential |
| Android package, native registry, signing target | `capacitor.config.ts`, `android/app/build.gradle`, `android/app/src/main/AndroidManifest.xml`, `MainActivity.java` | preserve `com.ozzyl.billing`; never hard-code secrets or QA URLs |
| Release QA | `scripts/verify-android-emulator.mjs`, `scripts/verify-android-real-fastify.mjs`, `scripts/mobile-release-preflight.mjs`, `browser-tests/`, `tests/` | extend current tests, not a second QA platform |

**Status correction (source verified 2026-11-11):** Capacitor app, native camera & selected integrations **ইতিমধ্যে GitHub `main`-এ** এসেছে, previous integration commit `1c9997e`; Android release evidence [native scanner](ANDROID-MULTI-PRODUCT-CAMERA-SCANNER-20261111-BN.md) ও [Android UI QA](CAPACITOR-ANDROID-UI-E2E-20261111-BN.md) দেখুন। আগের কিছু planning doc-এ “unmerged” লেখা **historical**, এখনকার সত্য নয়। Owner বাস্তব ফোনে সংশোধিত scanner কাজ করছে বলেছেন; এর দ্বারা Bluetooth printer, signed AAB, all devices বা Play acceptance নিশ্চিত হয় না।

## 3. Feature change শুরু করার আগে প্রতিটি agent-এর mandatory checklist

- [ ] Exact remote `main` SHA ও task branch লিখে নিয়েছি; workspace clean; অন্য agent-এর uncommitted source স্পর্শ করিনি।
- [ ] আগে code discovery করেছি: `rg -n 'feature-name|route|component' web src shared android tests docs`, বর্তমান import tree ও callers দেখেছি। **Existing implementation file path** task notes-এ দিয়েছি।
- [ ] একই functionality ইতিমধ্যে থাকলে দ্বিতীয় UI/API/table/plugin না বানিয়ে existing component/route modify/extend করার পরিকল্পনা করেছি।
- [ ] Web ও Android উভয়ের UX/API compatibility impact নথিভুক্ত করেছি: browser flow, native adapter, OS permission, signed-in session, Android Back ও offline behavior।
- [ ] Source of truth ঠিক করেছি: posting/financial amount ও stock server-authoritative, tenant+role enforced, replay-safe financial action।
- [ ] কে single module owner তা উল্লেখ করেছি এবং অন্য active module-এর file collision/branch/base SHA যাচাই করেছি।
- [ ] পুরোনো test পুনর্ব্যবহার করে focused tests ও shared regression চালানোর পরিকল্পনা করেছি; নতুন tests প্রয়োজন হলে একই suite-এ যুক্ত করেছি।
- [ ] Merge/release contract ও rollback/backup gate আলাদা রেখেছি; কোনো একধাপের PASS অন্যধাপের প্রমাণ নয়।

**Stop rule:** একই feature-এর duplicate implementation/route/DB migration ধরা পড়লে নতুন code থামিয়ে reuse/refactor plan দেবে। Existing component-এর প্রয়োজনীয় পলিশ মানেই পুনর্নির্মাণ নয়।

## 4. ভবিষ্যতে ওয়েবসাইটের আপডেট অ্যাপে কীভাবে পৌঁছাবে

| পরিবর্তন | Web user কীভাবে পাবেন | বর্তমানে ইনস্টল করা Android app কীভাবে পাবেন |
| --- | --- | --- |
| Backend-only behavior (API compatible) | নিরাপদ production backend deploy হলে | একই API কল করে নতুন behavior পেতে পারেন; auth/response backwards-compatible হতে হবে |
| React page/layout/theme, static assets, route, new browser-facing feature | নতুন `dist/web` Docker deploy হলে | **নতুন Capacitor build + APK/AAB version install**; Android APK-তে `dist/web` bundled থাকে |
| Native camera, Bluetooth, OS permissions, plugin, file handling | প্রাসঙ্গিক হলে browser regression | **নতুন Android package আবশ্যক**; OS/device QA |
| Schema/financial contract change | Migration+RLS+backup/restore/release gate | পূর্বে ইনস্টল করা app যেন চলতে পারে, তাই versioned compatible API বা staged migration; পুরোনো app fail-safe |
| Bugfix only in web CSS | server deploy | APK-এর মধ্যে CSS bundle; Android-এর জন্য পরবর্তী app release |

বর্তমান `capacitor.config.ts`-এ `webDir: 'dist/web'`, native origin `https://localhost` এবং production API host-pinned। **Production Android app remote website live-load করছে না।** `OZZYL_ANDROID_LIVE_PREVIEW=INTERNAL_ONLY` কেবল developer debugging; store build-এ নিষিদ্ধ। **বর্তমানে installed APK-তে auto-update/OTA framework নেই**—ওয়েব deploy হলেই প্যাকেজ করা UI নিজে আপডেট হয়ে যাবে এমন দাবি করা যাবে না।

**Update strategy (বর্তমান বাস্তবতা):**
1. Web source change → existing tests, migration/backup gate যদি applicable হয় → web deploy → web version evidence।
2. Android compatibility → same Git `main` SHA থেকে `npm run mobile:android:sync`, Android test, Gradle build, internal QA → signed release artifact।
3. **Internal GitHub debug APK:** ব্যবহারকারীকে নতুন APK manual install করতে হবে; একই package/signing certificate না হলে in-place upgrade হতে পারে না। Production/Play signing-এ debug signature ব্যবহার করা যাবে না, আর ভুল uninstall-এ স্থানীয় app data হারাতে পারে।
4. **Google Play-তে publish হলে:** versionCode বাড়িয়ে signed AAB ও release track দিয়ে update; ব্যবহারকারীর Play auto-update setting অনুযায়ী update আসতে পারে। Play update **এখন চালু হয়েছে বলে দাবি করা যাবে না**।
5. ভবিষ্যতে optional in-app “নতুন app version আছে” message/required-minimum-version gate চাইলে নতুন feature হিসেবে আলাদা design+security review হবে; এখন এমন service নেই। **কখনো অনিরাপদ JS bundle OTA দিয়ে native bridge mismatch নয়**।

## 5. Release/version discipline — নতুন agent-দের জন্য

1. Always record **source SHA**, web Docker/source SHA, Android package `versionCode` + `versionName`, signing type, SHA-256, supported API versions, QA evidence, release/rollback notes। Existing `android/app/build.gradle`-এ Android app ID `com.ozzyl.billing` আছে; versionCode/name release অনুযায়ী bump করতে হবে—বর্তমান valueকে universal app version ধরবে না।
2. Source branch-এ কাজ, local-only tests, latest remote `main` reconcile, no-force merge; README/AGENTS এবং module documents একই commit-এ update। Android ও Web updates একই main-এ থাকতে পারে, **live server restart অন্য সিদ্ধান্ত**।
3. **Mandatory focused checks** (যে command বিদ্যমান): `npm run typecheck`, `npm run build`, `npm run mobile:android:release:preflight`, `npm run mobile:android:qa`, `npm run mobile:android:qa:fastify`, impacted `node --import tsx --test tests/...test.ts`, web browser E2E/ops/tenant/financial tests as required। `npm run mobile:android:sync` আগে চালাতে হবে যাতে latest web bundle Android-এ পৌঁছায়। QA run হয় local emulator + disposable PG18-এ, GitHub Actions-এ নয়।
4. Financial/backend/schema change → migration ledger/tenant FORCE RLS, insufficient balance/idempotency/security tests, production encrypted offsite DB + media backup এবং **independent restore** gate; rollout-এর পর actual readiness, public login, permissions, version, rollback।
5. Camera/thermal printer/38 mm label, Android file permissions, Google/email deep link, release signing → **real-device** acceptance; emulator success দিয়ে hardware passed ঘোষণা নয়। App store submission gates [Play contract](../CAPACITOR-ANDROID-PLAY-STORE-20261111-BN.md)-এ আছে।
6. No automatic production deployment from docs-only change, and no automatic Android public release from a `main` merge. Version mismatches, old app API compatibility, failed QA, missing key/certified printer বা signing failure হলে release HOLD।
7. Relevant QA complete হলে current Android prerelease/test artifact সংশোধন করে নতুন private QA APK প্রকাশ করা যাবে। Production users-কে QA debug build install করতে বলা যাবে না; demo/test account ছাড়া real financial write চলবে না।
8. QA worktree-তে `node_modules` symlink হলে `cap sync android` কখনো অন্য worktree-এর path generated `android/capacitor.settings.gradle`-এ লিখতে পারে। উভয় `mobile:android:sync` command এখন `scripts/mobile-normalize-capacitor-settings.mjs` চালিয়ে তিনটি reviewed native dependency-এর **realpath equality** যাচাই করে portable `../node_modules` path ফিরিয়ে দেয়। Unknown plugin বা ভুল target পেলে fail closed। `node --test tests/mobile-capacitor-settings-portable.test.mjs` এবং sync→Gradle build দিয়ে যাচাই করো; এটি signed Android release বা physical printer/device acceptance নয়।

9. Android production signing **শুধু owner-supplied external keystore** দিয়ে: Gradle release task-এর জন্য `OZZYL_ANDROID_RELEASE_KEYSTORE_PATH`, `OZZYL_ANDROID_RELEASE_STORE_PASSWORD`, `OZZYL_ANDROID_RELEASE_KEY_ALIAS`, `OZZYL_ANDROID_RELEASE_KEY_PASSWORD` আলাদা secure operator environment-এ দিতে হবে; কোনো credential chat/commit/log-এ নয়। Missing/incomplete key হলে `:app:assembleRelease` ও AAB release task `OZZYL_RELEASE_SIGNING_INCOMPLETE` দিয়ে fail closed; debug key এবং repo-inside keystore নিষিদ্ধ। `NODE_ENV=test A00_ANDROID_SIGNING_DISPOSABLE_QA=YES node scripts/mobile-android-signing-disposable-qa.mjs` শুধু ephemeral QA key দিয়ে signed APK + apksigner পরীক্ষা করে artifact ও key মুছে দেয়; **এটি Production signed APK, owner key, real device বা Play readiness-এর প্রমাণ নয়**। Production release-এ পৃথক version bump, owner key custody, SHA-256, Android10 physical printer/scanner UAT ও reviewer gate প্রয়োজন।

## 6. Module owner handoff contract (copy into every agent task)

```text
Ozzyl Billing — Reuse-First Implementation Contract

Module / single owner:
Current verified main SHA:
Existing source files, API/contract/tests:
Existing behavior to KEEP (web + Android):
Exact small change needed:
Native-only bridge actually required? Why existing plugin insufficient?
No-touch modules / other agent owner:
Security, shop/role, exact-money, stock/idempotency invariants:
QA: targeted + web + Android + PG18 + physical hardware if relevant:
Release impact: backend deploy / web deploy / new APK / Play AAB / docs-only:
Evidence: exact tested SHA, tests, issue(s), resulting merge SHA and blockers.

Rule: DO NOT create a replacement feature/app/module if matching implementation
already exists. Reuse, refactor or polish it. One implementation agent per module.
```

## 7. Documentation versioning / known blockers

- Current code in `main` supersedes historical “Android branch unmerged” references in [Android Play planning](../CAPACITOR-ANDROID-PLAY-STORE-20261111-BN.md) and [A00 Invoice Maker handoff](../MOBILE-INVOICE-INTEGRATION-HANDOFF-20261111-BN.md); their **release gates and module boundaries still apply**.
- Existing native camera scanner and UI QA evidence: [scanner](ANDROID-MULTI-PRODUCT-CAMERA-SCANNER-20261111-BN.md), [native media/CSV/labels](ANDROID-NATIVE-MEDIA-EXPORT-CAMERA-20261111-BN.md), [session and billing UI](CAPACITOR-ANDROID-UI-E2E-20261111-BN.md).
- Unfinished until independently verified: signed Play AAB/release track, physical receipt printer and 38 mm labels, app deep links/Google identity return, full user data/Play review acceptance, app update distribution. **Do not declare complete without source and device evidence.**
- Historical README or QA reports mention older SHA and deployment state; source identity must be reverified on every task. User confirmation of a specific scanner bugfix is not blanket confirmation of all hardware.

**Implementation policy:** নতুন feature-এর প্রথম deliverable = **“existing feature map + minimum delta”**। মানচিত্র ছাড়া বড় নতুন module/rewrite শুরু করা যাবে না।
