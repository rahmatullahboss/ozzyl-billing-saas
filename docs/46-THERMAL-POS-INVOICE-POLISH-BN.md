# Ozzyl Billing — Thermal POS Receipt Design Polish
Date: 2026-11-06
Project: rahmatullahboss/ozzyl-billing-saas

## Purpose
Improve professional usability of POS58 and POS80 receipts and gallery previews based on the owner's Studio screenshot. Keep the existing 19-print-template registry, all shop printer preferences, authorization, billing, invoice posting and financial totals unchanged.

## What changed
- **58mm**: replaces the cramped four-column invoice table with accessible two-line receipt rows: item name + line total, then quantity × unit price. Number markers, tight spacing and a bold total line remain readable across narrow rolls.
- **80mm**: clearer shop header, invoice/date metadata, uncluttered item ledger, highlighted total, payment rows and preserved authorised footer.
- Eight POS designs have distinctive black-and-white hierarchy:
  POS58 Compact Essentials, Minimal Strip, Dense Ledger, Bold Counter;
  POS80 Classic Receipt, Brand Signature, Modern POS, Itemized Retail.
- Real-looking mini receipt thumbnails replace reused A4-like invoice miniatures for thermal styles. The four POS cards occupy four actual gallery columns (fixes the old six-column/empty-space issue), switching to two columns on smaller screens.
- Live POS preview gets paper-roll background, perforated display-only edge, realistic paper width and larger/cleaner visual scale. These decorations **never print**.
- Thermal styles are monochrome and low-ink; no colored page background, decorative payment QR, fake invoice fields, fabricated taxes, tax compliance stamps, or client-side billing recomputation.
- When recorded payment is below invoice total, the display shows the calculated non-negative remainder. It is not an accounting write or tax statement.
- Bluetooth ESC/POS raster rendering now accepts the **same selected template** passed by the print modal; its B&W typography/spacing adapt to the chosen POS variant. Existing printer connection, chunking, progress, manual retry and BLE permissions remain.
- Device output is still a raster graphic for Bengali Unicode; physical printhead tests remain necessary.

## Safeguards and Tests
- Scope: presentation-only React/CSS and optional Bluetooth raster-style argument. No DB migration; no invoice numbers, totals, calculations or payment records changed.
- TypeScript and production build.
- Chrome: each of eight POS variants displays a distinct header/total hierarchy; all line totals remain exactly the stored amounts; print-screen text does not clip; mobile width fits.
- Browser: all eight raster bitmap styles have distinct pixel fingerprints, correct 384/576 dot widths for 58/80mm, and Bengali line text.
- Existing BLE mocked ESC/POS transmission, failure/no auto retry, full A4/A5 printing, 50-line invoice pagination, six page design templates, receipt modal and catalog checks.
- Production gate requires fresh encrypted R2 backup, independent PostgreSQL restore, no-force main merge/push, clean Docker build, app-only recreate, readiness/public signup/tenant security and post-deploy backup/restore.

## Physical UAT still needed
- 58mm & 80mm thermal printer print head/cut/margin/Bengali glyph testing.
- Both Chrome Print/PDF and Android BLE ESC/POS should be visually checked. Some models require manual character width or printer driver settings.
