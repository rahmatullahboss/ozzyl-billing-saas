# A01 Stage 2 — tracked return implementation handoff

**তারিখ:** 2026-11-07। **অবস্থা:** এই worktree-তে source candidate; test/build/PG/browser/restore চালানো হয়নি। **Release: NO-GO until A00 external acceptance.** কোনো merge, push, fetch, PR বা deployment করা হয়নি। Base identity A00 contract-এ `a82e46f`; এই turn-এ branch/main SHA স্বাধীনভাবে যাচাই করা হয়নি। Result commit তৈরি করা হয়নি।

Binding decision: A00 worktree-এর `docs/production-readiness-20261107/qa/A00-REFUND-CONTRACT-DECISION-BN.md`। Owner instruction অনুযায়ী environment/Docker/process/network/credentials/npm/cache/installed PG/remote inspection বা setup করা হয়নি; শুরুতে শুধু `pwd` দিয়ে working-directory path দেখা হয়েছিল। পরে শুধু source/doc read, edit ও source diff inspection হয়েছে।

## সমর্থিত সীমিত scenario

- OWNER-এর `POST /api/shops/:shopId/orders/:invoiceId/returns`। Cashier refund policy ON থাকলেও cashier নিষিদ্ধ। Active membership, revocation এবং subscription transaction-এর ভিতরে পুনরায় যাচাই হয়।
- সম্পূর্ণ paid, POSTED tracked memo; সব line tangible/`requiresDelivery=true`; একটিও handover বা SALE/VOID/REFUND stock evidence নেই। Full invoice return only; discounted full memo-ও original line sum minus original bill discount দিয়ে যাচাই হয়।
- Full credit = original total; actual manual refund = পুরো collected amount = original total। দুটো আলাদা field/event evidence; historical total/paid/payment/line quantity/handovers rewrite হয় না। Optional refund omission এই সীমিত V1-এ চালু হয়নি।
- সব remaining reservation একবার release হয়। Physical stock বাড়ে না, কোনো REFUND stock movement synthesize হয় না। Parent invoice lock, line row locks এবং sorted product locks ব্যবহৃত।
- Existing `refund_records`-এ manual outflow, নতুন append-only return parent/line evidence, audit, status `REFUNDED`, delivery stage `CANCELLED` ও idempotency response একই tenant transaction-এ। Effective total/net collected/due সব শূন্য; historical total ও gross collected অক্ষত।
- Same key/same payload replay, changed payload/key reuse 409; different key second return 409। Refund record এবং return event দুটোতেই shop/invoice uniqueness আছে।

Request example (poisha):

```json
{
  "confirmed": true,
  "scope": "FULL_UNDELIVERED",
  "reason": "Customer cancelled before any handover",
  "expectedCreditMinor": 9000,
  "refundAmountMinor": 9000,
  "method": "MANUAL_BANK",
  "reference": "merchant-recorded-reference"
}
```

`Idempotency-Key` existing tracked-route rule: 16–100 allowed characters। Method `CASH`, `MANUAL_MOBILE`, `MANUAL_BANK`। Reference optional। Money positive safe integer, existing order input cap 1,000,000,000,000 poisha। First response 201, same-key replay 200; response includes `returnId`, `invoiceId`, `status`, `scope`, `creditMinor`, `refundAmountMinor`, `refundId`, `dueMinor`, `method`, `reference`, `recordedAt`, `recordedOnly:true`, `externalReversalExecuted:false`, `physicalRestockedPieces:0`, `releasedByProduct`, `replayed`। এটি external bank/gateway settlement-এর প্রমাণ নয়।

## Blocked / fail-closed

| Scenario | Result |
|---|---|
| Unpaid/part-paid memo | 409 `TRACKED_RETURN_UNSUPPORTED`; existing unpaid-undelivered cancel আলাদা থাকে |
| Fully/partially delivered memo | 409 `TRACKED_RETURN_UNSUPPORTED`; কোনো automatic restock নেই |
| Service বা mixed service/goods | 409 `TRACKED_RETURN_UNSUPPORTED` |
| Partial item/quantity return, credit-only, partial/deferred manual refund | API support নেই; unsupported payload 422, full-scope amount mismatch 409 |
| Physical goods receipt/restock/non-restockable delivered goods | **P0 unsupported / NO-GO**; এই change-এ কোনো receipt confirmation বা delivered-item credit allocation নেই |
| Prior handover/stock/refund evidence বা inconsistent payment/line totals | 409 `RETURN_HISTORY_MISMATCH` |
| Already closed/returned | 409 `ORDER_CLOSED` |
| Wrong credit/refund amount | 409 `TRACKED_RETURN_AMOUNT_MISMATCH` |
| Cashier/cross-shop/revoked owner | Forbidden; কোনো event/release নয় |

Ordinary `/bills/:id/refund`, stock reversal ও cashier refund policy implementation বদলানো হয়নি; tracked memo সেখানে আগের মতো 409 পায়। Normal checkout-এ নতুন step নেই।

## Reporting ও integration

- Order detail/list serializer-এ `creditAdjustmentMinor`, `refundedMinor`, `netReceivedMinor`, `adjustedTotalMinor`; original `totalMinor`/`receivedMinor` gross historical snapshots। Closed returned order-এর `dueMinor=0`। `deliveryStatus` original handover evidence বর্ণনা করে; `deliveryStage=CANCELLED` terminal state। Audit-এ `ORDER_RETURNED` এবং full return metadata থাকে।
- Order CSV-তে credit, manual recorded refund, net collected, adjusted total যোগ হয়েছে।
- Order report retains previous current-net `invoicedMinor`; adds issue-day `grossIssuedMinor`, return-day `creditAdjustedMinor`, refund-day `refundRecordedMinor`, signed `recordedNetFlowMinor`, `recordedOnly:true`। Payment-day `receivedMinor` এখন REFUNDED invoice-এর original payments-ও ধরে। Outstanding queries exclude terminal orders।
- Existing sales report/receipt/refund CSV uses existing `refund_records`; new outflow সেই একই table-এ, আলাদা duplicated cash-out ledger নয়। Customer active summary excludes REFUNDED invoice using its existing POSTED filter; historic list retains originals।
- **A00 shared ownership integration required:** `shared/order-delivery-contract.ts`-এর tracked status union-এ `REFUNDED` যোগ এবং উপরের additive response/report fields type করা; A02 UI-তে returned terminal state/manual-recorded labels দেখানো। এই worktree shared contract/UI বদলায়নি। বর্তমানে source DTO status raw DB value ফেরত দেয়; pre-existing shared type union runtime REFUNDED state প্রকাশ করে না। UI/type acceptance ছাড়া GO নয়।

## Source/schema changes

- `src/order-return-repository.ts`: narrow atomic return posting।
- `src/order-delivery-routes.ts`, `src/order-delivery-schema.ts`: owner route/strict input।
- `src/order-delivery-repository.ts`: revoked membership recheck, order detail/list/CSV financial fields ও report dimensions।
- `src/order-stock-engine.ts`: paid-unhanded release helper; existing unpaid cancellation restriction preserved। Line locking now uses no-op `UPDATE reserved_pieces=reserved_pieces` under existing column grant, then reads snapshots; no table-wide UPDATE grant। এটি baseline `invoice_lines FOR UPDATE` privilege failure-এর **unverified candidate repair**; native regression A00 চালাবে। Invoice serialization precedes line locks; product locks sorted।
- `sql/025_tracked_order_returns.sql`, `src/migration-manifest.ts`: two new FORCE-RLS tables, tenant-composite FK/uniqueness/checks, SELECT+INSERT only। No historical migration edits/backfill। Ledger-controlled migration re-run must skip 025; raw SQL is intended once, not an ad-hoc replay script।
- `tests/order-return-api.test.ts`: native app-role order creation/locking, full-discounted return, concurrent same-key replay, duplicate/overrefund, immutable snapshots, stock, owner/cashier/tenant/revocation, RLS/grants, event dates, detail/report/CSV, partial-paid/delivered rejection। Disposable integration guard may SKIP unless A00 config matches existing retail integration convention।
- `tests/order-return-schema.test.ts`: strict confirmation/money/unsupported fields। Existing stock fake recognizes row-lock operation; existing order migration-count assertion follows manifest length। Architecture/schema docs updated as unreleased candidate।

## Verification ও remaining gates

`git diff --check`: PASS (source whitespace only)। All tests/typecheck/build/browser/PG/migration/restore: **NOT RUN**, per owner instruction। No runtime/deployment claim।

A00 must run fresh/restored-copy 025 migration, migrate-again ledger skip, native restricted-role tests, adversarial tenant/permission and concurrency tests, ordinary refund/checkout parity, mixed-date financial reconciliation, and browser acceptance। Recovery fingerprint/RLS/tenant manifests must add `invoice_order_returns` and `invoice_order_return_lines` (expected FORCE-RLS table count grows by two); those operational scripts were not modified or executed here। New event table direct-writer cross-row financial reconciliation remains the application posting boundary; no claim of closing F5।

Affected findings: F1 migration, F2 new recovery-table coverage, F3 snapshot/report acceptance, F4 separate refund/collection dates, F5 cross-row posting invariants, F7 exact sums, F8 RLS/grants, F9 module/types integration। None declared CLOSED। F6 global timeout/retry redesign outside scope। Partial-delivered/credit-only/manual-refund-later scenarios remain explicitly blocked and must not be advertised as implemented।
