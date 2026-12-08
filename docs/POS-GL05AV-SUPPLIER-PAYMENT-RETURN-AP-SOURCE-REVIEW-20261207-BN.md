# GL-05AV — Supplier Payment, Return Credit ও Recorded AP Reconciliation

**তারিখ:** ৭ ডিসেম্বর ২০২৬  
**স্থিতি (৮ ডিসেম্বর ২০২৬): LIVE_VERIFIED — READ-ONLY.** GL05AV source Main-এ non-force merge `02128e8297`; বর্তমান Production image `ozzyl-billing:gl05av-owner-ap-review-20261208` healthy। Full canonical 270-migration PG18 apply/no-op PASS; synthetic authenticated Owner HTTP 401/403/200/revocation PASS; source unit **6/6**, exact supplier PG18 **1/1**, Chromium mobile/desktop **10/10**, focused TypeScript ও সম্পূর্ণ API/Web bundle build PASS। Production app-only release-এ database container, 270 ledger, G07/G08 ও COM02 default-OFF policy অপরিবর্তিত। Full monorepo typecheck timeout, merchant-specific Owner UI UAT এখনো বাকি।

## Ownership, scope and dependencies

- Roadmap: GL-05, read-only AP settlement slice after GL-05AU.
- Branch: `task/gl05av-main-based-readonly-20261208`; base commit `12e70d67dff44d6102b5b1aa60a06f7f7291757f` (current Main-based, no 192-commit GL05AU overlay).
- This is intentionally independent of unmerged GL05AU/GL05AL–AT. Later integration must reconcile both Owner read-only sections without dropping either source contract.
- Source: `src/retail/gl-supplier-settlement-review.ts`.
- Integration: existing `loadInventoryAssetParityTx` in `src/retail/gl-inventory-asset-parity.ts`; Owner React report `web/retail/GLInventoryAssetParity.tsx`.
- Tests: `tests/gl05av-supplier-settlement-review.test.ts`, `tests/gl05av-supplier-settlement-pg.integration.mjs`, `browser-tests/gl05av-supplier.mock.spec.ts` with Vite fixture and browser config.
- Existing `gl-opening-supplier-payables.ts` retains its established recorded-AP opening-balance authority. This review does not replace, write into or back-post from it.
- GL05AU verifies receipt-to-payable linkage independently. **Zero recorded payables in GL05AV does not prove there are zero unpaid/unrecorded purchase receipts.**

## Recorded-only financial identity

For each eligible recorded payable up to a **completed Asia/Dhaka day**:

```text
Original recorded supplier AP = purchase_payables.original_amount_minor
Recorded payment = SUM(purchase_supplier_payments.amount_minor before cutoff)
Return credit = SUM(purchase_supplier_returns.credit_minor before cutoff)
AP offset = SUM(purchase_supplier_return_allocations.ap_offset_minor)
Refund receivable allocation = SUM(allocations.receivable_minor)
Remaining recorded AP = Original AP - Recorded payment - AP offset

Return credit = AP offset + Refund receivable allocation
```

These amounts are **integer minor units**; never floating point. Return credit is not all deducted from AP: supplier receivable and AP offset are separate. Manual payment methods and recorded cash drawer evidence do not prove actual bank disbursement or balanced General Ledger posting. Refund receipt amounts are not presently reconciled by this slice.

## Read-only query contract

- Runs only under shop-scoped, existing authenticated **Owner report** transaction; requires PostgreSQL `REPEATABLE READ READ ONLY`.
- Database-computed cutoff `(through+1) 00:00 Asia/Dhaka`; rejects non-completed day.
- Hard cap: 100 payables, 1,000 supplier payments and 1,000 supplier returns; over-cap returns all amounts and counters **NULL**, never truncated monetary claims.
- Each payable must link to a matching receipt/shop/order and identical original amount, with acceptable created_at order.
- Each payment must be a recorded-only positive event no earlier than payable creation.
- Each in-period supplier return requires correct and unique AP-offset/refund-receivable allocation, cutoff/timestamp consistency and matching physical negative SUPPLIER_RETURN stock movement.
- Negative remaining AP, return credit greater than original payable, non-integer/out-of-range money, missing source, duplicate payable or invalid split fail closed. **Any source conflict hides all overall money totals** rather than computing a misleading partial balance.
- Reads original tables using SQL `SELECT` only. No new SQL migration, no service writer, no journal EXECUTE/INSERT/UPDATE/DELETE permission.

## Status semantics

| Status | Interpretation |
|---|---|
| `NO_RECORDED_SUPPLIER_AP` | No payable in this reader's bounded scope; not a full purchase census |
| `RECORDED_AP_SOURCE_CONFLICT` | Invalid receipt/payment/return linkage or amount; money totals NULL |
| `RECORDED_AP_NO_ADJUSTMENT_GL_UNCERTIFIED` | Source AP exists, no recorded payment/return |
| `RECORDED_AP_ADJUSTMENTS_GL_UNCERTIFIED` | Recorded AP/payment/return splits internally consistent; not posted GL |
| `SOURCE_SCAN_OVERFLOW` | Hard cap exceeded; no counts or monetary totals reported |

In **all statuses**, `cashOrBankDisbursementVerified=false`, `supplierApJournalCovered=false`, `inventoryAssetJournalCovered=false`, `refundReceiptsReconciled=false`, `canPostJournal=false`. UI rejects forged true flags, contradictory counters and impossible financial identities.

## Verified local QA

Server-side isolated source QA root: `/data/pos/gl05av-source-qa-20261207`, populated from exact GitHub branch files, without modifying other agents' dirty worktrees.

Command:

```sh
node --import /data/pos/pos-gl05ah-main-integrated-qa-20261207/node_modules/tsx/dist/loader.mjs --test tests/gl05av-supplier-settlement-review.test.ts
```

**Source-only result:** 6/6 PASS, 0 FAIL. Cases cover split identity, zero-AP/no-adjustment, conflict/chronology, over-credit, integer/duplicate/bounds, same shop/cutoff read-only SELECT calls, transaction-mode denial and overflow.

**Actual PostgreSQL 18 minimal source result:** 1/1 PASS using an isolated throwaway database with FORCE RLS and minimal exact table interfaces. The test exercised actual SELECT SQL, no AP, matching GRN/AP, payment, split return+physical stock movement, source conflict, after-cutoff exclusion, duplicate allocation, cross-shop RLS and 101-payable overflow. The throwaway database was dropped. The portable regression is saved as `tests/gl05av-supplier-settlement-pg.integration.mjs`; the local-only adapted runner is `tests/gl05av-real-pg18.mjs` under QA root.

**Exact Purchase/Supplier migration replay:** **1/1 PASS** in a separate isolated real PostgreSQL 18 database using repository SQL `032_purchase_goods_receiving.sql`, `033_purchase_supplier_payables.sql`, `035_purchase_supplier_returns.sql` and `039_supplier_paid_return_receivables.sql` with minimal supporting legacy prerequisites. Checked SQL migration apply, actual immutable AP split trigger (payment 900 + return credit 200 -> AP offset 100 + refund receivable 100 on original AP 1000), created refund claim and recorded receipt, shop FORCE RLS isolation, runtime UPDATE denial, duplicate allocation rejection and later-than-cutoff payment exclusion. Database removed by test cleanup. Portable committed test: `tests/gl05av-purchase-migrations-pg.integration.mjs`. This is **four exact migration SQL files, not the complete migration manifest or live deployment**.

**Main-based focused TypeScript:** PASS for exact branch reader, Inventory Asset endpoint projection, historical valuation source and Owner TSX. QA fixture stubs only the unrelated existing `validateFinancePeriod` declaration and resolves React/PG types from the installed test environment. This is not the full app build.

**Isolated production Vite build of the exact Owner component:** **PASS**, using installed React/Vite dependencies and a standalone QA entrypoint; it is not the full application Web/API build.

**Main-based Owner Chromium test:** 10/10 PASS on **390px** and **1280px** using exact GitHub branch component with mocked Owner GET. Checked recorded AP, paid and credit split, false GL/bank assertions, missing AP projection, forged GL coverage, impossible net AP arithmetic and overflow hiding amounts. Portable tests: `browser-tests/gl05av-supplier.mock.spec.ts`, config `browser-tests/gl05av-supplier.mock.config.ts`, entrypoint `web/gl05av-supplier-preview.*`. QA was run in an independent temporary Vite/Playwright harness; main app was not deployed or restarted.

## Accepted implementation and remaining review

1. Source-level AP reconciliation, exact supplier SQL032/033/035/039 PG18, **complete 270-file canonical PG18 apply+replay**, and real synthetic authenticated Owner Fastify GET were verified locally. The local test did not access Production merchant identities.
2. Full current runtime API esbuild and Web/Vite production bundles (G07/G08 ON) PASS; focused API/Owner TypeScript PASS. **Full monorepo tsc timed out after 120 seconds**; do not claim it passed.
3. [Image-only deployment receipt](POS-GL05AV-IMAGE-ONLY-RELEASE-20261208-BN.md) confirms current Production image healthy, unchanged 270 migration ledger/PG container, unchanged runtime environment, G07/G08 system-wide true, COM02 public intake OFF and anonymous finance requests denied. No financial writer or extra migration activated.
4. **Remaining:** merchant-specific authenticated Owner browser/UAT, cross-check with independent pending GL05AU review, genuine refund receipts and bank/cash verification, full supplier payable and Inventory Asset GL source-journal coverage. These are not implied by a source-only success.

**Deferred on purpose:** Supplier refund-receipt reconciliation, Full Return/Stock Adjustment financial treatment, Opening Inventory immutable journal admission, exact GL debit/credit posting, bank settlement certification and all-shop Inventory Asset reconciliation.

## Integration note (2026-12-08)

A new branch was created directly from then-current Main rather than merging a diverged GL05AU task branch. The GL05AV integration has only this reader, two existing Owner report files, focused tests/browser fixture and documentation. It includes **no SQL migration, new GL journal writer, posted source kind or Production mutation**. Existing Main's inventory section remains intact. GL05AU is still independently unmerged and requires its own reviewed integration.

## Verified Main integration (2026-12-08)

- Non-force Main fast-forward commit: [`02128e8297`](https://github.com/rahmatullahboss/ozzyl-billing-saas/commit/02128e8297af7d070d8b963702b58e3c537a6250).
- GitHub comparison immediately after merge: `identical`, 0 ahead, 0 behind.
- Canonical tracker follow-up commit: `5aa49f6a0f34` records **MERGED / NOT DEPLOYED**.
- Production was not changed, no live merchant source or financial journal created, and no new canonical migration was added.
