# Ozzyl Billing — Existing Print Pipeline Reuse + Instant Ticket Expansion
**Date:** 2026-11-11 · **Implementation branch:** `task/reuse-invoice-instant-print-20261111` · **Status: isolated PostgreSQL + Web ticket QA PASS; physical Android/Play release NOT ready**

## Owner direction
Keep the current Fastify/PostgreSQL + React/Vite app, existing 19 size-aware print profiles, six invoice design families, invoice/receipt preview, browser Print/PDF, Web Bluetooth BLE raster ESC/POS, and unmerged Capacitor Android SPP/CSV/PDF branch. No Flutter rewrite or separate ticketing product. Reuse the printed document infrastructure instead of building an unbounded form or printer engine.

## Current code sources and boundaries
- [print-profile contract](43-PRINT-PROFILE-CONTRACT-BN.md): 58 mm / 80 mm thermal, A4/A5/Letter and 19 size-aware variants. Existing browser print and six invoice template families remain unchanged.
- `web/InvoiceTemplates.tsx` receives immutable, server-authoritative POS receipt snapshots. **Never fabricate a posted bill** just to print a queue ticket or doctor serial.
- `web/thermal-receipt.ts` already rasterizes Bangla receipts and exports `receiptEscPosCommands(canvas)`. `web/bluetooth-printer.ts` now shares a small `printBleCanvas` transport between ordinary receipts and ad-hoc ticket canvases. No new BLE driver or second ESC/POS codec.
- `task/capacitor-android-shell-20261110` holds existing Android Classic SPP receipt flow. This branch does **not** add an Android SPP generic ticket call; native hardware acceptance remains a separate integration task. Do not overwrite that branch or duplicate mobile plugin code.
- Staff permissions remain existing OWNER/CASHIER app authentication. Local saved ticket headers are **device-local non-sensitive settings** keyed by shop and ticket category; cannot be assumed to be shared across staff phones.

## Market research / why templates rather than industry-specific app modules
Square's live POS documentation describes order tickets, ticket stubs, printer profiles and configurable 58/80-style thermal typography. Its multi-purpose print routing demonstrates useful transferable patterns without adopting Square APIs:
- https://squareup.com/help/us/en/article/5194-print-order-tickets
- https://js.squareup.com/help/us/en/article/8245-set-up-printer-profiles
- https://js.squareup.com/help/us/en/article/8322-set-up-order-manager-on-your-point-of-sale

**Five compact template presets in P0:** doctor serial / chamber visit token, generic queue/service token, order pickup slip, repair/service job ticket, general information ticket. User chooses a preset. Business information is entered and saved once on current device; serial/reference and recipient are entered for each print; print/PDF or BLE is explicit. No automatic recurring print or arbitrary HTML template execution.

**Document types deliberately not conflated:** POS sale receipt, tax invoice, non-fiscal information ticket, queue booking confirmation, service order, payment acknowledgement and medical record are semantically different. The first new ticket flow is **information-only**. It does not assert a reservation, booked appointment, validated medical data, received payment, issued official invoice, fee collection or legal tax compliance. It never modifies existing payment/stock/bill tables.

## P0 implemented source on this branch
1. `shared/instant-print-contract.ts`: five discriminated ticket kinds, Bangla/English presentation, required reference, explicit date, input-length bounds, safety note. No invoice total or payment field.
2. `web/InstantPrintWorkspace.tsx`: same authenticated /app navigation, searchable preset menu, one-time shop+type local header storage, patient/customer reference ephemeral in React memory, live preview, paper dropdown.
3. `web/instant-print-thermal.ts`: canvas raster for 58/80mm, sent through the **same** ESC/POS strip codec and BLE sender used for existing receipts.
4. `web/instant-print.css`: responsive, dark-theme aware controls; thermal and A4/A5/Letter browser print style. Printed document is portaled outside the hidden app shell.
5. `web/retail/app-location.ts`, `web/main.tsx`, `web/MobileAppNavigation.tsx`: one permission-checked app route /app/instant-print for signed-in Owner/Cashier without changing cashier's financial report rights.
6. `tests/instant-print-contract.test.ts` and `browser-tests/instant-print.spec.ts`: exact value/money boundary and visual/print/BLE tests.

### P0 limitations intentionally disclosed in app
- No authoritative multi-device serial allocation. User must type serial manually. Do **not** show a "Next Serial" or "Confirmed Appointment" action that suggests central booking or uniqueness. Real multi-staff serialized tokens will need a server-side atomic shop+service+date counter with idempotency and transaction/replay tests.
- Locally saved header is for a device/browser profile only; it is not PostgreSQL shop-wide configuration, backup, or cloud sync. Patient/customer input is not saved to localStorage. It is visible in browser memory/printed page until closed.
- Browser print dialog can save PDF, but Android WebView native print and Classic Bluetooth generic ticket are not certified. Existing Android SPP receipt printing does not automatically handle these new document types. Device QA and adapter review mandatory.
- No online booking, HIS/EMR integration, consent capture, electronic medical record, payment collection, tax invoice, fiscal compliance or report analytics.
- Free/Pro entitlement and platform monetization remain separately specified in `INVOICE-MAKER-WEB-CAPACITOR-20261111-BN.md`. Do not advertise this P0 as the authenticated/guest Invoice Maker release.
- A ticket with patient name is potentially sensitive; use minimum necessary information, explicit user action to print/share and privacy disclosure. Play Console Health Apps Declaration/policy review may apply before marketing doctor-specific features on Android: https://support.google.com/googleplay/android-developer/answer/18265346

## Next small finishing slices (one owner per module)
**P1 web and UX:** unify print profile selection/preview appearance with existing invoice studio, use saved shop branding as read-only defaults, exercise PDF 58/80/A4/A5/Letter on real browser printers. Add targeted tests for 320px mobile, dark mode and Bengali glyph shaping. Keep exact CSS import and dynamic @page behavior verified, never claim printer hardware from PDF alone.

**P2 native adapter (existing Android agent):** use its `task/capacitor-android-shell-20261110` branch to add a bounded, authorization-preserving generic ticket bitmap/PDF action to existing SPP/native share plugin. Preserve existing payment/receipt idempotency; test camera/BT permissions, device availability and partial-print warnings. Do not add a second Bluetooth stack.

**P3 centrally shared profiles and optional numbered queue:** only after actual merchant need, design PostgreSQL shop-scoped `print_profile` presets and transactionally assigned daily counters; Owner can update header, authorized staff print; no clinical record in general-purpose billing database. This stage requires DB migration, RBAC/RLS, backup/restore, independent PG18 QA and real concurrent multi-device tests. No migration in P0.

**P4 invoices & business print extras:** reuse existing invoice template/financial data source for paid receipts; incrementally enable quote/estimate, delivery slip and payment acknowledgement only with real persisted source events. Free/Pro policy gates, ISO currencies and Play Billing remain under previously merged invoice maker contract. Do not market globally certified tax invoices or put a separate HIS inside POS.

## QA / release gate
- Current P0 unit and existing print profile tests (8 total): PASS at early candidate `f03d53f`.
- Current P0 TypeScript and Vite/API build: PASS at `f03d53f`.
- Local Chromium Web Quick Print (saved profile, patient data not stored, Bengali/English, PDF callback, 390px mobile, mocked BLE POS58 raster): **1/1 PASS** at `7d67da1`. Actual Chromium-generated POS58 and A4 PDFs verified through `pdf-lib` page widths. The test found and corrected the initial unsupported `@page{size:58mm auto}` CSS by applying measured, explicit thermal page dimensions.
- Initial run of legacy `browser-tests/bluetooth-printer.spec.ts` failed **before Bluetooth** due to HTTP 500 at bill creation. Identical failure reproduced on unmodified baseline `b6ba3e3`. A focused `npm run test:db` identified PostgreSQL error **missing `catalog_products.unit_code`**, because the shared local `ozzyl_billing` QA DB had not applied canonical `029_catalog_measured_units.sql`. **No shared QA DB/production schema was modified** for this task.
- On the same task source using unique disposable PG18 databases and existing safe script `scripts/verify-pos-isolated-release.ts`: `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts` **PASS**, including migrations/permissions, TypeScript, production build, **8 stock guard** + **18 operations** tests. QA DB `ozzyl_r08_qa_7445e13cfd5c0f61` was task disposable.
- `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=3 OZZYL_E2E_END_BATCH=3 npx tsx scripts/verify-pos-isolated-release.ts` **PASS**: existing `billing.spec.ts` + `bluetooth-printer.spec.ts` executed together in isolated QA PG18, with canonical migrations. QA DB `ozzyl_r08_qa_7e76464704f86cac` was task disposable.
- The feature branch's newest documentation-only evidence update has no runtime changes after latest tested `7d67da1`. **Full source-wide regression, independent review, Android SPP generic-ticket adapter, physical POS58/80 testing and signed Play release: NOT COMPLETED.** Do not merge/deploy this candidate based only on scoped PASS.
- No production deploy/Android signing. Do not merge runtime code to main before required checkout/regression gate resolves; document intended status separately.
