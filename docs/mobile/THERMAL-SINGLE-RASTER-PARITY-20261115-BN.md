# Ozzyl Billing — Receipt Preview ↔ Bluetooth Physical Print Parity

Date: 15 November 2026. Scope: UI/Android camera layout only; no migration, stock, finance, auth or backend writer changed.

## Root cause (observed with owner photos)

Receipt preview previously rendered `InvoiceTemplates.tsx` HTML/CSS, but Classic/BLE printed `thermal-receipt.ts` Canvas/ESC-POS raster. Modern POS was omitted from the photo-only legibility checks. The Legacy non-photo Canvas branch used ~16–29 dot text, omitted ordinary customer details, and did not draw the preview's framed total. The owner saw Modern POS in the app but a totally different small receipt on paper. Merely fixing CSS, enlarging some photo-template fonts or redeploying `main` cannot solve this dual renderer.

## Fix

- `useThermalReceiptRaster` renders one immutable receipt bitmap for the selected invoice, paper, language and template. Modal preview, browser Print/PDF and Bluetooth Classic/BLE use that **same Canvas**. Printing is disabled until the current bitmap exists; switching template discards the old bitmap.
- Modern POS Canvas now includes POS/RECEIPT header, large store identity, timestamp, customer name/phone, item quantity/price, black boxed large total and settlement/footer, with 203 DPI dimensions.
- Mobile receipt modal's preview is vertically scrollable rather than pushing printer controls and bottom actions offscreen. Dark-mode info panel text is legible.
- Native CameraX scanner allocates flexible height 40% upper camera / 60% lower product cart. No automated checkout or modified price/stock calculations.
- Existing Auto-Cut is unchanged, per-printer OFF/FULL/PARTIAL persisted; duplicate reprint confirmation retained. No automatic resend.

## Test evidence

- Browser receipt visual/raster tests: 7/7 PASS, including a Modern-specific missing-fields regression and a canvas identity/template-switch assertion.
- Targeted Classic/BLE cutter/scanner unit tests: 17/17 PASS.
- TypeScript + Vite/Node production build PASS.
- Android debug APK `versionCode=10`, `1.2.7-raster-qa.20261115`, Gradle build PASS; emulator native QA 6/6 PASS including 40/60 cart split.
- Physical 80Printer-52C paper output, actual cutting, paper width and scanner on the user's phone: **not verified remotely**. Visual equality means the bitmap queued to the printer is the same bitmap shown in the preview; printer firmware scaling or paper misalignment still needs real-device acceptance.

## Release notes

This is the existing Fastify/PostgreSQL + React/Capacitor product, not a second billing engine. The Android app embeds the frontend and must be reinstalled/updated to receive changes; web deploy alone cannot update APK content. Debug signer is consistent with preceding QA v1.2.6; it is not Play Store signing. The 2026-11-15 experimental Multi-Unit integration branch remains independent and must not be silently merged in a printing hotfix.

Test on a demo receipt: (1) choose Modern POS, (2) compare the raster preview with the paper, especially header, customer, boxed total; (3) scroll the compact modal and verify printer controls/actions; (4) confirm no accidental duplicate; (5) select Auto-Cut only if cutter supported; (6) open Camera Scanner and verify the product cart occupies the larger lower area. Never uninstall an app with important local data merely to install a debug build.
