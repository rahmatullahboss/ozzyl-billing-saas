# GL-05AV — Supplier Payment, Return Credit ও Recorded AP Reconciliation

**তারিখ:** ৭ ডিসেম্বর ২০২৬  
**স্থিতি (৮ ডিসেম্বর ২০২৬):** latest Main-based integration branch; source-only unit tests **6/6 PASS**, real isolated PostgreSQL 18 minimal-schema integration **1/1 PASS**, isolated strict TypeScript checks for new reader + existing Inventory Asset API + historical valuation dependency and Owner TSX **PASS**, Owner Chromium mock Desktop/Mobile **10/10 PASS**। Full canonical-migration PG acceptance, real authenticated Owner HTTP, full Web/API build, Main merge ও Production activation **এখনো যাচাই/সম্পন্ন নয়**।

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

**Actual PostgreSQL 18 result:** 1/1 PASS using an isolated throwaway database with FORCE RLS and minimal exact table interfaces. The test exercised actual SELECT SQL, no AP, matching GRN/AP, payment, split return+physical stock movement, source conflict, after-cutoff exclusion, duplicate allocation, cross-shop RLS and 101-payable overflow. The throwaway database was dropped. The portable regression is saved as `tests/gl05av-supplier-settlement-pg.integration.mjs`; the local-only adapted runner is `tests/gl05av-real-pg18.mjs` under QA root.

**Main-based focused TypeScript:** PASS for exact branch reader, Inventory Asset endpoint projection, historical valuation source and Owner TSX. QA fixture stubs only the unrelated existing `validateFinancePeriod` declaration and resolves React/PG types from the installed test environment. This is not the full app build.

**Main-based Owner Chromium test:** 10/10 PASS on **390px** and **1280px** using exact GitHub branch component with mocked Owner GET. Checked recorded AP, paid and credit split, false GL/bank assertions, missing AP projection, forged GL coverage, impossible net AP arithmetic and overflow hiding amounts. Portable tests: `browser-tests/gl05av-supplier.mock.spec.ts`, config `browser-tests/gl05av-supplier.mock.config.ts`, entrypoint `web/gl05av-supplier-preview.*`. QA was run in an independent temporary Vite/Playwright harness; main app was not deployed or restarted.

## Pending integration and release

1. Re-run PostgreSQL 18 integration against the **current full canonical migration schema**, including refundable receivable schema and real Owner authenticated HTTP path, plus any affected rollback/transaction negatives. The passed minimal-schema PG18 fixture is not canonical-schema admission.
2. Run exact Main-based full TypeScript/Web/API build and authenticated Owner GET in an isolated canonical PG18 instance. The focused source TS and Playwright mock tests are PASS; full application build and real HTTP are not yet covered.
3. Confirm credit note/refund receipt/actual cash or bank confirmation separately; no implicit payout or GL journal assertion.
4. Review safe non-force integration and exact deployment readiness; no production mutation while these are unverified. Update the canonical GL-05 tracker after acceptance.

**Deferred on purpose:** Supplier refund-receipt reconciliation, Full Return/Stock Adjustment financial treatment, Opening Inventory immutable journal admission, exact GL debit/credit posting, bank settlement certification and all-shop Inventory Asset reconciliation.

## Integration note (2026-12-08)

A new branch was created directly from then-current Main rather than merging a diverged GL05AU task branch. The GL05AV integration has only this reader, two existing Owner report files, focused tests/browser fixture and documentation. It includes **no SQL migration, new GL journal writer, posted source kind or Production mutation**. Existing Main's inventory section remains intact. GL05AU is still independently unmerged and requires its own reviewed integration.
