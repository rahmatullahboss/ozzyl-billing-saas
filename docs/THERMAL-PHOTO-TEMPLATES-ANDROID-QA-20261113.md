# Ozzyl Billing — Thermal Receipt Photo Templates + Android Dark Contrast (2026-11-13)

## Scope
- Three styles, each adapted to POS58 and POS80: Bangla Premium, Clean Retail, Bilingual. All previous templates remain selectable.
- Both browser/PDF print and Android Bluetooth Classic raster use actual authorized invoice fields, never sample-image values.
- Customer name/phone shown when present; bill number/date, payment method, quantity/rate, item totals, subtotal/discount (when applicable), grand total, paid and positive due.
- Zero due never renders a Due/Balance line, even for tracked orders.
- 80mm gets a 4-column table in HTML; 58mm uses a readable 2-line-per-item compact layout. Bluetooth raster uses a 2-line item hierarchy to preserve Bengali shaping.
- New photos represent visual concepts, not valid barcodes or verified order links. No fabricated QR/verification URL is generated.
- Short footer clearance. Android 3-LF paper feed before optional cutter retained for hardware safety.
- Dark mode: modal danger, secondary, primary buttons and template selector remain readable, focus visible.
- Android Classic SPP transport and packet size remain unchanged (no unnecessary user-visible 128/256-byte selector). Web BLE options remain separate.

## IDs
- `pos58_photo_premium`, `pos58_photo_clean`, `pos58_photo_bilingual`
- `pos80_photo_premium`, `pos80_photo_clean`, `pos80_photo_bilingual`

## Verification
- TypeScript production build PASS.
- 6/6 DOM visuals with no content overflow; 6/6 canvas sizes/customer/total/due/foot-clearance scenarios PASS.
- Dark receipt modal contrast PASS.
- Print registry + ESC/POS transport regression 14/14 PASS.
- Android emulator smoke PASS; no physical printer-certified results claimed.
- Android QA `com.ozzyl.billing` debug certificate, versionCode 3.
- Persistence through shop Branding/receipt settings requires the matching API print-profile registry to deploy with the new client. Older server versions may reject these new IDs until integration; modal quick selection remains available in the QA app.

## Limits
No production deployment or direct physical receipt/cutter acceptance was performed by this branch. Do not release only the new frontend to production if the server print-profile registry is older. Coordination with main integrator is required because other agents are changing `main`.
