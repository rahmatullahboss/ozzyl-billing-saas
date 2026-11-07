# Agent 01 — Partial line/quantity return API, A00/A06 integration handoff

**Date:** 2026-11-07 (Asia/Dhaka). **Base:** `334c1cadfbac9a898ebdf3043fa495f6c65475ef` (Agent 01 pre-partial commit, RC ancestry `816afcd`). **Worktree:** `/data/pos/ozzyl-billing-golive-a01-partial-20261107`. **Status:** backend code and disposable QA only; independent A00/A06 integration not yet performed. No live data touched, no main merge, no push, no deploy.

## 1. Final server contract — A00 must freeze, Agent 06 must consume

Existing endpoint, owner-only: `POST /api/shops/:shopId/orders/:invoiceId/returns`. Header `Idempotency-Key` remains mandatory. Existing `FULL_UNDELIVERED` and `FULL_RETURN` payloads retain their behavior. Additive `scope:"PARTIAL_ITEMS"` request:

```json
{
  "confirmed": true,
  "scope": "PARTIAL_ITEMS",
  "reason": "Customer returned one inspected item",
  "expectedCreditBeforeMinor": 0,
  "expectedCreditMinor": 9500,
  "refundAmountMinor": 0,
  "items": [
    {
      "invoiceLineId": "THE_SHOP_SCOPED_INVOICE_LINE_UUID",
      "quantity": "1",
      "receivedQuantity": "0",
      "inspected": false,
      "restockable": false
    }
  ]
}
```

For a manual money-out, set `refundAmountMinor` to a positive integer and add `method:"CASH"|"MANUAL_MOBILE"|"MANUAL_BANK"`, optional `reference` (1–120 chars). `receivedQuantity>0` requires explicit `inspected:true`; `restockable:true` is permitted only when previously SALE-recorded, physically received inventory is eligible. Damaged/nonrestockable received goods must use `restockable:false` (physical stock does not increase). Unhanded cancellations use `receivedQuantity:"0"` and release only reservation.

The request's `quantity` is the TOTAL quantity being credited **in this batch**: the sum of the physically received quantity and the undelivered quantity being cancelled. Never treat total delivered items as newly returned by default. Return quantity and receipt are separately bounded by immutable original handover history and prior partial-return quantities.

**Exact response** (201 first write; 200 same-key replay):

```json
{
  "scope": "PARTIAL_ITEMS",
  "status": "POSTED",
  "returnId": "uuid",
  "invoiceId": "uuid",
  "creditMinor": 9500,
  "refundAmountMinor": 0,
  "cumulativeCreditMinor": 9500,
  "cumulativeRefundMinor": 0,
  "adjustedTotalMinor": 38000,
  "netReceivedMinor": 20000,
  "dueMinor": 18000,
  "refundId": null,
  "method": null,
  "reference": null,
  "recordedOnly": false,
  "externalReversalExecuted": false,
  "effects": [
    {
      "invoiceLineId": "uuid",
      "releasedPieces": 1,
      "restockedPieces": 0,
      "returnedQuantity": "1",
      "receivedQuantity": "0",
      "creditMinor": "9500"
    }
  ],
  "allReturned": false,
  "recordedAt": "ISO-8601",
  "replayed": false
}
```

The example is schematic, not a runtime-captured UUID; real values come from PostgreSQL. A completed entire return using multiple `PARTIAL_ITEMS` events sets `status:"REFUNDED"`, `allReturned:true`, `delivery_stage:"CANCELLED"`, and `dueMinor:0`. A separate `FULL_RETURN` after partial adjustments fails closed: submit the remaining quantities using `PARTIAL_ITEMS` instead. Remaining order stays `POSTED` and eligible for remaining due collection or handover.

**Credit calculation:** integer poisha, PostgreSQL-backed server-authoritative. Deterministically allocate original discounted invoice subtotal to original invoice lines by `floor(lineGross * netTotal / totalGross)` for each line except last (last gets the exact remainder), preserving invoice total. Per-line cumulative return credit = `floor(allocatedLineNet * totalReturnedQuantityMilli / originalQuantityMilli)`; new event credit = new cumulative share minus prior credited share. This telescopes across multiple events and accounts for per-line original discount exactly. The client-supplied `expectedCreditMinor` is an *optimistic expected server quote*, never money authority. Implement a UI preview with matching checked integer arithmetic or have A00 approve an additive read-only server preview before making the new action visible.

**Financial invariant:** `adjustedTotal = originalTotal - cumulativeCredit`; `netReceived = originalCollected - cumulativeRecordedRefund`; `due = adjustedTotal - netReceived >= 0`. Require `refundAmountMinor <= min(eventCredit,netCollected)`; reject over-credit, over-refund, negative due and partial-credit-without-required-money-return (no store-credit balance mechanism). For credit-only, amount 0 means no money-out record. `recordedOnly` means manual bookkeeping; bank/bKash provider reversal is NOT executed.

**Concurrency:** `expectedCreditBeforeMinor` must equal the current cumulative noncash credit under invoice row lock; a duplicate different-key stale preview returns `STALE_RETURN_VERSION` 409. Same key/same payload replays 200; same key/different request 409. Owner membership and subscription are rechecked under transaction locks; all stock/credit/refund/audit/idempotency writes commit atomically. Cashier cannot invoke tracked return even if ordinary cashier refunds are enabled.

## 2. Data changes — additive migration 027, only after migration 026

- New `invoice_order_partial_returns`: one append-only event per return batch; credit, refund amount, actor, timestamp, reason.
- New `invoice_order_partial_return_lines`: append-only per-event/line physical receipt and unhanded quantities, inspected/restockable disposition, exact line credit, reservation release and stock restock pieces. Same-shop composite foreign keys + FORCE RLS; app role SELECT/INSERT only.
- Keep **existing `refund_records` as the sole recorded-money-out ledger**. Migration removes old unconditional one-refund-per-invoice constraint, replaces it with a `partial_return_id IS NULL` legacy unique index plus a unique per-partial-event index/FK. Original ordinary and terminal full refunds remain one-per-invoice; multiple item-wise partial refund events can now be represented. No earlier financial rows are rewritten.
- `stock_movements` uses `kind:'RETURN'` with `order_partial_return_id`, same-line FK and per-event/line uniqueness. Original 023 legacy SALE/VOID/REFUND uniqueness remains; RETURN no longer uses the one-per-line legacy index. No UPDATE/DELETE of immutable stock movements. Restock only from previously tracked SALE evidence and explicitly inspected/restockable returned pieces.
- Historical invoice quantity/price/discount, payment rows and handover-line events remain intact. Mutable delivery counters continue increasing for legitimate later handovers; separate return events explain reductions in net delivered and deliverable quantities.
- `src/order-delivery-repository.ts` returns `creditAdjustmentMinor`, `refundedMinor`, `netReceivedMinor`, `adjustedTotalMinor`, `dueMinor` from event history, plus additive line fields `returnedQuantity`, `returnedUnhandedQuantity`, `returnedReceivedQuantity`, `netDeliveredQuantity`. Order's own report includes *both* terminal and partial noncash credits, and only `refund_records` for money-out.

## 3. Mandatory Agent 06 / A00 integration checks, NOT certified here

1. **A06 owner `/reports/export.csv`**: `src/app.ts` currently `LEFT JOIN refund_records r` directly to invoices, potentially duplicating one original invoice into several rows when it has multiple partial refunds. Aggregate `refund_records` by `shop_id,invoice_id` or export the money events separately; preserve original invoice issue count/total and exact BIGINT poisha, distinct refund dates/methods.
2. **A06 `/reports/events.csv`**: union noncash credit events from both `invoice_order_returns` and `invoice_order_partial_returns` on their respective recorded dates. Aggregate cash refunds **only from `refund_records`**; never sum partial header refund_minor as a second cash movement. Payment events remain on their immutable received dates. Partial-return stock effects are NOT cash.
3. **A06 customer statement/detail & `src/customer-routes.ts`**: active due cannot remain `SUM(total_minor-paid_minor)`; use adjusted-total minus net-received per POSTED invoice. History must render **multiple** partial refunds and credits for one invoice, with exact reason/date/method, rather than one historic refund per invoice. Cashier remains barred from owner-only history.
4. **A06 receipts**: `src/app.ts` bill receipt query currently reads only first matching refund row for invoice. Replace the one-row assumption or explicitly show aggregate + event history. Keep read-only REPEATABLE READ snapshots and original sale snapshot.
5. **A03 finance/security**: run full tenant/OWNER/CASHIER/refund/void adversarial checks, table INSERT grants, locked owner revocation, quantity/drift/duplicate-key race and original-vs-current financial fingerprints after an A00 integration SHA.
6. **A05 production backup gate**: the current disposable restore script verifies 28 tables/22 FORCE-RLS, which does **not** prove the new two 027 tables are in backup/table fingerprints. Include these in full backup inventory and verify fresh encrypted production R2 database/media + independent restore before any release. Browser/device/live UAT remains separate.
7. **A00 migration collision gate:** verify `027_tracked_partial_return_events.sql` is still unused on all active agents/main before integration. Reconcile Agent 06's independent report changes first, then rerun native PG, Chrome, security and financial snapshots on one frozen SHA. NO production GO based on this Agent 01 branch alone. Do not cherry-pick `027` without its `026` dependency.

## 4. QA / status

The synthetic QA scenario covers 5 units, 3 delivered, 2 reserved, original gross 50,000 poisha less 2,500 discount, initial paid 20,000. First unhanded 1-unit return: 9,500 credit, no money-out, release 1 reservation. Second previously delivered 1-unit inspected/restockable return: another 9,500 credit, 5,000 manually recorded refund, physical +1. One remaining allowed handover then last 3-unit inspected return: 28,500 credit, remaining 15,000 manual refund, final `REFUNDED`. Sum: 47,500 original credit, 20,000 recorded refund, due 0, original payments/line prices intact. Also tested zero-paid credit-only, nonrestockable physical disposition, cross-tenant RLS, cashier denial, owner revocation, same/different-key concurrency, overrefund/overreturn and immutable writes.

- `npx tsx scripts/verify-a01-refund-qa.ts`: **23/23 PASS**, 0 FAIL/SKIP, native disposable localhost PostgreSQL, migrations 23/23 applied then zero replay.
- `A01_FULL_SUITE=1 npx tsx scripts/verify-a01-refund-qa.ts`: **137 total; 133 PASS / 0 FAIL / 4 SKIP**, serial native disposable PostgreSQL. Skips: R02 restricted media QA, R06 audit-focused QA, R10 optional Chrome matrix and R10 opt-in specialized suites, requiring their separately authorized test harnesses. SKIPs are not PASS. Existing old mocked stock fixture was updated only to respond to the new read-only partial-history query; it did not bypass stock checks.
- `npm run build`: PASS (Vite+API and typecheck), pre-existing chunk warning >500 kB is non-blocking. `npm run typecheck`: PASS.
- Synthetic isolated snapshot restore step: PASS, 28 existing table fingerprints/22 existing FORCE-RLS relations. This inventory **does not yet include new 027 tables** and cannot certify a production backup/restore. Direct native PostgreSQL QA separately asserts FORCE RLS on both new tables and verifies cross-shop invisibility and blocked UPDATE/DELETE.
- No Agent 06 or Agent 00 workspace was edited. They must independently review/accept this documented contract before integrating. No actual cross-agent acceptance or live deployment is claimed.
