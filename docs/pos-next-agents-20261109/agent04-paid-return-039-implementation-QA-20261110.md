# POSNEXT-04 — Migration 039 Paid Supplier Return Implementation & QA Handoff

**Date:** 2026-11-10 · **Agent:** POSNEXT-04 implementation only
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**EXACT development base:** `f8ef2cdc2512ec8c7e8ac2e070f0cfe0f4117b32`
**Frozen reference:** `freeze/pos-next-038-security-qa-20261110`
**Task branch:** `task/pos-agent04-paid-return-039-20261110`
**Planning brief:** `docs/retail-intelligence-20261109/16-POSNEXT-04-039-PAID-SUPPLIER-RETURN-IMPLEMENTATION-20261110-BN.md` on `plan/retail-intelligence-agent-delivery-20261109`
**Reviewed design:** `docs/pos-next-agents-20261109/agent04-paid-return-design.md` on `integration/pos-agent04-contract-corrections-20261110`.

## Scope and invariants

- New **`039_supplier_paid_return_receivables.sql` only**; migration 001–038 and their SHA-256 history remain unchanged. No 039 was found on latest `main` or the frozen 038 source at task start.
- Physical returns are still accepted-stock counter-events, restricted to unreserved on-hand quantities, and use original received-cost cumulative half-up poisha pricing.
- **Unpaid AP offset:** min(physical return credit, unpaid payable). **Supplier refund receivable:** return credit minus AP offset. Existing Supplier payments, order and receiving rows remain immutable and are NOT reversed, overwritten or treated as collection.
- One return posts exactly one immutable return row, allocation, optional claim, stock counter-movement, idempotency result and audit in one transaction. Mutation routes serialize on the existing purchase order row; duplicate keys replay and conflicting bodies reject.
- The existing owner-only request + transaction-checked owner/subscription guards also protect new **Credit Note event** and **Supplier Refund Receipt** endpoints. Credit Note lifecycle is an append-only event history, not an assertion that cash has arrived.
- Refund receipt is append-only recorded-only evidence. A partial receipt reduces only the refund claim balance; **NO bank deposit, bank-book transfer, cash drawer inflow, invoice payment or expense write** is produced by this action.
- 039 creates four FORCE-RLS tenant tables, composite source FKs, no UPDATE/DELETE for `ozzyl_app`, immutable UPDATE/DELETE triggers, invoker-rights integrity INSERT triggers that reject forged AP allocations, claim amounts and over-refunds.
- 039 legacy backfill rejects inconsistent historical Supplier return/paid credit totals, missing stock counter-movements, and non-reconciling per-line cumulative poisha before preserving older returns as AP offsets. No blind mutation of previous returns.

## New API / UI

- Existing `POST /api/shops/:shopId/purchase-payables/:payableId/returns`: now responds with `apOffsetMinor`, `refundReceivableMinor`, `refundReceivableId`, unchanged return/stock event identifiers and no collected-money claim.
- Existing `GET /api/shops/:shopId/purchases/:orderId/payables`: returns AP-due separately from refund-due, original paid total, return credit, recorded refund total and per-return append-only note status/evidence.
- New `POST /api/shops/:shopId/purchase-supplier-returns/:returnId/credit-notes`: requires Owner session, idempotency key and strict validated note reference/status; records immutable ACKNOWLEDGED/DISPUTED/VOIDED evidence.
- New `POST /api/shops/:shopId/supplier-refund-receivables/:receivableId/receipts`: requires Owner session, idempotency key, exact poisha string, method, reference and offset-aware receivedAt; rejects premature/future receipt and over-receipt.
- `web/retail/SupplierPurchases.tsx`: displays Supplier AP and refund claim independently; Owner can record Credit Note and partial supplier refund in the same purchase page, with source/retry IDs and visible recorded-only disclaimer.

## Reproducible QA

**Command:** `POSNEXT04_BROWSER=1 node --import tsx scripts/verify-supplier-paid-return-039.mjs`
**Runner safety:** refuses any database except local `127.0.0.1:55492/ozzyl_billing` using dedicated owner/app roles, creates a random `ozzyl_r08_qa_<16 hex>` disposable database and an independent local 038 cash-refund executor login. Both are **dropped in finally**, including on failure.

| Test layer | Verified result |
|---|---|
| PostgreSQL 18 migration clean apply | **35 applied, 0 skipped, 35 recorded** (001–039 canonical manifest; historical numbering intentionally nonconsecutive) |
| PostgreSQL migration second pass | **0 applied, 35 skipped, 35 recorded**, no schema modification |
| Node/Fastify/PostgreSQL Supplier, 038 Cash Refund, Cash Shift, stock/receiving and money regression | **66 PASS, 0 FAIL, 0 SKIP** |
| Real SQL adversarial tests | In the 66-pass set: cross-shop FORCE RLS, role permission denial, forged payment allocation/claim and refund receipt blocked, fully paid claim, atomic concurrent operations, stable idempotency, old 038 app-role payout denial |
| Playwright local Chrome | **2 PASS, 0 FAIL, 0 SKIP**: new 039 Owner claim lifecycle and existing Supplier purchase/receiving/return regression |
| `npm run build` | **PASS** TypeScript, Vite/React client and Fastify API bundle (existing Vite 500KB bundle warning, non-blocking) |
| Clean up | **PASS** disposable QA database and 038 executor login removed |
| Migration 039 SQL SHA-256 | `5f1821fa9fb37c12ff3cf61e5831e0edac894582b208cfc2c9e6d86b74d3d781` |

**Important:** earlier intermediate development runs failed while replacing obsolete 035 browser/spec contract assertions and while adding stricter SQL triggers. These were fixed and the last combined test run above is the recorded passing result. This is a development candidate; **NOT a production migration proof**. The clean-database test does not replace a realistic populated production-like 038→039 historical backfill rehearsal or A00 master review.

## Files changed for A00 review

`sql/039_supplier_paid_return_receivables.sql`
`src/migration-manifest.ts`
`src/retail/purchase-routes.ts`
`src/retail/purchase-schema.ts`
`shared/supplier-paid-return.ts`
`web/retail/SupplierPurchases.tsx`
`tests/supplier-paid-return-money.test.ts`
`tests/supplier-paid-return-api.test.ts`
`tests/supplier-purchase-api.test.ts`
`browser-tests/supplier-paid-return.spec.ts`
`browser-tests/supplier-purchases.spec.ts`
`scripts/verify-supplier-paid-return-039.mjs`

**Status:** QA-passing isolated candidate, **REVIEW/HOLD for integration**. A00 is solely responsible for code review, main integration, release and production schema decision. No production data was modified. No `main` merge and no deployment.
