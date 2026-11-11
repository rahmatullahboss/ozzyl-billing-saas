# Ozzyl Billing Android — Native Multi-Product Scanner (11 November 2026)

## User-reported defect

Internal QA APK `20f8bcc`: Android barcode tab focused an editable input, which opened the mobile software keyboard. The camera permission request completed, but the translucent WebView scanner overlay covered the native camera preview with a white/grey rectangle on a real Android phone (user screenshot). That design was not fit for production.

## Replacement — same billing, new camera screen

- Android barcode tab now opens `OzzylCameraScanner` (Capacitor native Java plugin). It requests camera permission then launches **a dedicated, non-exported `OzzylCameraActivity`**.
- The activity uses CameraX `PreviewView` in COMPATIBLE/TextureView mode, ML Kit Code128/Code39/QR analyzer and a 50/50 native layout: upper camera with mint aiming frame, lower scrollable scanned-product list. The layout accounts for Android 15+ system bars.
- Scanner screen contains **no editable field and no software-keyboard entry**, unlike the previous DOM overlay. Existing website/HID keyboard-wedge scanner behavior is unchanged.
- Each valid shop-issued `O`-prefixed barcode is resolved through existing `GET /api/shops/:shopId/products/scan/:code` with the native HttpOnly session; no extra API, no arbitrary URL or cross-tenant lookup.
- Only distinct active products are added. Holding one barcode in the camera view does not add duplicates. Each list row has product name, unit price, code and `+ / −` quantity buttons. Appropriate 0.1 unit increments apply to KG/L/M; available stock and maximum quantity are checked before increment. User can keep scanning **up to 60 distinct products**.
- `শেষ করুন` (or Android Back) closes the camera and returns selected codes + quantity steps to the existing React billing cart. Pending lookups prompt whether to wait or return with products already found. Nothing is billed just by scanning.
- React revalidates each selected barcode's live tenant, product, price and stock with the same scoped Fastify API before atomic cart merge. A shortage refuses the full batch, preventing silent partial additions. Customer/payment/discount and final bill submission remain unchanged.
- Removed unused old `@capacitor-mlkit/barcode-scanning` WebView preview dependency. Retained direct Android CameraX/MLKit dependencies and the existing secure native API transport.

## Test evidence

- `npm run typecheck` PASS.
- `tests/native-scanner-batch.test.ts` and `tests/native-camera-scan.test.ts`: 7/7 PASS, including repeated-scan selection, stock errors, fractional quantities, and rejection of external QR URLs.
- Android JVM `OzzylScannerCartTest` and `OzzylScannerPolicyTest`: PASS.
- Android instrumentation `OzzylCameraActivityTest`: native upper CameraX view and lower product list both present, no EditText/keyboard field; PASS on isolated Android 15 emulator.
- `npm run mobile:android:qa`: PASS including session, native sharing and scanner layout checks.
- `npm run mobile:android:qa:fastify`: PASS against isolated PG18: real barcode lookup, other-tenant 403, React billing, three QA invoices (no duplicates), media and CSV permissions. Temporary QA database cleaned.
- Security preflight and npm production dependency audit PASS.

## Acceptance boundary

**Software fix and emulator evidence do not prove the user's physical camera hardware works.** Install the new *Internal QA APK* to verify the camera preview, multiple scans, bottom list, plus/minus, cancel/close, and cart reconciliation on the actual TECNO phone. Use demo shop/test barcodes: the APK still connects to production Fastify, so do not submit real financial transactions for QA. Real printer acceptance and signed store release remain separate blockers.
