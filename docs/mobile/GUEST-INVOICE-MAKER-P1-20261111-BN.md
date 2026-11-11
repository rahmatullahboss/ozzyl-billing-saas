# Ozzyl Billing — Guest Invoice Maker (P1) Implementation Handoff

Date: 11 November 2026 · Module owner: **one Invoice Maker agent** · Branch: `task/global-invoice-maker-free-mvp-20261111` · Public release: **HOLD**

Canonical requirements: [Invoice Maker Web + Capacitor Contract](../INVOICE-MAKER-WEB-CAPACITOR-20261111-BN.md) and [Reuse-First Web/Android Runbook](WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md).

## Existing code reused (no replacement POS, backend or Android app)

- The current React/Vite app's **`web/main.tsx`** renders new public `/invoice-maker` lazily; route works before authenticated `/api/me` resolves, with existing identity-token routes preserved.
- Existing six invoice style choices from **`web/InvoiceTemplates.tsx`** and Ozzyl `brand-tokens.css` supply appearance; reused React theme and app asset pipeline. **Never pass a guest document into POS `InvoicePaper`:** it renders “SALES INVOICE”, BDT-specific payments and merchant receipt semantics. `GuestInvoicePaper` is a presentation-only, separately scoped document view, **not** a second POS invoice or template engine.
- Existing `@capacitor/core` / Android `MainActivity` and WebView are reused, with one small `OzzylGuestInvoicePrintPlugin`. Its Android PrintManager opens user-controlled **Print / Save as PDF**. After saving, **Share Saved PDF** opens the Android system Documents picker; the user selects the saved PDF and the app opens the system Sharesheet. It does **not** generate a second PDF renderer, auto-select a file or silently upload document data. Provider streams are validated off the UI thread for MIME, `%PDF-` header and 12 MB cap. Browser uses its normal print dialog.
- The existing Fastify auth, shop invoices, stock, ledger, payment, product and migration code **are not changed**. Only `scripts/verify-agent01-039-matrix.mjs` QA migration count was made dynamic from the canonical migration manifest (51 at implementation time), so disposable PG18 browser QA continues to run as the schema evolves.

## Implemented feature-slice

1. Public **`/invoice-maker`** accessible without email/login from landing page and Android login page. Signed-in POS is not required.
2. Local business + customer snapshots, date and due date, up to 50 manual items/services, quantities with 3 fractional places, price, discount, tax percentage, shipping and notes/terms.
3. English and বাংলা invoice language, A4/A5/Letter choice, six pre-existing visual themes, seven explicitly supported currencies BDT/USD/EUR/GBP/INR/JPY/KWD (0/2/3 decimal scales, no FX conversion). Amounts calculated as **BigInt minor units** with per-line HALF_UP, explicit bounds and validation. Guest amounts never update posted POS receipts.
4. `LOCAL-XXXXXXXX` provisional ID is local-only. It is **not** a merchant/server serial, receipt, tax invoice, verified payment or bank entry. No cloud issue/paid/void status, no stock or cash debit and no backend write.
5. IndexedDB (`ozzyl-guest-invoices-v1`) per browser profile or app sandbox, debounced local draft autosave after entry begins, reopen and history, delete, explicit JSON backup/export/import. SHA-256 digest detects modified/corrupted backup; import rejects existing IDs and never silently overwrites PII. Local capacity 100 drafts. **SHA-256 is integrity-only, not encryption or authenticity proof.**
6. Web browser **Print → Save as PDF** and Android native PrintManager **Save as PDF**, followed by user-selected **Share Saved PDF** through Android Documents and Sharesheet. PDF preview uses Chromium/WebView Unicode/Bangla shaping. CSS now keeps the document in normal flow, repeats table headers, and chooses A4/A5/Letter via paged-media rules. Both a 1-page sample and **50-line Bengali multi-page** invoices were verified in Chromium with `pdf-lib` page count and exact paper dimensions. This does not certify glyph rendering on every Android device or tax/fiscal compliance.

## Verification and safety gates

- `node --import tsx --test tests/guest-invoice-contract.test.ts`: 7/7 PASS (currency scale, fractional units, exact discount/tax, invalid date, no POS side effects).
- `npm run build` and `npm run mobile:android:sync`: PASS.
- `npm run mobile:android:qa`: Android 15 emulator PASS, including **guest editor opens without sign-in, IndexedDB draft reloads after WebView restart, and explicit native PDF document picker opens/cancels cleanly**. Earlier picker test exposed an actual WebView off-main-thread crash; fixed by dispatching WebView URL verification and SAF picker launch to the UI thread, and then re-tested PASS.
- `OZZYL_A01_KIND=browser OZZYL_A01_START=9 OZZYL_A01_END=9 ... scripts/verify-agent01-039-matrix.mjs`: isolated PG18 migration/replay PASS, **four Chrome cases PASS**. Verifies guest route, displayed exact totals, PDF bytes and a one-page PDF, **50 Bengali items across multi-page A4/A5/Letter**, browser print, local IndexedDB persistence, backup/import, SHA-256 corrupted-backup rejection, no silent cross-profile reads and no POS financial writes. The disposable DB and temporary test role were cleaned.
- **Still required before production deploy:** independent source/financial/security acceptance, full changed-route regression and production backup/restore/deploy gates, **real-phone Print → Save as PDF / selected saved-PDF → Sharesheet acceptance** (including printer/document provider interoperability), Bengali glyph visual review across long pages, and signed Play-release certification if applicable. The emulator verifies picker opening/cancellation, **not successful selection/sharing of a real saved document**.
- Nothing in P1 alters `src/app.ts`, SQL, POS payment/stock/ledger or live merchant records. Do not deploy based on a successful feature-branch build alone.

## Next owned stages (do not duplicate this implementation)

P1 polish: review long Bengali PDF glyph quality on physical devices, optional logo/font treatment, encrypted backups if explicitly approved (current checksum is integrity-only), Android picker actual-file handoff and offline UX, accessibility/contrast checks and preview exactness. P2: signed-in standalone invoice lifecycle in a separately reviewed server domain with official numbering, tenant RLS, audit and partial payments. P3: verified Pro/entitlements and policy-compliant Android digital purchase (no unsupported billing claims). P4: advanced sync/recurring invoices only after MVP approval.

**Agent contract:** extend `web/GuestInvoiceMaker.tsx`, `web/guest-invoice-store.ts`, `shared/guest-invoice-contract.ts`, `web/guest-invoice-maker.css` and existing tests; avoid a second React app, Fastify API, invoice renderer or POS writer.
