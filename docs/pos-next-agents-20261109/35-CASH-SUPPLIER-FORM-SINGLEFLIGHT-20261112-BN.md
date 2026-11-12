# Cash Drawer and Supplier Return — synchronous UI submit guard

**Date:** 12 November 2026 (Asia/Dhaka)
**Ownership:** A00, financial UI integration. Printing/barcode/repeated scanning are owner-accepted DONE and out of scope.

## Reproduced bug

The existing `web/retail/CashShifts.tsx` `run()` set React's asynchronous `busy` state but did **not** synchronously reject a second form submit. A new Playwright test dispatched **two Open Shift clicks in one browser task** before React had rendered the first state update. On the unpatched source the actual browser issued **two POST /cash-shifts/open requests**; expected **one**. The second request is not needed even when backend transaction and idempotency prevent duplicate financial effects.

The `web/retail/SupplierPurchases.tsx` `run()` guarded only the stale render-time `busy` value, so it had the same race window for purchase, supplier payment, returns, credit notes and recorded-only refund receipts.

## Safe change

Both pre-existing React components now acquire a synchronous `useRef(false)` `inFlight` guard **before** scheduling `busy` state updates. The guard is released in `finally` on both success and failure. No additional automatic retries were added; existing idempotency keys and replay/fail-closed handling stay unchanged.

The Chromium Cash Shift test asserts same-tick double-click → **one** Open Shift request. The Supplier paid-return test asserts same-tick double-click of refund-recording button → **one** supplier refund receipt POST; the remaining amount must still reconcile, be recorded-only, and must not produce automatic drawer/bank deposits.

## Local QA evidence

On an isolated current-main worktree and disposable localhost PostgreSQL 18:

- Before fix, Chromium Cash Shift regression: **FAIL**, expected 1 network Open Shift POST, actually **2**.
- After fix, `POSNEXT03_BROWSER=1 npx tsx scripts/verify-purchase-receiving-qa.mjs`: **52 native/API PASS, 0 FAIL, 2 gated SKIP; Chromium 1/1 PASS**, including one-request assertion.
- After fix, `POSNEXT04_BROWSER=1 POSNEXT04_BROWSER_SPEC=paid npx tsx scripts/verify-supplier-paid-return-039.mjs`: **66 native/API PASS, 0 FAIL; Chromium 1/1 PASS**, including one-request supplier refund assertion.
- TypeScript: `npm run typecheck` PASS; all disposable databases and scoped refund executor roles cleaned by the QA runners.

## Deployment/merchant boundary

This is a **frontend source fix**, not a backend financial mutation. No SQL migration, roles, provider settlement, stock count, R2 object, product scanner, printing or production container was changed by these tests. GitHub merge alone does not put the fix into the running Docker image.

Before a new app-only deployment, A00 must verify the latest running Docker source, exact intended candidate SHA, backend + 60/65 schema compatibility, fresh encrypted R2 DB+private-media recovery evidence, and approved rollback window. Do not overwrite another agent's newer release with a stale image. Real physical cash count, genuine supplier settlement and authorized Owner/Cashier witness remain distinct merchant acceptance, not synthetic test PASS.
