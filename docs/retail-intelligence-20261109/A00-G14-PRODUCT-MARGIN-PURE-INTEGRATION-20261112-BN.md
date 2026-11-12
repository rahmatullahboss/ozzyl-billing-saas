# Ozzyl Billing — A00 G14 product-margin source-only integration

Date: 2026-11-12 (Asia/Dhaka)
Repository: rahmatullahboss/ozzyl-billing-saas
Integration owner: A00
Parent canonical main after Dealer translation: bdf90688acab9668535b83f7c43e57fda1204682

## Exact scope

Selected only the additive, non-posting `src/retail/ri06-product-margin.ts` and
`tests/ri06-product-margin-allocation.test.ts` from historical candidate
`task/agent07-ri06-line-cost-reconciliation-20261111`. The historical branch
is diverged and was NOT wholesale merged. Current RI-06 endpoint/service,
existing receipt/refund/COGS source, prices and financial posting remain unchanged.

The pure allocation contract requires an independently source-verified
invoice-level gross margin before grouping by immutable product ID.
It uses exact integer minor units, deterministic original-line discount
allocation, original partial-return credits and physical COGS recovery.
Missing evidence, duplicate line identity, impossible tax/return allocation,
over-recovered cost and mismatch of invoice/line sums all return UNKNOWN
rather than inventing historical margins. Negative, truly source-backed
gross margin is retained, never clipped to zero. No new SQL, migrations,
routes, subscription or shop permissions were installed.

The agent candidate's test fixture contained `overRecoveredLineCount`,
which does not exist in canonical main's `MarginInvoiceEvidence`.
A00 removed the stale excess test fixture field; the pure allocation
planner independently checks excess cost recovery and still has an
explicit rejection test. The canonical RI-06 evidence validator was
NOT silently overwritten by the stale source.

## Exact local selected QA

- `node --import tsx --test tests/ri06-product-margin-allocation.test.ts tests/ri06-verified-gross-margin.test.ts tests/ri06-*.test.ts` : 29 PASS, 0 FAIL, 0 SKIP.
- `npm run typecheck` : PASS.
- `npm run build` must pass on the combined source before final A00 merge.
- Production full report, restored-copy coverage and source-backed historical
  COGS percentages are NOT certified by these unit tests.

## Remaining G14 / G06 release gates

1. Independently examine the old branch's RI06 page service and 30/60/90
   comparison: conflict-safe forward-port onto current main, and no implicit
   full-period profit from a partial 25-row page.
2. Validate exact income/discount/credit/coupon/TAX and physically recovered
   cost evidence from real PostgreSQL 18; never use mutable catalog cost or
   inferred zero for unknown historical purchase cost.
3. Owner allowed versus Cashier 403 and cross-shop RLS denied in actual
   HTTP+PostgreSQL, bounded 250/251 or reviewed new 1000-invoice scan with
   EXPLAIN/BUFFERS and performance evidence; do not enable a new route before
   independent signoff.
4. Source 055 and subsequent forward-only migration checksum/role readiness,
   encrypted DB+private-media paired restore, complete finance/tenant test
   matrix and independent A00 production release decision.

**Outcome:** Source-only integration / runtime report activation HOLD.
