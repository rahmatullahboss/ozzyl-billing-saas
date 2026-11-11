# Ozzyl Billing Android — Camera, PDF/CSV, Private Media Integration

> **Historical camera implementation snapshot.** নিচে বর্ণিত WebView overlay camera scanner পরবর্তী সংস্করণে **native CameraX multi-product scanner** দিয়ে প্রতিস্থাপিত হয়েছে। বর্তমান code `web/NativeCameraScanner.tsx` + `android/.../OzzylCameraActivity.java`; বর্তমান [scanner report](ANDROID-MULTI-PRODUCT-CAMERA-SCANNER-20261111-BN.md) ও [canonical reuse/update runbook](WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md) দেখুন। PDF/CSV/private media-এর ঐতিহাসিক QA evidence এখানে বহাল।

Date: 11 November 2026
Branch: `task/capacitor-android-shell-20261110`

## Implemented in this branch

1. **Android live camera scanner**: ML Kit scanner for Code 128, Code 39 and QR. Camera/torch/cancel overlay integrated beside the existing POS barcode input, with native Android runtime permission. Only validated `O######` to `O############` stock barcodes trigger POS lookup; unrelated QR URLs/EANs/text are ignored. This does **not** replace USB keyboard-wedge scan or desktop behavior.
2. **Android 38 mm label PDF export**: `@capacitor/filesystem` + `@capacitor/share` write a bounded PDF to private app cache and open Android's explicit save/share chooser. Web browser PDF preview/download behavior remains unchanged. PDF size limited to 12 MiB. Private cache-only FileProvider; external/root path sharing denied in release gate.
3. **Financial CSV export**: `OzzylReportExportPlugin` streams an Owner-authorized sales CSV or events CSV from one pinned HTTPS host and shop-scoped URL to a temporary cache file, shares it using a grantable content URI, never sends the CSV or HttpOnly cookie to JavaScript. No redirects or automatic request retries. Cashier access continues to be denied by existing Fastify RBAC.
4. **Private WebP media bridge**: `OzzylNativeMediaPlugin` handles bounded WebP upload and read by explicit shop/product UUID and existing native CookieManager session. Upload preserves an idempotency key; existing Fastify owner-only permission and server-side Sharp re-encoding remain authoritative. The editor and lazy thumbnail use this on Android; the website keeps its existing browser XHR and image URL behavior.
5. **Tests**: TypeScript and native unit tests for barcode, PDF, CSV and WebP; Android native file sharing instrumentation; existing cookie/session/login UI tests. Disposable Fastify/PostgreSQL 18 E2E verifies Owner image upload + replay (one media-event row), private image read, logout and cross-tenant denial, Cashier read-only image and forbidden upload; Owner reports CSV success and Cashier CSV 403, alongside three posted QA invoices.

## Safety and release scope

- This is not a physical-device acceptance certificate. No hardware camera, Bluetooth Classic printer, POS58/80 receipt, 38 mm sticker printer, Android Sharesheet destination, or signed AAB has been certified on the actual target phone.
- Do not silently make financial submissions offline; bill writes still require a live HTTPS response and preserve existing server idempotency.
- Native media and report features do not change the live website, database schema, subscription or tenant rules. Temporary QA files, database and local TLS key are cleaned up.
- The signed/verified Android App Links domain association, real password-reset / invite / Google identity return flows, hardware pairing and release tracks remain open.

## Repeatable QA

```bash
npm run typecheck
node --import tsx --test tests/native-camera-scan.test.ts tests/native-file-export.test.ts tests/native-report-export.test.ts tests/native-product-media.test.ts
npm run mobile:android:sync
npm run mobile:android:qa
npm run mobile:android:qa:fastify
npm run mobile:android:release:preflight
```

**Go/no-go:** internal QA only until on-device scanner, Bangla thermal receipt + sticker printer, real private file sharing, authenticated identity deep links, signing and store acceptance are documented as PASS. Production remains untouched.
