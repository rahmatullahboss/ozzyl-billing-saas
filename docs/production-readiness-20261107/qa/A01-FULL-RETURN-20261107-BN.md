# Agent 01 — Tracked FULL_RETURN backend / ৭ নভেম্বর ২০২৬

## Boundary / integration candidate

- Base RC: `816afcd`; isolated worktree `/data/pos/ozzyl-billing-golive-a01-partial-20261107`, branch `feat/lean-refund-partial-a01-20261107`.
- Existing ordinary paid-instant `/bills/:id/refund` and tracked `FULL_UNDELIVERED` untouched in behavior. Migration **025** remains immutable. Additive **026** only; coordinator must reserve/check this number against other agents before integration.
- Added Owner-only `POST /api/shops/:shopId/orders/:invoiceId/returns` with `scope:'FULL_RETURN'`, strictly one terminal whole-order return per invoice. This does **not** mean an item-wise partial return while the remaining invoice stays active.

## Financial/stock transition matrix

| Case | Event | Cash/receivable | Physical/reserved stock | Verification |
|---|---|---|---|---|
| Ordinary paid instant sale | Existing full refund | Existing recorded manual refund = full paid amount | Existing verified original SALE reversal | Existing tests PASS |
| Tracked prepaid, no delivery | Existing `FULL_UNDELIVERED` | Credit full original total; manual refund full paid amount | Release reservation; do not increment physical | Native PG PASS |
| Tracked part-paid, not delivered | `FULL_RETURN` | Credit **full original total**, refund **only paid sum**, balance due 0 | Release reservation; do not invent physical returns | PG code path PASS |
| Tracked part-paid, part-delivered | `FULL_RETURN` only with inspected receipt of **all** delivered items | Original total/paid/payment ledger immutable; full credit and actual paid cash-out separate | Remaining reservation release; original tracked SALE pieces physically restocked **only after receipt** | Native PG PASS |
| Tracked fully delivered (paid/unpaid) | `FULL_RETURN` with all delivered lines received + inspected | Credit full total; refund paid amount, possibly 0 | Return only original tracked SALE stock; 0 phantom adjustments | Native PG PASS |
| Unpaid, untouched | Existing order `Cancel`, **not** refund | No money out, no refund record | Release reservation only | Native PG PASS |
| Repeat same key | Idempotent replay | Zero new money event | Zero new stock effect | Native PG PASS |
| Competing separate keys | One accepted; second 409 | One outflow/credit | One physical restore | Native PG PASS |
| Wrong amount, overreturn, missing/false inspection, other-shop, cashier | Reject | No effects | No effects | Native PG PASS |
| **Bounded item/quantity return leaving remainder active** | **UNSUPPORTED** | **No partial credit/remaining-due ledger** | **No partial-quantity stock restoration** | **P0 NO-GO T07** |

## Explicit contract

- `FULL_RETURN` requires `confirmed:true, reason (8–300 chars), expectedCreditMinor, refundAmountMinor, receivedItems` (each `{invoiceLineId,quantity,inspected:true}`), and `method` only when money > 0. `expectedCreditMinor` is exactly original invoice total; `refundAmountMinor` exactly original collected total; never a flexible partial credit.
- Original invoice total, invoice-line prices/quantities, payment events, handover events, SALE movements remain immutable. Closed order `status=REFUNDED,delivery_stage=CANCELLED,due=0`; zero paid + zero delivery must instead use ordinary `Cancel` -> `VOIDED`.
- Refund is **recorded-only**, not an executed bank/mobile provider refund. Existing `refund_records` is the single recorded money-out evidence when cash amount > 0. Zero-paid delivered goods return creates return/audit events but **no fake positive refund record**.
- Physical restock is bounded by immutable tracked stock SALE movements and matching per-line handover quantities. A positive stock movement `RETURN` has a unique per-invoice-line return identity with same-shop foreign keys. Product and line reservations are released atomically once. All changes happen under invoice->line->ordered-product locks, forced RLS, actor recheck and request idempotency.
- Original gross issue-date `/reports.refundedMinor` legacy field counts returned invoice face values, **not actual cash-out**; use `/reports.refundRecordedMinor` or `recordedFlow.refundedMinor` for manual refund amount. Existing UI still supports only `FULL_UNDELIVERED` and must not show `FULL_RETURN` as live-ready without Agent02 integration.

## QA evidence, restrictions, handoff

- `npm run typecheck`: PASS, 0 errors.
- `npx tsx scripts/verify-a01-refund-qa.ts`: **21/21 PASS**, 0 fail/skips, on random throwaway local PostgreSQL `ozzyl_r08_qa_*`. Migration 026 applied, second run 0 changes, and DB dropped after tests.
- `A01_FULL_SUITE=1 npx tsx scripts/verify-a01-refund-qa.ts`: **131/135 PASS, 0 FAIL, 4 external gated SKIP**, sequential native PostgreSQL execution to avoid existing independent-migrator test harness lock contention. Existing ordinary refund and paid/undelivered tests continue passing. Disposable QA restore snapshot PASS (28 tables, FORCE RLS 22), no real/offsite backup. Original parallel `verify-retail-qa.ts` also had one 131/135 green run, but other parallel attempts deadlocked in the legacy Order Credit migration test (`40P01`)—sequential evidence is the certified run.
- The four gated tests were previously conditional: R06 audit-real-DB, R02 media-role QA, R10 optional Chrome matrix, R10 specialized QA. None counted PASS.
- No live transaction, shared dev DB, production deploy, R2 backup, hardware or live UAT was touched.
- **A00: NO-GO for full production.** P0: approved contract needs bounded line/quantity return with remainder open (T07); design independent append-only credit/refund event schema and consistent payment/due/report/UI updates, or disable with clear guidance. A02 must expose compact, safe UI for supported terminal `FULL_RETURN`; A03 independently audit finance/reports; A04 browser/security E2E; A05 live UAT/device/backup gates. Coordinator must independently test this commit before merge.
