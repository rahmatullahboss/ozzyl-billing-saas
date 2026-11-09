# Ozzyl Billing — একবার লেবেল সেটিংস, পরের বার Quick Print (live release)

**Date:** 2026-11-09 (Asia/Dhaka). **Deployed application source:** `b947d5a9173828baa18f5387e394903389cc081e`. **Host:** `billing.ozzyl.com`.

## Delivered
- Shop-level saved barcode/label configuration: physical width/height, gap, margin, roll/A4/A5 layout, columns, Code 128/QR, 203/300 DPI, show title/price/SKU.
- Routine print dialog now defaults to compact product/copy-count + stored-profile summary + Print/PDF/download. Expand “সেটিংস পরিবর্তন” only when a merchant needs to adjust configuration.
- Settings are saved only after the owner explicitly selects “দোকানের সেটিংস সেভ করুন”; per-job unsaved overrides remain possible. Existing inventory/receipt logic unchanged; label printing is not a stock movement.

## Tested source
- Exact application files matched the GitHub task branch; `main` was fast-forwarded without force.
- Native Node suite in new disposable PostgreSQL DB: **184 total / 158 PASS / 0 FAIL / 26 SKIP** (environment-specific skips are not claimed to have passed).
- Isolated PostgreSQL migrations **27/27**, app grants/RLS, API; barcode/label unit tests **6/6 PASS**, Chromium stock-label desktop/mobile & PDF/browser E2E **PASS**, ops tests **18/18 PASS**, TypeScript and production build **PASS**.
- Production dependency audit: **0 vulnerabilities** reported.
- Local synthetic source-to-restore: **39 metrics** verified including label preferences and forced RLS.
- Read-only storage preflight: **441.48 GiB free / 31.17%**, threshold met.

## Before production update
- Existing canonical production checkout and Compose overlay passed `config --quiet`.
- Encrypted R2 production database + product-media archive `ozzyl-billing-2026-11-09T13-52-16.966Z-1e8b719d.pgc.gcm`: **R2 download checksum MATCH, PostgreSQL RESTORE PASS, MEDIA RESTORE PASS, 1 object, 1 active metadata reference**.
- Restored-production-copy migration rehearsal (never on live DB): **2 migration attempts PASS**, 20 retained baseline metrics, 23 FORCE-RLS tables, least-privilege DB app role and two-tenant isolation PASS, finance integrity all zero differences.

## Production activation and checks
- GitHub verified deployed source commit: `b947d5a9173828baa18f5387e394903389cc081e`. Docker Compose built `ozzyl-billing:public` successfully using the canonical source and private media overlay.
- Live migration runner: first run `MIGRATION_PASS applied=1 skipped=26 ledgerEntries=27` (only migration 031 new); second run `applied=0 skipped=27` (idempotent).
- Recreated **only `ozzyl-billing-app-1`**. PostgreSQL volume and tunnel container were **not** restarted or recreated.
- App + PostgreSQL healthy; tunnel running. Local `/api/ready` returned `{"ok":true}`. Public config showed signup enabled.
- Read-only DB verification: 27 migration rows, `031_label_print_preferences.sql` present once, `shops.label_extra_preferences` present, `ozzyl_app` has column UPDATE, `invoices` and `product_media` FORCE RLS true.
- Served `/assets/StockLabels-BlEspKOr.js`: HTTP 200, contains “সেটিংস পরিবর্তন”, “দোকানের সেটিংস সেভ করুন” and label settings API route.
- Running app container image matches built image SHA `sha256:a71c8cef23dede313d33905c6c07dfab139145b78e072aec125bad8fbbd56db8`.
- Existing private media host bind at `/app/product-media` stays read/write.
- Post-deploy encrypted combined R2 backup `ozzyl-billing-2026-11-09T13-57-12.090Z-00d127b5.pgc.gcm`: checksum MATCH, PostgreSQL RESTORE PASS, MEDIA RESTORE PASS, 1 object and 1 active metadata reference.

## Manual acceptance still required
- Merchant should reload the authenticated Products view and confirm their saved printer profile/print flow on a real monitor.
- Actual 203/300 DPI label printer, scanner, paper dimensions, print scale, and first-scan reliability **were not physically tested**. No claim of device-level certification.
- Public Cloudflare/browser session verification is not equivalent to local readiness and served-asset checks; do not weaken anti-bot rules for automated probing.

This is a release-evidence document only. It does not require rebuilding the deployed application or reapplying migration 031.
