# Ozzyl Billing — Barcode Scan & Print Parity (2026-11-14)

## Scope and source policy

This work extends the existing Fastify/PostgreSQL + React/Vite + Capacitor Android barcode/stock system. NexoPOS was used only as a functional reference: its source is GPLv3, and no NexoPOS source code or PHP/Vue renderer has been copied into Ozzyl. This implementation retains Ozzyl's own BWIPP vector/PDF label engine, PostgreSQL writer and canonical stock/billing command.

## Behavior

- **Permanent internal identity:** Existing `O` + 6–12 digits Code 128/QR product labels remain unchanged, readable and print-compatible. Existing products and stock history are not rewritten.
- **Manufacturer aliases:** An owner may enter up to five real EAN-8, UPC-A, EAN-13 or GTIN-14 codes, separated by newlines or commas, for an individual product. The check digit, length and canonical GTIN-14 representation are validated. An alias is unique **within a shop**, not globally. Different shops may register the same branded item's GTIN. SKU remains independent.
- **Trust boundary:** The signed-in shop, membership and `active` status are still enforced on every scan lookup. A cashier cannot edit aliases or print settings. A different shop cannot obtain the other shop's product by scanning. Existing internal barcodes are never interpreted as manufacturer GTIN.
- **Scanning:** Keyboard-wedge HID and native Android camera accept supported manufacturer formats, normalize UPC-A and leading-zero EAN-13 to one GTIN-14 identity and resolve to the permanent Ozzyl product ID. Bad checksums and unknown codes do not silently become custom products. Repeated scans keep the existing cart quantity/stock guards.
- **Labels:** Native vector PDF and HTML fallback support Code 128, QR, EAN-8, EAN-13 and UPC-A; a manufacturer symbology can be selected only if the product has a matching real GTIN. Labels are kept at their exact physical size, with whole-dot modules, quiet zones and clipping/fit rejection. Printing never moves stock.
- **Settings:** The existing server-side shop print defaults remain available. Up to 10 **named presets per device and shop** can also be saved, selected and deleted in local browser storage; these are not cloud-synced. The new test-print action produces a single correctly sized label for calibrating actual hardware.

## Database/release safety

New forward-only additive migration candidate: `080_product_manufacturer_barcode_aliases.sql`, following the existing immutable `065` prefix. It adds shop-scoped alias rows, unique `(shop_id, gtin14)`, product FK, forced RLS, and restricted select/insert/delete grants. Product and alias changes share one transaction, with append-only audit history for identity changes. Historical migration files are **not** modified.

**A00 must confirm migration number 080 remains unreserved at main integration time and re-run exact combined-SHA tests.** No automatic production SQL, merge, or deployment occurs from this task branch. A production release also requires the approved backup/independent restore gate and physical printer/scanner UAT.

## Verified local QA (2026-11-14)

- `npm run typecheck`: PASS.
- Focused barcode/label/preset tests: 21/21 PASS.
- Browser barcode render/decode: Code 128, QR, EAN-8, EAN-13, UPC-A at 203/300 DPI: PASS.
- `OZZYL_RETAIL_BROWSER_QA=barcode npx tsx scripts/verify-retail-qa.ts`: 5/5 browser PASS, independent catalog contract PASS, repeat migration 0 applied and isolated restore PASS.
- `OZZYL_RETAIL_BROWSER_QA=barcode-api npx tsx scripts/verify-retail-qa.ts`: restricted PostgreSQL authenticated stock/alias/billing/cross-tenant suite PASS.
- `npm run build`: PASS.
- `npx cap sync android`, then `ANDROID_HOME=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 android/gradlew -p android :app:testDebugUnitTest --no-daemon`: 20/20 PASS.
- `git diff --check`: PASS.

Test-generated catalog screenshots are not implementation artifacts and should be restored before commit.

## Physical printer commissioning — NOT YET CERTIFIED

For every supported printer/label stock combination:

1. Choose the actual paper width/height and printer DPI (203 or 300), not an assumed receipt-paper size. Use a suitable Code 128 internal code for Ozzyl labels; use EAN/UPC only for actual manufacturer GTIN codes. Verify the fit indicator before printing.
2. Print **one** calibration label from Vector PDF with **100% / Actual Size**, no Fit-to-page, browser auto-scaling, smoothing or driver downsampling. Keep visible quiet zones and sufficient contrast.
3. Scan the printed label at least three times with the target USB/Bluetooth scanner or Android camera, then verify the exact product ID/name, quantity increment, tenant boundary and no accidental free-text input.
4. Repeat on all relevant physical devices and media types, including 38×25 mm rolls and larger sticker sheets, both 203/300 DPI where supported. Record printer model, firmware, driver, roll stock, scanner model, scan success and receipt evidence.
5. If a model fails, correct its printer profile or documented label dimension; **do not** shrink symbol modules or bypass checksum/tenant checks.

**Status:** local source/regression gates PASS; real-device physical scan/print and A00 integration/release gates remain pending. No blanket claim that every printer/scanner combination is certified.
