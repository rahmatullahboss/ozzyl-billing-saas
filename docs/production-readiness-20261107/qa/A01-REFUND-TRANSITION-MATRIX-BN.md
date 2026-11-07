# A01 — Refund / Tracked Return Transition Matrix (Bengali)
**Agent:** Agent 01 STAGE ONE only · **Date:** 2026-11-07 · **Scope:** docs only, no source/SQL
**Inspected SHA:** `a82e46f` (local main HEAD); last verified app runtime `a512738` (release 65). **No push/merge/deploy.**

## 1. Existing behavior (verified from code)
- Ordinary bill (`tracked_order=false`, fully paid): `POST /bills/:billId/refund` → `performFullRefundTx` records one `refund_records` row (UNIQUE shop+invoice), restores SALE stock via `restoreRefundStock`, sets invoice `REFUNDED`, audit + idempotency replay. Cashier allowed only `cashier_refunds_enabled` + own + same Dhaka day; owner always.
- Tracked order (`tracked_order=true`): same refund endpoint returns **409 `TRACKED_ORDER_REFUND_NOT_SUPPORTED`** (refund-repository.ts:125-127). `cancelOrder` only succeeds when `paid_minor=0` AND no delivered lines (releaseUnpaidUndeliveredOrderStock); otherwise 409 `CANCEL_REQUIRES_REFUND`. Ordinary `/bills/:id/void` is DB-blocked for tracked orders (`protect_tracked_order_void`).
- `refundAllowed` in bill receipt is `false` when tracked. `refund_records` has no adjustment/return-qty columns; one full-amount record per invoice.

## 2. Three distinct effects (Master §4 D)
| Effect | Meaning | Cash/accounting | Stock |
|---|---|---|---|
| Credit adjustment | reduces what customer owes (due/receivable) | no cash out | none |
| Refund recorded | money-out record (`refund_records`, `recordedOnly:true`) | cash out (manual CASH/MOBILE/BANK; no provider reversal) | none by itself |
| Physical return | goods actually received back | may justify refund/credit | restock only if physically received; reserved release only if never handed over |

## 3. State transition matrix
| # | Starting state | Paid | Delivered | Reserved | Allowed action now | Money effect | Stock effect | Status |
|---|---|---|---|---|---|---|---|---|
| A | Ordinary sale (not tracked) | full | immediate | n/a | Full refund (exists) | refund recorded = total; status REFUNDED | restore all SALE movements once | ✅ supported |
| B | Tracked, paid, undelivered | total | 0 | >0 | cancel not allowed (paid>0); refund not allowed | none yet | none | 🔴 unsupported (fail-closed) |
| C | Tracked, unpaid, undelivered | 0 | 0 | >0 | `cancelOrder` (exists) | status VOIDED; no money | release reserved once; no physical in | ✅ supported |
| D | Tracked, partially paid, undelivered | >0, <total | 0 | >0 | cancel rejected (paid>0); refund unsupported | needs credit+refund design | release reserved for canceled qty only | 🔴 unsupported |
| E | Tracked, paid, partially delivered | total | >0, <total | remaining | no cancel (delivered>0) | needs line return + credit/refund | restock only physically returned eligible qty | 🔴 unsupported |
| F | Tracked, partially paid, partially delivered | partial | partial | remaining | no cancel | credit adjustment reduces due; optional refund ≤ net collected | restock only received qty | 🔴 unsupported |
| G | Tracked, unpaid, partially delivered | 0 | >0 | remaining | no cancel (delivered>0) | credit adjustment only (no cash) | restock only received qty | 🔴 unsupported |
| H | Tracked, fully delivered | any | all | 0 | no cancel | refund/credit per return policy | physical return → stock in (new movement) | 🔴 unsupported |
| I | Tracked, voided/cancelled | 0 | 0 | 0 | none (terminal) | none | none | ✅ terminal |
| J | Ordinary refunded | total→0 | n/a | n/a | replay only (idempotent) | no new refund (409 on new key) | no restock again | ✅ supported |

Key rules: due must never go negative; refund ≤ net collected/unrefunded payments; credit ≤ remaining billable value; no double restock/reservation release; physically received only.

## 4. API and schema inventory
- Existing refund: `GET/POST /api/shops/:shopId/bills/:billId/refund`, `GET/PUT /api/shops/:shopId/refund-policy`. Ordinary only.
- Existing cancel: `POST /api/shops/:shopId/orders/:invoiceId/cancel` (owner, idempotent). Unpaid+undelivered only.
- Tracked refund/return endpoint: **not yet defined** (A01 to propose; likely `POST /api/shops/:shopId/orders/:invoiceId/returns` or extend cancel with refund fields — A00 decision).
- Tables: `invoices` (tracked_order, status, paid_minor, total_minor, delivery_stage), `invoice_lines` (quantity, delivered_quantity, reserved_pieces, requires_delivery, product_id), `invoice_payments`, `invoice_handovers`/`invoice_handover_lines`, `catalog_products` (stock_on_hand, reserved_pieces), `stock_movements` (SALE/VOID/REFUND, invoice_line_id, handover_line_id, reverses_id), `refund_records` (one per invoice, no qty/adjustment), `idempotency_keys`, `audit_events`.
- Gap: `refund_records` cannot express partial/line return, adjustment vs refund, or received quantity; needs additive migration if A00 approves.

## 5. Idempotency
- Ordinary refund: action `BILL_REFUND`, key UUID, request hash over `[shop, invoice, actor, input]`; replay returns stored response with `replayed:true`; changed payload → 409 `IDEMPOTENCY_MISMATCH`.
- Tracked mutations: action `order_delivery_v1`, key 16–100 chars, hash over `{actor, operation, payload}`; operations named `order_cancel:...` etc.
- New tracked return must use a distinct operation name (e.g. `order_return:...`) and its own idempotency scope; duplicate return and concurrent retry must not create second stock/payment/audit event.
- Invoice row `FOR UPDATE` remains serialization point; product locks sorted.

## 6. Tenant / RBAC
- Tenant: explicit `shop_id` + forced RLS on all tables; `scopedTx` sets `app.shop_id` transaction-local; composite FKs `(shop_id,id)`.
- Ordinary refund RBAC: owner always; cashier only if `cashier_refunds_enabled` + own invoice + same Dhaka day.
- Tracked return: recommend **owner-only by default** (Master §4 E); cashier only if existing explicit refund permission and safely compatible. Void/cancel already owner-only.
- Expired/revoked membership rechecked inside transaction (`recheckMember`/`recheckOrderActor`); subscription gate enforced.
- Cross-shop: foreign shop IDs → 404/403; no leakage of owner cost/profit.

## 7. Currently fail-closed (do NOT bypass)
- Tracked paid refund: 409 `TRACKED_ORDER_REFUND_NOT_SUPPORTED`.
- Tracked cancel with paid>0 or delivered>0: 409 `CANCEL_REQUIRES_REFUND`.
- Legacy `/void` on tracked: DB trigger `protect_tracked_order_void`.
- Ordinary refund must never be used to bypass reservation (Master note).
- Tax-on-credit tracked posting: unsupported (`TRACKED_ORDER_TAX_UNSUPPORTED`).

## 8. Open ambiguities for A00 (before schema)
1. Partial refund of ordinary sale: current model supports full-only; Master allows "confirmed safe partial/item refund if current model permits reconciliation" — needs decision whether to extend now.
2. Tracked return endpoint shape and whether adjustment (credit) and refund can be one combined action or separate.
3. Whether a tracked order that is fully delivered and then returned physically should create a new stock IN movement kind (e.g. `RETURN`) or reuse `VOID`/`REFUND`; current stock_movements kind check would need migration.
4. Handling of already-delivered goods received back: inspection/approval step? Master says no automatic stock return if not received — likely manual receive confirmation required.
5. Restocking of reserved-but-never-delivered items on partial cancellation: release reserved only, no physical in (confirmed by Master §4 B).
6. Whether cashier may perform tracked returns at all (recommend owner-only).
7. Migration number coordination (025+; 021 is discounts, 024 counter RLS) — A00 reserve.

**Next action to A00:** approve/refine this matrix and the proposed tracked return endpoint + minimal additive schema before any coding; Agent 01 will not change source/SQL until approved.
