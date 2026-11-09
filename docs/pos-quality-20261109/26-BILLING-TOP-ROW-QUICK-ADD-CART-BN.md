# Ozzyl Billing — Customer + Product Search Top Row, Independent Quick Add and Larger Cart

Date: 2026-11-09 (Asia/Dhaka). Source candidate based on main `d61fdea30416a38260e9195b7b842a26c16b885e`.
Scope: **React layout/CSS and browser regression only**. No SQL/schema, payment, stock, cash/credit accounting, customer record, barcode resolver, discount business rules, roles or idempotency changes.

## Merchant request

The old checkout left column stacked three large panels: customer information, search/barcode PLUS quick-add, and bill items. This consumed most of the screen height above the item editor. The merchant explicitly requested customer info and product search/barcode side by side in the first row, an independent full-width quick-add strip below, and most remaining vertical space allocated to editable bill items.

## Implementation

1. `BillingWorkspace.tsx` has a new `pos-entry-row` containing the **unchanged CustomerPicker** and the **unchanged search/barcode input controls**, with their keyboard shortcuts intact. On desktop they form a two-column row inside the left cashier workspace; on mobile they stack. The customer look-up overlay remains available and keyboard operable.
2. `pos-quick-panel` is separate from the product search section. Product results, thumbnails, stock flags, pricing, hit highlighting and quick-add click actions are preserved. The strip spans the entire available left column, with in-panel scrolling when >1 row. Server-search progress/errors display alongside results.
3. `pos-bill-items` remains third and gets the remaining viewport height on desktop >=961px wide and >=740px tall. Individual rows are editable in an independently scrollable pane; normal page scrolling is preserved on smaller/short-height screens.
4. Styles are in the isolated `web/billing-entry-grid.css`, imported after existing Billing CSS for scoped overrides. No global screen or old receipt styles changed. On small mobile, quick-add cards remain horizontally swipeable.
5. Existing customer selection, manual item entry, product image thumbnails, barcode Enter, discount (%) and BDT, payment method, hold, credit/delivery, receipt and server validations are unchanged.

## Local source acceptance

- TypeScript and production Vite/API build: PASS.
- Full isolated PostgreSQL Node suite on newly created disposable DBs: **153 PASS, 0 FAIL, 28 SKIP**.
- Dedicated private-media API integration: **5 PASS, 0 FAIL**. Ops safety: **18 PASS, 0 FAIL**. Production dependency audit: **0 vulnerabilities**.
- **20/20 local Chrome browser batches PASS** across **40 spec files**, each with a separate disposable PostgreSQL DB, deleted after testing. New `billing-entry-grid.spec.ts` tests 1440, 1366, 1120, 1024, 960, 768, 390 and 320px viewport layouts. It verifies customer/search adjacent on supported desktops, quick-add directly below, cart directly below quick-add, bill panel >=190px, first "+" card visible, no horizontal overflow, confirm visible, stacked mobile fields, and internal scrolling of long 10-row invoices.
- Existing `pos-flow-responsive-audit.spec.ts`, discount receipt, catalog/barcode and mobile invoice submission tests remain PASS.
- Browser synthetic shop/objects are local only; no real merchant data was modified by QA. Screenshot and PDF visual artifacts generated in `docs/visual-evidence` are **excluded** from source commit.

## Release gates / operational requirements

- Before deploying, confirm latest main and exact merged application SHA; non-force merge only.
- Require healthy existing Docker app+PostgreSQL/tunnel, available disk and valid two-file `compose.yml` + `compose.retail-media.yml`.
- Prior to app recreation, run encrypted combined production PostgreSQL + private media R2 backup, download checksum verification and independent restore with active image metadata reconciliation; fail closed on any error. Never reset DB or media volumes.
- Rebuild and recreate **only** `ozzyl-billing-app-1` from tested source. Verify running image ID, updated entry-grid CSS in production bundle, local `/api/ready`, private media unauthorized HTTP 401, DB RLS/migration invariants and healthy app/DB containers. Run the same independent R2 backup/restore after deployment.
- Do not claim actual merchant-device acceptance through public Cloudflare until the owner visually checks the new layout on their own monitor.
