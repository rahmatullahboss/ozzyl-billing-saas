# G03 — Cash Shift & Drawer Reconciliation Foundation
Date: 2026-11-09 (Asia/Dhaka)
Branch: `task/pos-g03-cash-shift-foundation-20261109` (depends on pending G01/G04 branches)
Parent: [Universal Retail Gap Master](73-UNIVERSAL-RETAIL-GAP-MASTER-20261109-BN.md)

## Why a normal sales total is NOT cashier-drawer cash
The current source has `invoices.cashier_user_id`, but legacy `invoice_payments` rows have no posting timestamp, with later tracked payments using `received_at` and `received_by` from migration 023. Treating all invoice totals as cash receipts would include mobile/bank/manual credit and possibly wrongly attribute delayed collection.
Refund records are `recorded_only=true`; their `actor_user_id` alone does not prove cash was physically paid from this cashier's drawer.
Expense payment rows carry a `recorded_by` actor, but no source drawer or shift ID. They may be cash paid from a manager outside the cashier's till.
Manual vendor payments and bank/mobile labels are NOT verified provider settlements. They cannot be automatically debited from a cash drawer.

## Current implementation: arithmetic ONLY, not a functioning cash shift
`shared/cash-shift-reconciliation.ts` accepts six exact integer-poisha buckets:
1. Opening float
2. Verified/attributed cashier drawer cash collections
3. Verified/attributed drawer-paid cash refunds
4. Verified/attributed cash paid-outs
5. Explicit drawer cash-in
6. Physical counted close

It returns exact expected drawer cash, signed variance and BALANCED/SHORT/OVER. It rejects invalid money formats, overflow and negative expected cash. It does **not** read database rows or infer source attribution; passing unverified aggregates would be a bug.

## Next implementation needed before rollout
- Introduce forward migration after verified latest head, with immutable `cash_shifts` evidence for OPEN/CLOSED, opening/closing counters, cashier user ID, counting actor, physical-close and expected-close snapshots, reasons and timestamps, one OPEN shift per shop+cashier, forced tenant RLS and least-privileged runtime grants.
- Add append-only `cash_drawer_events`, with true drawer+shift identity, source kind CASH_SALE/CASH_COLLECTION/CASH_REFUND/CASH_PAID_OUT/CASH_TOPUP and unique same-shop original-event source link for each; cash drawer money must never be inferred from general expense status or manual bank method. No cash shift assignment to another cashier by heuristic.
- Integrate source event posting atomically into immediate checkout, tracked collections, approved recorded cash refunds and authorized explicit till paid-outs; opening a shift must stay opt-in initially so existing sales do not fail. When no shift is open, omit shift tagging but mark unassigned cash for owner reconciliation rather than fabricating a shift.
- Establish consistent shop/shift lock order, true posting-time event timestamps, idempotent same-key replay, owner override with reason, and close snapshot concurrency fence. Treat a late refund as a new shift event, not a rewrite of closed totals.
- Implement owner/cashier UI Open → Activity → counted Close with exact dated audit; owner sees full shop data, cashier only own shift; multi-cashier concurrency and interrupted close QA.
- Independent production restore and physical merchant drawer UAT mandatory before release.

## Safety / scope
No API, migration, UI or live cash shift feature is delivered by this foundation. No production database changes. G03 remains OPEN. No request should claim the arithmetic helper is a certified shift implementation.

## Local foundation QA checkpoint
- Candidate source SHA before this documentation update: `03f5e68730bf7bb55f4b8fbf10f721db82be963e`.
- `node --import tsx --test tests/cash-shift-reconciliation.test.ts`: **7/7 PASS, 0 FAIL, 0 SKIP**; balanced/short/over, zero sales, impossible negative expected cash, invalid formats/overflow and deterministic result.
- `npm run typecheck`: PASS.
- Neither a PostgreSQL shift schema nor cash-shift API/browser workflow exists; full shift GO must not be claimed.
