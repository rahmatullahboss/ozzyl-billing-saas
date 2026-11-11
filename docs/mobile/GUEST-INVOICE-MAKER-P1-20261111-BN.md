# Ozzyl Billing — Guest Invoice Maker (P1) Implementation Handoff

Date: 11 November 2026 · Module owner: **one Invoice Maker agent** · Branch: `task/global-invoice-maker-free-mvp-20261111` · Public release: **HOLD**

Canonical requirements: [Invoice Maker Web + Capacitor Contract](../INVOICE-MAKER-WEB-CAPACITOR-20261111-BN.md) and [Reuse-First Web/Android Runbook](WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md).

## Existing code reused (no replacement POS, backend or Android app)

- The current React/Vite app's **`web/main.tsx`** renders new public `/invoice-maker` lazily; route works before authenticated `/api/me` resolves, with existing identity-token routes preserved.
- Existing six invoice style choices from **`web/InvoiceTemplates.tsx`** and Ozzyl `brand-tokens.css` supply appearance; reused React theme and app asset pipeline. **Never pass a guest document into POS `InvoicePaper`:** it renders “SALES INVOICE”, BDT-specific payments and merchant receipt semantics. `GuestInvoicePaper` is a presentation-only, separately scoped document view, **not** a second POS invoice or template engine.
- Existing `@capacitor/core` / Android `MainActivity` and WebView are reused, with one small `OzzylGuestInvoicePrintPlugin`. Its Android PrintManager opens user-controlled **Print / Save as PDF**. Browser uses its print dialog; existing browser/Android print settings remain unchanged.
- The existing Fastify auth, shop invoices, stock, ledger, payment, product and migration code **are not changed**. Only `scripts/verify-agent01-039-matrix.mjs` QA migration count was made dynamic from the canonical migration manifest (51 at implementation time), so disposable PG18 browser QA continues to run as the schema evolves.

## Implemented feature-slice

1. Public **`/invoice-maker`** accessible without email/login from landing page and Android login page. Signed-in POS is not required.
2. Local business + customer snapshots, date and due date, up to 50 manual items/services, quantities with 3 fractional places, price, discount, tax percentage, shipping and notes/terms.
3. English and বাংলা invoice language, A4/A5/Letter choice, six pre-existing visual themes, seven explicitly supported currencies BDT/USD/EUR/GBP/INR/JPY/KWD (0/2/3 decimal scales, no FX conversion). Amounts calculated as **BigInt minor units** with per-line HALF_UP, explicit bounds and validation. Guest amounts never update posted POS receipts.
4. `LOCAL-XXXXXXXX` provisional ID is local-only. It is **not** a merchant/server serial, receipt, tax invoice, verified payment or bank entry. No cloud issue/paid/void status, no stock or cash debit and no backend write.
5. IndexedDB (`ozzyl-guest-invoices-v1`) per browser profile or app sandbox, debounced local draft autosave after entry begins, reopen and history, delete, explicit JSON backup/export/import. SHA-256 digest detects modified/corrupted backup; import rejects existing IDs and never silently overwrites PII. Local capacity 100 drafts. **SHA-256 is integrity-only, not encryption or authenticity proof.**
6. Web browser **Print → Save as PDF** and Android native PrintManager **Save as PDF**. PDF preview uses the browser's Unicode/Bangla text shaping and dedicated print stylesheet. A 1-page sample PDF was verified in Chromium. This does not certify multi-page Bengali PDF on every device, direct PDF share from Android, or fiscal/tax compliance.

## Verification and safety gates

- `node --import tsx --test tests/guest-invoice-contract.test.ts`: 7/7 PASS (currency scale, fractional units, exact discount/tax, invalid date, no POS side effects).
- `npm run build` and `npm run mobile:android:sync`: PASS.
- `npm run mobile:android:qa`: Android 15 emulator PASS, including **guest editor opens without sign-in and IndexedDB draft reloads after WebView restart**.
- `OZZYL_A01_KIND=browser OZZYL_A01_START=9 OZZYL_A01_END=9 ... scripts/verify-agent01-039-matrix.mjs`: isolated PG18 migration/replay PASS, three Chrome cases PASS. Verifies guest route, exact displayed totals, PDF bytes and 1-page PDF, browser print, local IndexedDB persistence, JSON backup import, SHA-256 corrupted-backup refusal, no silent cross-profile reads, no POS financial writes. Actual disposable DB and temporary test role were cleaned.
- **Still required before production deploy:** independent source/financial/security review, full regression of changed shared app route, backup/restore and rollout approvals, real Android print PDF share destination, 10/50 line Bangla/multi-page print QA, and physical-device acceptance. Play release is separate.
- Nothing in P1 alters `src/app.ts`, SQL, POS payment/stock/ledger or live merchant records. Do not deploy based on a successful feature-branch build alone.

## Next owned stages (do not duplicate this implementation)

P1 polish: long Bengali PDFs; optional logo/font treatment; protected local export/restore UX; Android saved-file flow and offline UI; additional browser accessibility/contrast; preview exactness. P2: signed-in standalone invoice lifecycle in a separately reviewed server domain with official numbering, tenant RLS, audit and partial payments. P3: verified Pro/entitlements and policy-compliant Android digital purchase (no unsupported billing claims). P4: advanced sync/recurring invoices only after MVP approval.

**Agent contract:** extend `web/GuestInvoiceMaker.tsx`, `web/guest-invoice-store.ts`, `shared/guest-invoice-contract.ts`, `web/guest-invoice-maker.css` and existing tests; avoid a second React app, Fastify API, invoice renderer or POS writer.
