# Ozzyl Billing SaaS — BLE Bluetooth POS Printing (2026-11-05)

**Existing app:** Fastify 5 + React 19 / Vite + PostgreSQL.  
**Scope:** optional, client-side Bluetooth thermal receipt printing from the existing posted invoice preview.

## Implemented
- Android Chromium secure-context `navigator.bluetooth.requestDevice` (explicit user gesture), GATT service discovery and writable characteristic selection.
- Connect, status, reconnect after disconnect, manual Disconnect, send progress, practical BLE chunk sizes 20/64/128 bytes.
- 58mm raster (384 dots) and 80mm raster (576 dots), ESC/POS `GS v 0` strip encoding, init+feed.
- Monochrome canvas rendering of Bengali/English receipt fields with grapheme-safe wrapping, without depending on thermal printer Bengali font.
- Uses existing authorized invoice receipt data; no new billing endpoint, mutation, tenant data exposure, payment recalculation or database schema.
- No auto-retry when a write fails; warns that partial receipt may already have printed. Leaves browser Print/PDF available for all five existing paper sizes.
- Proprietary non-ESC/POS printer services are not treated as compatible generically.

## Limitations
- Experimental Web Bluetooth support is not universal; intended for supported Android Chrome BLE GATT + ESC/POS printers, *not* arbitrary Bluetooth Classic/SPP printers or iPhone Safari.
- Real device service UUID, GATT characteristic, MTU/chunk size, buffer behavior, ESC/POS raster support and Bengali print quality **cannot** be certified from a mock test.
- Physical printer presence/receipt output is not attested. The UI reports that data was sent; operator should check printed paper.
- Receipts are thermal black/white; printing ordinary receipts does not confer NBR/EFD fiscal certification.
- Unsupported printer: use browser Print/PDF and an Android printing app compatible with the actual device.

## Files
- `web/bluetooth-printer.ts` — GATT connect, whitelist, data transport, manual failure handling
- `web/thermal-receipt.ts` — browser canvas 58/80mm Bengali invoice image
- `web/escpos-raster.ts` — bounded 1bpp ESC/POS strip encoder
- `web/BluetoothPrinterControls.tsx`, `web/bluetooth-printer.css` — accessible controls
- `web/main.tsx` — add optional controls to existing receipt preview
- `tests/escpos-raster.test.ts` and `browser-tests/bluetooth-printer.spec.ts`

## Verified local QA
- TypeScript and Vite + Fastify build: PASS.
- Unit/API tests: **18/18 PASS** including 3 raster codec tests.
- Operations tests: **3/3 PASS**.
- Chrome E2E tests: **17/17 PASS** across all existing flows plus 2 mock Bluetooth tests.
  - One mock prints 58mm then 80mm with the same connection; validates header, width bytes, 20-byte chunk bound and disconnect.
  - Another simulates BLE write failure; validates warning about partial output and no automatic resend.
- Isolated QA PostgreSQL restore: **PASS, 20 metrics, forced RLS**.
- Production dependency audit: **0 vulnerabilities**.

## Documentation / protocol
Reference: MDN `Bluetooth.requestDevice` and `writeValueWithoutResponse`; Epson ESC/POS `GS v 0` raster command. Confirm real printer protocol before promising compatibility.

## Release status
Record Git commit, main merge, remote push, R2 backup and live Docker smoke tests only after successful commands. No physical hardware proof.
