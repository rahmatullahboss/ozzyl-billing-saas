# Ozzyl Billing — Barcode 080 production release (2026-11-14)

## Disposition

**LIVE: software source, migration and Docker runtime deployed.** The owner expressly requested real printer/scanner/mobile manual acceptance **after** this software rollout. No physical-device or Play Store certification is claimed.

- Target: `https://billing.ozzyl.com/`; production app accessible locally through `http://127.0.0.1:18788`. Automated external requests from the server receive HTTP 403 with `cf-mitigated: challenge` (Cloudflare Managed Challenge); this is **not** evidence of a browser/application failure or pass. Owner to verify through their ordinary browser.
- Exact production-scoped source: `release/barcode-only-20261114`, **`c166452005ae67064708338564627ed83a38799d`**. Base: the active minimal G11 release source `2dc80f8` plus only barcode changes and QA/release checks. Other unshipped `main` modules were not rolled out. GitHub `main` already contains the original barcode implementation `622bd2a`.
- New production image: `sha256:c13a1daa9229271b0527ba122a1adb7801a985c9090c213b078618e8e0e65527`, tagged `ozzyl-billing:public`.
- Original image: `sha256:8f944a76e76c87bfc129871875ce71c4503708be98a4beccfb1a564655c68dbc`, preserved as `ozzyl-billing:pre-barcode-20261114`.
- **Only `app` recreated** with the existing secrets and overlays. PostgreSQL was not recreated; Cloudflare tunnel was not recreated; private product-media host bind mount preserved. Post-deploy app and PostgreSQL health healthy; tunnel running; local `/api/ready` 200 and `/api/public-config` 200 with signup available.
- Runtime configuration: prior to and after deploy `scripts/barcode-production-runtime-preflight.mjs` compared **21/21** app environment settings; all matched. Existing Auth Session, Auth Control, Consent, Cash Refund DB writer credentials preserved; 065 Coupon ledger present but posting/management remain OFF; HTTP app contains no owner DB credential.

## Live migration

- Forward-only **`080_product_manufacturer_barcode_aliases.sql`** installed with the canonical transactional/checksum/advisory-locked migrator: `MIGRATION_PASS applied=1 skipped=61 ledgerEntries=62`.
- Second canonical run: `MIGRATION_PASS applied=0 skipped=62 ledgerEntries=62`; existing 61 entries unchanged.
- FORCE tenant RLS true; application role SELECT/INSERT/DELETE true and UPDATE false; zero synthetic manufacturer alias rows. Existing 15 historical invoices, 1 product-media reference and expenses payment/paid invariant remained intact.
- Safety rule: Do not roll back/drop migration 080. Previous compatible app image ignores added alias table if runtime rollback is necessary.

## Fresh R2 backup and independent restore

Before live schema change, the encrypted DB/private media archive pair was created, uploaded to private R2, re-downloaded, checksummed and independently restored:
- Database archive timestamp `2026-11-14T07:07:58.920Z`, encrypted SHA-256 `bb6a0cedaaef4d4e73d331210d1fabd1bf29f15b76da986a83ed73ffcd60e32e`.
- Private media timestamp `2026-11-14T07:08:17.328Z`, encrypted SHA-256 `c8a690c7274f4c5d83f29d0d84b3d45d269be6f69ffa22b85572ab1eccd0d7cc`.
- Authenticated R2 production DB copy upgrade rehearsal: canonical 61→62 **PASS**, no-op replay, 62 immutable hashes matched, 20 historical financial/stock data fingerprints unchanged, 7 financial checks, permissions, two-tenant isolation, media reference digest all **PASS**. No live modifications during rehearsal.

After deployment, a new encrypted DB/private media backup was created, R2-retrieved and independently restored:
- Database `2026-11-14T07:26:01.539Z`, encrypted SHA-256 `e68473bf63cf30de49428840099f893cecfc32a0f2235b1709ebc5c3f7c2946c`.
- Private media `2026-11-14T07:26:18.216Z`, encrypted SHA-256 `1f2d5d009b0b73e775c482e5b68dd235e0dbf2785b03ed25550939a74dc89111`.
- Actual one private media object / one active metadata reference matched. Backup objects retained. No live customer records or secrets included in this report.

## Regression and Android

- Six isolated PostgreSQL/native regression shards **639 PASS / 6 SKIP / 0 FAIL**. Historical tests expecting only 60 or 61 migrations were correctly updated to the current pinned 62-entry namespace; previous forbidden-EAN tests updated to accept only valid manufacturer GTIN and reject bad check digits. Security assertions were not weakened.
- Barcode label/check digit/presets unit: 21/21 PASS. Browser scan/PDF label/stock: 5/5 PASS. Android JVM/instrumentation PASS and real Fastify+isolated PG18 Android E2E 2/2 PASS. TypeScript and production Docker build PASS; ops 18/18 PASS; dependency audit 0 high-severity advisories; 21/21 running-env parity.
- Native QA APK (**debug-signed, not Play Store**): `versionCode=6`, `versionName=1.2.3-qa.20261114`, 29,764,216 bytes, SHA-256 `b6525a1bad01ce6d3583ddd65163022f3aeeebcf6fedc9d7b15e489e58372caf`.
- Verified private GitHub prerelease link: `https://github.com/rahmatullahboss/ozzyl-billing-saas/releases/download/barcode-qa-20261114/app-debug.apk`. GitHub login authorized for the private repository is required; debug APK signing may not match a previously installed production-signed app.

## Post-deploy read-only checks

- GET local `/api/ready`: HTTP 200 `{"ok":true}`.
- GET local `/api/public-config`: HTTP 200, signup enabled.
- GET local `/app/billing`: HTTP 200.
- Unauthenticated GET both permanent Code128 and canonical manufacturer GTIN scan endpoints: HTTP **401**, preventing anonymous stock/product lookup.
- PostgreSQL 62 canonical migrations, barcode RLS and grants verified, no existing manufacturer aliases; expense ledger parity true. Existing tunnel remains running.

## Manual device acceptance (owner)

1. In your ordinary web browser, open `https://billing.ozzyl.com/`, login as the Owner, confirm Products / Label Print / Billing pages appear and normal billing remains usable.
2. Use a real product with its existing `O` barcode; add a *genuine* packaging EAN/UPC (must pass check digit) in the Owner catalog. Test a separate shop for tenant boundaries if available. Do not invent GTINs for a retail product.
3. Set your actual label size, e.g. 38 × 25 mm, printer DPI 203 or 300, and print one calibration label at **100% / Actual Size**; turn off Fit-to-page scaling. Confirm full Code 128 / EAN bars and quiet zones are visible.
4. Scan the physical sticker at least 3 times using the USB/Bluetooth scanner and native Android camera. Confirm exact product, quantity increments, no duplicate product, stock rules and no barcode input when typing in customer fields.
5. Check 50 × 30 mm or your real second roll size, product price with Tk prefix, thermal printer/driver, actual cut behavior where supported; record printer/scanner model and failed scan/photo if any.
6. Android test APK is **QA/debug only**, best installed on a spare test phone. Do not replace a production-signed app with mismatched signature/uninstall without safeguarding local app data. Official signed distribution requires a separate signed release and device acceptance.

If physical UAT fails, correct device/printer profile or code fit, keep universal feature enabled, and do not disable tenant access controls or reduce GTIN checksum validation. Runtime rollback (not schema deletion) may be required for a genuine production regression.

## Release outcome

**Software-side code, SQL migration, verified production Docker deployment, signed-independent offsite recovery and private Android QA APK distribution are completed.** Real hardware/printer/scanner acceptance remains explicitly **UNVERIFIED** and is assigned to the Owner after live software deployment. Public automated 403 is a Cloudflare challenge, not proof of human browser failure.
