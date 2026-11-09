# Ozzyl Billing SaaS — Stock, Internal Barcode & Label Printing (Fastify) — ৫ নভেম্বর ২০২৬

## কী বাস্তবায়িত
এই পরিবর্তন একটিমাত্র PUBLIC SaaS-এর বর্তমান **Fastify + PostgreSQL + React/Vite** শাখার জন্য। Cloudflare Hono/Workers প্রার্থী, production, receipt CSS, R2, অন্য POS/NexoPOS workspace অপরিবর্তিত।

- Migration `sql/006_stock_barcodes.sql`: পুরোনো catalog পণ্যগুলো **untracked + 0 stock**, নতুন track-stock/stock-on-hand, স্থায়ী global unique `O100001`-ধাঁচের internal Code128 identifier, invoice line product link, owner movement history, shop label preferences, forced RLS/role grants।
- Owner: product creation with initial whole-piece stock, track-stock toggle, add/remove/correction with mandatory reason; immutable movement rows, owner history, stable barcode even if product details/price change.
- Cashier: dedicated scanner keyboard field. Enter → current shop's active product selected/quantity +1. Free-text invoice lines remain unaffected and do not consume stock.
- Posting: stock deduction + invoice/lines/payments/audit/idempotency **within the SAME PostgreSQL transaction**. Deterministic product row locking and whole-piece checks; insufficient stock returns available pieces. Concurrent 7+7 sales against 10 pieces leave 3, not negative.
- Owner void: invoice row lock, reversal history with UNIQUE reversal linkage, once-only restock. No historical price/total rewrites. Repeated billing/adjustment requests use stable server idempotency records.
- Labels: Code 128 (default) or QR. Same code on every piece; never decrements stock. Shop presets 38×25, 40×30, 50×25, 50×30, 50×50, 60×40, 100×50 mm plus custom width/height. Roll/A4/A5; configurable gaps, margin, columns; current stock piece count as default; confirmation for copies above on-hand. Multi-product batch.
- Printed label is isolated standalone HTML with `@page size` dimensions; browser Print/PDF and download-as-HTML supported without paid adapter. Black-on-white vector SVG, explicit Code128 10X and QR 4X quiet zones. Real-size preview includes selected dimensions. Barcode must fit at dot-accurate scale or print blocks with Bengali warning. Barcode engine/QR imported lazily only when owner opens labels.

## Libraries
- `@bwip-js/generic@4.11.4` (MIT, SVG-only generic package, ~3.65 MB unpacked). Lets BWIPP calculate Code128 checksum; no manually forged GTIN/EAN/UPC.
- `qrcode@1.5.4` (MIT, ~135 KB unpacked) for compact QR data matrix.
- `@zxing/library@0.21.3` (MIT, dev-only), `pngjs` (dev-only): independent decode of actual Chromium raster output. Newer `@zxing/library@0.23.0` requires Node 24, so use Node 22-compatible 0.21.3.
- CSS page size: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40page/size
- Print rules: https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Media_queries/Printing
- Quality guidelines: https://www.gs1au.org/resources/how-to-guides/creating-and-printing-barcodes
- Internal Code128 IDs are NOT claimed to be official GS1-issued GTINs. If merchant GTINs are supported in a future feature, their check digits must be validated separately.

## QA evidence
- `npm run db:migrate` against **ozzyl-billing-local** isolated synthetic QA PostgreSQL container, never production.
- `tests/stock.test.ts`: creation, initial history, owner/cashier permissions, forced RLS and cross-shop isolation, scanner identity, free-text vs tracked, fractional tracked denial, network retry idempotency, adjustment replay/mismatch, 2 cashiers attempting concurrent oversell, one-time void reversal, master price edits leaving historical amounts unchanged.
- `tests/labels.test.ts`: stable Code 128 and QR vectors, quiet-zone parameters, dot-size settings, 38×25 six labels, custom 50×30 ten labels, batch 6+10, large 100×50, invalid-size safeguards.
- `browser-tests/barcode-roundtrip.spec.ts`: Chromium SVG rendered/rasterized at scale and independently decoded using ZXing for both **203 dpi and 300 dpi Code128** and QR; all decode original internal code.
- `browser-tests/stock-labels.spec.ts`: owner product 6, actual pop-up/PDF `MediaBox` for 38×25 and 50×30, ten-label override confirmation, batch sixteen, scan twice → sell 2 → on-hand 6→4, mobile device label UI; old receipt PDF regression remains.
- `scripts/restore-drill.ts`: local in-memory pg_dump restored independently into a fresh throwaway PostgreSQL container, compare 20 metrics including stock totals, immutable movement ledger/hash, barcode code/hash, product-linked invoice lines, shop label preferences, and forced stock RLS.
- `npm run verify:release-local`: typecheck, all unit/API tests, production build, Chromium suite, independent QA restore, production dependency audit.

## ৯ নভেম্বর — একবার সেটিংস, পরের বার Quick Print
- আগে প্রত্যেকবার পুরো Barcode/QR printer form দেখা যেত, যদিও মাপ দোকানে সেভ ছিল।
- এখন সাধারণ প্রিন্টের modal শুধু নির্বাচিত মাপ, code type, printer DPI-র সারাংশ, পণ্যভিত্তিক label count, download ও Print/PDF দেখায়।
- “সেটিংস পরিবর্তন” খুললে পূর্ণ form, physical true-size preview ও “দোকানের সেটিংস সেভ করুন” দেখা যায়।
- মাপ, gap, margin, columns ও paper layout-এর সঙ্গে kind (CODE128/QR), DPI (203/300), নাম/দাম/SKU flags-ও দোকানভিত্তিক PostgreSQL-এ সেভ হয়।
- নতুন additive migration: `sql/031_label_print_preferences.sql`, নিবন্ধিত `src/migration-manifest.ts`-এ; audit event ও owner-only write বজায়।
- Print/PDF-তে পরিবর্তন অটোমেটিক সেভ হয় না; শুধুমাত্র “দোকানের সেটিংস সেভ করুন” সফল হলে নতুন default কার্যকর হয়।
- QA: পৃথক, auto-deleted local PostgreSQL database-এ ২৭টি migration, RLS/grants ও API test PASS; Chromium stock-label E2E PASS; ৬/৬ label unit tests PASS; TypeScript/build PASS।
- Shared development PostgreSQL-এ আগে থেকে duplicate SKU থাকায় তার migration preflight fail; সেটিকে পরিবর্তন করা হয়নি।
- Fresh synthetic DB-তে ৪টি shop, নতুন label flags ও ৩৯টি metric সহ source→restore parity এবং forced RLS PASS; offsite/production backup নয়।
- Full Node regression: ১৮৪ tests = ১৫৮ PASS, ২৬ SKIP, ০ FAIL। বিচ্ছিন্ন synthetic DB-র সঠিক port `ORDER_AGENT01_QA_PORT` দিয়ে order-delivery QA-র আগের ভাঙা setup ঠিক হয়েছে। Skip-গুলো অন্যান্য ফিচারের optional environment-gated tests; এগুলো PASS দাবি নয়।
- Label-specific Chromium E2E, unit/API, ৩৯-metric DB restore, build এবং `npm run test:ops` (১৮/১৮) PASS; production dependency audit-এ high vulnerability ০।
- `/data` storage preflight 441.48 GiB free (31.17%) PASS। GitHub `main` integration ও production R2 encrypted backup/restore gate আলাদা release step। Physical printer UAT-ও আলাদা।

## Hardware acceptance still required
**No physical first-scan claim yet.** The Chromium/ZXing decoding proves raster logic only. With both 203 dpi and 300 dpi thermal label printers and at least two ordinary USB/Bluetooth POS scanners:
1. Configure real 38×25 mm and custom 50×30 mm in the printer driver; print 10 identical codes at scale 100% without “Fit to Page”, headers/footers, clipping, scaling, fading or blur.
2. Scan every code 3× from normal checkout distance and on the intended packaging curvature; ensure all match the same shop product.
3. Compare scan speed and misreads against QR and manufacturer UPC/EAN labels where available; check print contrast/quiet zones, paper gap sensor, cut alignment, printer 203/300 DPI behavior.
4. Validate actual printed width/height using ruler/caliper, document model, DPI, media, driver settings and pass/fail evidence. Any machine failing normal first scan requires label size/module/print settings correction before launch.
5. Recheck printer’s exact custom dimensions, print material, quiet zones and barcode placement. Browser Print/PDF support does not guarantee every driver prints the exact selected size.

## Deployment boundary
No production migration, Cloudflare config, R2 backup modification, GitHub Actions, mandatory PR or deploy was performed by this agent. Only after local main integration/retest, a separately approved deployment must take a verified production backup and restore proof BEFORE migration 006, then migrate and release the existing Fastify app.

