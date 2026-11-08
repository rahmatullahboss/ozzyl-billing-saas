# Ozzyl Billing — Nonempty Private R2 Media Rehearsal & Physical POS UAT
Date: **2026-11-08 (Asia/Dhaka)**. Status: **SYNTHETIC NONEMPTY MEDIA PASS; LIVE MERCHANT MEDIA/HARDWARE UAT PENDING**.

## Verification performed this turn
- Used the repository's **existing** `scripts/verify-media-offsite-synthetic.mjs` workflow, which creates a temporary privately stored WebP and executes the production-compatible encrypted media backup path.
- Invoked from the authorized local Billing checkout with protected environment loaded without printing credentials. The temporary synthetic directory is outside the configured real production media path.
- Result returned by the isolated workflow (no secret output):
  `{"status":"PASS","syntheticMediaObjects":1,"restoredBytes":80,"encryptedR2RoundTrip":true,"productionMediaDirectoryUntouched":true}`.
- It wrote a synthetic encrypted archive to R2 **qa-media** rather than the production `media` prefix, fetched it back, verified encrypted archive checksum, decrypted and independently restored the single nonempty WebP and checked its bytes. Temporary local synthetic folder removed in `finally`.
- The production media directory and merchant database were not modified. The QA R2 object is intentionally a separate synthetic backup, not a merchant image.
- The replay **does not** verify restoration of a real merchant's media objects **and matching live product_media metadata**. Last production backups included **0 actual objects/0 active metadata references**, so production nonempty restore remains uncertified.
- Separately reran `OZZYL_RETAIL_BROWSER_QA=product npx tsx scripts/verify-retail-qa.ts`: local disposable PostgreSQL migration twice PASS (24 applied, then 24 skipped), snapshot restore (28 tables/22 forced-RLS) PASS, Chrome **2/2 PASS**: CSV Import and branded invoice/print-format preview. Browser screenshot/print-format PASS is **NOT** an actual paper feed, cutter, printer driver, USB/BLE or Bangla glyph physical-device PASS.
- Additional targeted print/browser regression (local-only, randomized disposable PostgreSQL per invocation) using `POS_RELEASE_STAGE=browser ... npx tsx scripts/verify-pos-isolated-release.ts`:
  - Batch 2 (`bluetooth-printer.spec.ts` + `catalog-import.spec.ts`) **2 spec files PASS**. Mock BLE pairing/raster transport, 58/80 printer payload widths and disconnect/retry behavior; it does NOT connect to a real printer.
  - Batch 8 (`invoice-studio.spec.ts` + `landing.spec.ts`) **2 spec files PASS**. Includes settings-saved invoice templates, 50-line Bengali invoice on A4/A5/POS58 and browser print-size checks; it does NOT certify physical print output.
  - Batch 10 (`platform.spec.ts` + `pos-thermal-polish.spec.ts`) **2 spec files PASS**. Includes 8 distinct 58/80 thermal receipt raster templates at 384/576 dots and browser clipping checks; not a real paper/cutter test.
  - Combined **6/6 targeted spec files PASS**, each run with canonical local migration/grants/forced-RLS preflight. No new product, financial, database, customer, or media changes in production.
- A prior postdeploy production-copy verification of PostgreSQL source, tenant RLS and 7/7 financial integrity checks remains distinct and is not replaced by this media-only rehearsal.

## Current release unchanged
- Running public POS source `77ec802406d297b12c98d9872f27120f4283bba1` from GitHub; later commits to `main` are documentation and local QA only, not a new live image.
- Read-only check: Docker `app` and `postgres` healthy, tunnel running, local `/api/ready` returned `{"ok":true}`, 24 canonical PostgreSQL migrations.
- No migrations, production redeployment, product modifications, customer invoices or merchant payments in this task.

## Physical hardware acceptance procedure (Operator-only)
A shop owner or approved operator should use one authorized shop, a scanner and the actual printer. **Do not post sales to real merchant finances just to pass QA.** A shop-approved synthetic QA invoice, if needed, must follow existing controls.

| Step | Procedure | PASS evidence (redact PII) | State |
| --- | --- | --- | --- |
| 1. Owner and cashier auth | Sign in as authorized Owner and Cashier; compare access to Products, expenses and restricted views | Authorized role + time, no cookie or customer data | PENDING |
| 2. Large catalog name/SKU | Cashier type a SKU beyond first 200 products, select with Enter and click; confirm draft line, price and quantity | Safe test SKU, redacted screen, observed duration | LOCAL SYNTHETIC PASS / LIVE PENDING |
| 3. Scanner | Use physical USB/BLE scanner to scan an internal barcode repeatedly; ensure one scan equals one draft add and cart stock guard prevents beyond available stock | Scanner model, operating system, firmware and redacted screenshot | PENDING |
| 4. POS58 | Select thermal 58mm receipt profile and verify Bangla glyph, width, line wrapping, totals, margins/feed and cutter on device | Printer model, OS/browser, redacted receipt photograph | PENDING |
| 5. POS80 | Repeat on 80mm thermal profile; verify item-table columns, symbols, totals and footer | Device/driver model and redacted photo | PENDING |
| 6. A4/A5 | Render and test A4/A5 format and default browser print scaling; no clipped subtotal, discount or footer | Redacted sample, driver/paper information | PENDING |
| 7. Network failure | In an authorized synthetic test shop, reproduce successful POST with failed receipt GET, and unknown POST with same-key retry; never create duplicate sales | Idempotency evidence only from authorized test data | LOCAL TEST PASS / LIVE PENDING |
| 8. Identity change | Switch/revoke cashier membership; verify held drafts and protected catalog no longer persist | Permission response and no prior PII exposure | LOCAL TEST PASS / LIVE PENDING |
| 9. Real nonempty media recovery | Only when a legitimate approved media object actually exists: fresh encrypted R2 DB+media backup, checksum, independent restore with media metadata match, compare SHA-256 | Restored-file and referenced-metadata matching hashes | PENDING — 0 production media |

Record date, shop pseudonym/test ID, tester role, expected/actual, PASS/FAIL, screenshot without patient/customer data, hardware model and browser. Do not write passwords, session tokens, live bill numbers, customer names, emails, phone numbers or credential files into Git.

## Closure decision
- **Local nonempty encrypted R2 roundtrip and independent file restore: PASS.**
- **Actual live merchant image archive + DB metadata recovery: NOT CERTIFIED (no media objects exist yet).**
- **Printer/scanner and authenticated merchant operator UAT: NOT RUN.**
- No need for an additional production deployment to address this QA/documentation-only checkpoint.
