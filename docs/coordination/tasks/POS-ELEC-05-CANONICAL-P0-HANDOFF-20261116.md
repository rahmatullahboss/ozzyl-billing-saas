# POS-ELEC-05 — Canonical Physical-Unit Serial P0 Integration Handoff
**Date:** 2026-11-16 · **Repository:** rahmatullahboss/ozzyl-billing-saas · **GitHub issue:** #49

## Source and release status
- A00 integration baseline: `44d1621d92f3fd9a98f0026da96c61801f163205` (`integration/a00-electronics-showroom-20261116`).
- Prior ELEC-05 foundation: `278c993558c99a8226b18afe0fe20c663543461e` (already included in A00 baseline).
- **Candidate branch:** `task/pos-elec05-canonical-p0-20261116`. Read exact HEAD SHA from the committed branch.
- **Local P0 canonical transaction and focused QA: PASS. Live activation: HOLD.**
- Main merge: **NO**. Production deployment: **NO**. Live database migration: **NO**. Existing migration SQL: **UNCHANGED**.
- Candidate SQL remains deliberately **UNNUMBERED** in `sql/candidates/pos-elec05-electronics-serial.sql` and unregistered in `src/migration-manifest.ts`. Only A00 owns the next forward migration number and checksum certification.
- `OZZYL_ELECTRONICS_SERIAL_ENABLED` defaults OFF; a new application with this branch does not activate serial tracking without the approved schema.

## Reused canonical writers and P0 behavior
1. **Supplier GRN:** existing `src/retail/purchase-routes.ts` captures actual serial lists against the exact original `purchase_receipt_lines` in the SAME GRN, stock movement, payable and idempotency transaction. No synthetic serials for historical stock.
2. **Basic checkout:** existing `src/app.ts` accepts per-line `serialNumbers`, checks shop-scoped product identity, posts canonical invoice/payment/stock, then calls `allocateCanonicalInvoiceSerials` **before transaction commit**. Missing/wrong/duplicate unit rolls back all writes. Exact serials are part of the immutable idempotency hash.
3. **Advanced checkout:** existing `createOrder` in `src/order-delivery-repository.ts` reserves stock and exact physical serials in one tx; immediate TAKE_NOW follows the existing handover writer and per-serial warranty activation.
4. **Partial handovers:** original handover rows/stock movements remain authoritative. `handoverCanonicalSerials` requires exact `ALLOCATED` IDs, quantity equality and actual handover-line identity, and activates individual original brand/showroom warranty dates.
5. **Cancellation:** original stock reservation release is followed by release of every remaining `ALLOCATED` serial in the same tx, without an extra inventory ledger.
6. **Full and partial returns:** canonical stock/return/refund writers remain authoritative. The serial sidecar validates original delivered units, releases remaining unhanded units, quarantines returned units, and marks inspected restockable units `AVAILABLE` without adding independent stock movements. Non-restockable original units become `RETURN_NONSTOCK`, never available for another sale. Basic full refund also requires exact unit inspection evidence.
7. **G10 adapter:** original partial-return and new replacement-order ports now forward `originalSerialNumbers` and `replacementSerialNumbers` within the existing G10 atomic transaction. There is **NO new exchange money or stock writer**. G10 route is deliberately unmounted/disabled by A00 until dedicated writer/migration/financial certification.
8. **Warranty:** brand/showroom terms snapshot per original physical unit and original invoice line. Independent serial-only claims work without inventing legacy `warranty_coverages`. Original claim invoice-line linkage remains stable even after inspected return and subsequent resale. DB rejects multiple active claims for same serial, wrong physical status, changed original warranty terms, expiry manipulation and repeated activation.
9. **Access:** serial options restricted to shop members; historical invoice/allocated/delivered unit lookup and claims owner-only except cashier own-today invoice refund lookup. All serial tables FORCE RLS and shop-composite FKs; cross-shop access rejected.
10. **Web/Capacitor Android:** one shared React `SerialSelection` component with checkbox and HID/manual scan input, exact quantity and state; wired into normal billing, advanced billing, partial delivery and return/refund forms. Same React WebView component will render on Android. Native Android camera/physical Bluetooth scanner/device UAT remain **unverified**, not PASS.

## Source change map
- Serial domain and API: `src/electronics-serial-canonical.ts`, `src/electronics-serial-domain.ts`, `src/electronics-serial-routes.ts`, `src/electronics-serial-contract.ts`, `src/warranty-routes.ts`.
- Existing canonical transactions: `src/app.ts`, `src/order-delivery-schema.ts`, `src/order-delivery-repository.ts`, `src/order-return-repository.ts`, `src/order-full-return-repository.ts`, `src/order-partial-return-repository.ts`, `src/retail/refund-schema.ts`, `src/retail/refund-repository.ts`, `src/commerce/exchange-preflight.ts`, `src/commerce/exchange-canonical-writer-ports.ts`, `shared/order-delivery-contract.ts`.
- Existing React UX and one shared selector: `web/main.tsx`, `web/BillingWorkspace.tsx`, `web/TrackedCheckout.tsx`, `web/TrackedOrders.tsx`, `web/retail/RefundDialog.tsx`, `web/retail/PartialReturnDialog.tsx`, `web/ElectronicsSerialPanel.tsx`, `web/order-delivery-api.ts`, `web/SerialSelection.tsx`, `web/serial-selection.css`.
- Unnumbered forward DDL: `sql/candidates/pos-elec05-electronics-serial.sql`.
- QA: `tests/pos-elec05-canonical-pg.test.ts`, `tests/pos-elec05-canonical-http-pg.ts`, `tests/electronics-serial-domain.test.ts`, `browser-tests/pos-elec05-serial.spec.ts`, `browser-tests/pos-elec05-serial-harness.html`, `browser-tests/pos-elec05-serial.config.ts`.

## QA executed in this isolated task branch

| Test | Result | What it actually proves |
| --- | --- | --- |
| `npm run typecheck` | **PASS** | TypeScript throughout repository |
| `npm run build` | **PASS** | Vite Web + Fastify API build; existing large-chunk warnings only |
| Serial, warranty and purchase quantity focused tests | **21 PASS / 0 FAIL** | Domain validation, old warranty and receiving parity |
| G10 existing atomic, preflight, financial and settlement suites | **29 PASS / 0 FAIL** | G10 unchanged safety composer; NOT a live G10 POST |
| A00 G10 release-scope audit | **3 PASS / 0 FAIL** | Confirms G10 remains HOLD/unmounted |
| `OZZYL_ELEC05_PG_QA=YES NODE_ENV=test tsx --test tests/pos-elec05-canonical-pg.test.ts` | **1 PASS / 0 FAIL** | Full historical migrations on a new disposable PG18 DB, manually applied unnumbered serial candidate, real Fastify atomic GRN, basic sale, distinct-key concurrency, tracked reservation/partial handover, warranty, cancellation, partial & full returns, basic refund, two-shop RLS, immutable claim history after return/resale and stock conservation |
| Playwright `--config browser-tests/pos-elec05-serial.config.ts` | **3 PASS / 0 FAIL** | Chromium desktop and mobile 390px serial chooser, quantity cap, HID text entry, owner invoice state, denied API response and overflow |
| `git diff --check` | **PASS** | Whitespace audit |
| Full Android APK, real phone hardware scanner, real retail browser multi-page Human UAT | **SKIP** | No test device or integration preview in this branch |
| G10 real exchange PostgreSQL/Chromium posting with restricted dedicated executor | **SKIP / RELEASE HOLD** | A00 exchange route/migration is intentionally not authorized yet |
| Production/backup/rollback certification | **SKIP** | No production change |

The real PG18 test creates a database whose name matches `ozzyl_ele05_p0_<14hex>` on localhost port 55492; it guards against live DB targets and drops its database afterward. The registered A00 migrations are applied unchanged first; only THEN the candidate SQL is applied in the disposable DB. It is **not** added to `schema_migrations`.

## A00 release and remaining blockers
1. **Migration approval P0:** review candidate SQL against latest A00 merge source and reserve a new forward-only filename. Confirm actual RLS, grants, index/FK lock time, migration checksum ledger replay and production-specific preflight. Do not rename/rewrite any applied migration.
2. **A00 shared stock/return review P0:** code paths are wired and passed local PG18; review incoming other-agent changes and current branch conflicts, required return-policy/physical disposition and attribution. Re-run the same focused integration on exact merge SHA.
3. **G10 real posting HOLD:** dedicated exchange writer/auth role/approvals, exact G10 migration and issuer, actual PG18 same-transaction partial-return+replacement exchange and finance reconciliation still need A00's separate release gate. This branch intentionally does not mount G10 routes or enable the flag.
4. **Web/Android acceptance:** browser selector harness passed, but actual Android physical barcode/IMEI camera workflow, native permissions, device scanner and signed APK not tested. The shared WebView includes a keyboard/HID-ready serial input; do not claim native camera acceptance.
5. **Customer invoice/receipt visual parity:** original per-unit brand/showroom terms are stored and searchable, but printing serial/IMEI on all existing POS/A4/PDF/secure customer invoice templates still needs independent print/UI acceptance on the integration SHA. This change does not rewrite historical invoices.
6. **Deployment:** feature flag OFF until A00 certifies migration, integration, tests, recovery and controlled activation. Do not merge main or deploy directly from this agent task branch.

**Final rule:** PASS is scoped to the tested source/tree and disposable PG18. Neither full finance G10 posting nor production/Android release is certified by the focused tests above.
