# A02 — Compact Refund / Return UX Proposal (STAGE ONE)

**Base SHA:** `f17489111bd7ba2b6af21d7f476b05eb2b152ae1` (actual local/origin `main`)
**Agent:** Agent 02 (Refund UI) · **Scope:** docs only, no source/SQL change, no merge/push/deploy
**Status:** proposal for A00/A01 contract review

## 1. Current actual behavior (verified)

- Normal sale stays fast: billing submit creates fully paid bill and receipt; no refund modal in sale path.
- Normal refund entry: receipt modal shows `রিফান্ড রেকর্ড` only when `refundAllowed` = `POSTED`, not tracked, and owner or cashier policy enabled.
- `RefundDialog` supports only **full refund** of the whole invoice: amount = `totalMinor`, reason ≥4 chars, method, optional reference, confirmation checkbox, idempotency key, retry on 5xx/network; backend records one `refund_records` row, restores original `SALE` stock movements, marks invoice `REFUNDED`.
- Tracked order UI (`TrackedOrders`, owner-only) supports payment collection, handover, ready, and cancel only when unpaid + undelivered. There is **no refund/return action**.
- Backend explicitly rejects tracked invoice refund with `TRACKED_ORDER_REFUND_NOT_SUPPORTED`; cancel rejects paid or delivered orders. So tracked paid return is currently fail-closed.

## 2. Proposed compact UX (one action)

Use one entry point everywhere: **`রিফান্ড / রিটার্ন`**.

- Normal invoice receipt modal: button opens compact dialog.
- Tracked order detail: owner-only button opens the same dialog with order context.

Dialog shows a single impact preview before submit:

| Field | Normal invoice | Tracked order |
|---|---|---|
| Bill / memo | invoice number | memo number |
| Actually received | total = paid | `receivedMinor` |
| Refundable max | total | net collected/unrefunded payments |
| Credit/due adjustment | none | reduce receivable, never below 0 |
| Physical return qty | all sale lines restocked once | only physically returned eligible qty |
| Reserved release | n/a | release only if goods not handed over |
| Reason | required | required |
| Method/reference | cash/mobile/bank + optional ref | same |
| Status | recorded only, no external reversal | recorded only, no external reversal |

Default remains full refund for normal invoices. Partial/item refund is shown only if A01 certifies the case; otherwise the amount field is fixed and the unsupported option is disabled with a clear message.

## 3. Owner-only tracked return rules

- Tracked return is **owner-only**; cashier cannot see orders or tracked return.
- Undelivered + paid: refund ≤ received, release reservation once, no physical stock increase.
- Partially delivered/paid: line-level returned quantity ≤ delivered quantity; restock only returned quantity; credit adjustment reduces due; refund ≤ net collected.
- No overrefund, no negative due, no duplicate reservation release, no double restock.
- If a case is not safely supported by A01, disable the action and show the exact reason instead of hiding the error.

## 4. Mobile 320/390 and accessibility

- Full-width dialog on small screens, single column, no horizontal scroll, sticky action footer, 44px touch targets.
- Numeric inputs use `inputMode="decimal"`, `min/max`, step; quantity step by unit.
- Focus trap, first focus on reason/amount, Esc only when not busy, backdrop click only when not busy.
- Loading state disables all inputs; retry uses the same idempotency key; success shows reference, recorded date, and `replayed` if retry.
- Print layout and normal checkout remain unchanged.

## 5. Error handling contract

- 4xx: clear and close the in-flight attempt; user can correct and submit a new request.
- 5xx/network/timeout: keep the same idempotency key and show `একই অনুরোধ রিট্রাই করুন`.
- Backend conflict codes (`TRACKED_ORDER_REFUND_NOT_SUPPORTED`, `OVER_REFUND`, `NEGATIVE_DUE`, etc.) are shown verbatim with actionable guidance.
- Confirmation checkbox prevents accidental submit; submit button disabled while busy or invalid.
- Success message always states that bank/mobile/card reversal is not automatic.

## 6. Acceptance for later implementation (not executed now)

- Full-paid instant bill refund and reprint unchanged.
- Tracked paid undelivered cancel/return releases reservation once.
- Tracked partial delivered/paid return restocks only received quantity.
- Overrefund, duplicate submit, void/refund conflict, cross-shop and cashier privilege rejected atomically.
- Chrome E2E at 320/390px, keyboard focus, double-click, retry, owner/cashier permission.

## 7. Next action to A00

A00 should align this UX with A01's backend transition matrix before any code. No source, SQL, merge, push, or deploy was performed in this stage.
