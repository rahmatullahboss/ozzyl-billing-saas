# A00 G11 coupon 065 — tracked order return transaction parity (12 Nov 2026)

**Status: SOURCE-ONLY candidate / LIVE coupon posting remains OFF.**

## Implemented

- Reuses existing `order-delivery-routes.ts`, canonical `orderIdempotent`, stock/credit/returned-goods/refund workflows, and independent `g11CouponAwareInvoiceTx`. Only the tracked `POST /orders/:invoiceId/returns` path gains optional coupon-aware transaction selection; tracked checkout and the normal Billing, inventory, handover, due collection, order-cancel operations stay unchanged.
- `g11CompensateCouponTrackedReturnTx` appends coupon-specific immutable FULL_RETURN or PARTIAL_RETURN compensation **inside the original return transaction**, after the canonical event/stock/refund evidence and before COMMIT. Terminal coupon restoration requires verified full compensation, otherwise the entire original return rolls back. No new external payout, extra invoice or second transaction.
- Candidate `sql/065_g11_coupon_financial_ledger.sql` now includes a **deferred partial-return constraint**. At COMMIT, a coupon-backed tracked partial return must have exactly its expected cumulative proportional coupon credit, computed in PostgreSQL from authoritative (microsecond-accurate) event ordering. Ordinary no-coupon returns bypass this guard. Direct generic SQL partial-return forgery is blocked even if the app feature flag is incorrect.
- Tracked order **coupon sale creation is not enabled** in the public checkout; synthetic QA inserts a trusted coupon receipt for a tracked order to exercise the future compensation pathway.

## Exact QA evidence

- Feature-testing SHA `119c0ce1129b64ba0dc05f79346afa953999bc93`.
- Fresh loopback-only disposable PostgreSQL **18**, canonical migrations **60/60 apply and replay PASS**, then candidate 065 applied **only in this disposable QA database**; candidate dump→different fresh PG18 DB restored with **3 FORCE RLS coupon tables**, immutable histories. Temporary containers removed.
- Actual authenticated Fastify HTTP coupon Bill, idempotency replay/mismatch, Owner Void, Full Refund and original Billing regression PASS.
- Actual HTTP tracked return: one of three units returned (net 2,666 poisha; coupon credit **333**), remaining two returned (net 5,334; coupon credit **667**) with terminal REFUNDED status and exactly two immutable reversal entries. Replay did not duplicate financial/coupon evidence.
- Bad deployment flag simulation `G11_COUPON_LEDGER_PRESENT=false`: partial return denied **422** by deferred DB constraint; POSTED invoice and return history unchanged. Direct attempted app-role partial INSERT without coupon compensation denied **23514**.
- Ordinary no-coupon tracked order full undelivered refund still **201** with coupon ledger-present flag enabled.
- Coupon one-use concurrent race, standalone owner draft/activation/closure, forged discount/refund denial and full-use restoration remain PASS.
- `npm run typecheck`, `npm run build`, native regression **602 total / 566 pass / 0 fail / 36 skip**, five Chromium G11 previews and **18/18 operations tests** passed at the earlier code SHA; repeat against final combined SHA before merge.

## Release blockers

1. Candidate `065` is **not in `src/migration-manifest.ts`**, NOT applied to live PostgreSQL; no live coupon database writer secret or production environment flags.
2. Tracked checkout still intentionally has no `couponCode`, because its business pricing/credit/partial-delivery discount rollout and UI require independent financial QA. Ordinary full-paid coupon route source is also feature-gated OFF.
3. Owner coupon management, actual cashier coupon UX, quote/receipt readback, verified customer consent, tax-ON discount interaction, physical merchant UAT and production R2 paired DB+private-media restore release sign-off are separate work.
4. Do not change production migration ledger, activate coupon writers, enable marketing providers or claim customer coupon readiness simply because synthetic QA passes.

**Merge as inactive source only; preserve ordinary Billing, refunds, existing Cloudflare/security, device and other agents' changes.**
