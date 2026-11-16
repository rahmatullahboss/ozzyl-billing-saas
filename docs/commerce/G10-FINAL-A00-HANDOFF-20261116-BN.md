# G10-FINAL — A00 financial integration / release HOLD

**Date:** 2026-11-16. **Repository:** `rahmatullahboss/ozzyl-billing-saas`.
**Task branch:** `task/g10-exchange-financial-completion-20261116`.
**Starting canonical main:** `58977612f274a9f42e10a4d84e90714545a99ad2`.
**Reused G10 continuation:** `task/g10-finish-atomic-gaps-20261116` at `5d78faf0`.
**Acceptance code SHA before this documentation:** `26dfbef8be4c6c4da69b1b14df12d2fef208c5fa`.
**Status:** PARTIAL / A00 REVIEW / PRODUCTION HOLD. This is not a claim of full G10 launch qualification.

## Reused components and scope

The existing `exchange-atomic-workflow`, `exchange-canonical-writer-ports`, `returnPartialTrackedOrder`, `createOrder`, `order-stock-engine`, `exchange-quote-repository`, `exchange-cashier-handoff`, original invoice/payment/refund/report readers, provisional `sql/candidates/079_g10_non_cash_exchange_allocation.sql`, single Web/Capacitor UI, Owner inbox and idempotency receipt recovery are reused rather than rebuilt. No new parallel stock/refund/checkout ledger is introduced.

This branch was based on freshly fetched main and merged prior G10 work without conflicts. G10 source routes remain **unregistered in `src/app.ts`**. The feature flag `OZZYL_G10_EXCHANGE_ENABLED` remains OFF in the real app, 079 is **not in the migration manifest**, and no production schema, live money, bank, PSP, stock, APK, main branch or deployment was touched.

## Newly closed gap: past partial returns

- Read-only shop-scoped preview accounts for previous `invoice_order_partial_returns`, line-specific returned and physically received quantities, refund records, collected payments, outstanding base stock and existing G10 exchange allocation.
- Original line price/discount is immutable: `lineNet * (previousQty + requestedQty) / soldQty - previousLineCredit` uses integer BigInt cumulative floor; previous partial line credit must equal `lineNet * previousQty / soldQty`. No current catalog price is substituted for an original sale.
- Previous partial batches require physically received inspection evidence and a fully refunded prior credit in this **intentionally narrow fully-paid legacy subset**; mismatched refund history, unhanded quantity, under-refunded batches, over-return, stale expected cumulative credit and an already exchanged original all fail closed.
- The same original invoice row is the serialization lock for the canonical one-PG-transaction return + replacement + internal credit path. Prior G10 allocations still allow only one exchange per original; same-key replay cannot post again.
- Same-value and upgrade with no external cash refund are proven through existing canonical writers. A downgrade quote is shown only as a refund obligation; **actual downgrade POST is unconditionally blocked**, even if a client claims a certification Boolean.
- Cashier creates **request-only audited handoff**, Owner independently re-quotes and authorizes. Unknown transport outcome uses read-only receipt recovery, not automatic POST replay.

## Exact local QA evidence

Tested implementation source SHA `26dfbef8be4c6c4da69b1b14df12d2fef208c5fa`:
- `npm run typecheck`: **PASS** on final implementation and A00 handoff source. `npm run build`: **PASS** for production Vite/Web and Fastify/API bundles (only known nonfatal Rollup annotation/chunk-size warnings).
- `node --import tsx --test tests/agent06-exchange-preflight.test.ts tests/g10-immutable-mus-snapshot.test.ts tests/g10-web-android-client.test.ts tests/g10-pending-receipt-store.test.ts`: **29 PASS, 0 FAIL**.
- `./node_modules/.bin/playwright test -c browser-tests/g10-exchange.config.ts`: **10 PASS, 0 FAIL**; mock API browser UI on 320/390px, Owner/Cashier role revocation, quote invalidation, pending receipt recovery, downgrade fail closed, MUS unsupported POST.
- `node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only 26dfbef8be4c6c4da69b1b14df12d2fef208c5fa`: **35 named checks PASS**, **59/59 physical-vs-internal reporting fields PASS**, real disposable PostgreSQL 18, 72 canonical migrations, QA-only unregistered 079, authenticated Fastify and actual local 390px Chromium API. Includes two shops RLS/role denials, same/different key concurrent calls, serializable original locking, refund/replacement rollback injection, stock conservation, tax/coupon refusal, full and partial returns, audit-only handoff. A00 087/088 optional selling-unit schema applied only in disposable PG18 for PACK/BOX/CARTON quote evidence, **not actual MUS POST**.
- Stronger new historical case: one 14,999-minor-unit invoice with 3 products after 1 minor-unit discount, two genuine prior item returns (4,999 + 5,000), then a 5,000 internal-credit final exchange. All 3 immutable return batches, 2 prior separately recorded manual refunds, 1 internal `EXCHANGE_CREDIT` refund and 1 allocation exist; their total credit is exactly 14,999. This verifies record evidence, **not physical proof that prior externally recorded manual refunds were actually handed to a customer**.
- Same-value real PG18 exchange has one paired internal refund/payment, zero separate external collection/refund and no fabricated PSP success. Partially-paid invoice exchange is rejected before money/stock mutation.

All data were synthetic disposable QA data. No local device/emulator native Android test, actual external provider refund, live migration or customer/production settlement was certified.

## Mandatory A00-owned integration gates (DO NOT ENABLE until all PASS)

1. **Physical downgrade refund must be split correctly:** today canonical `027` enforces one `refund_records` row per `partial_return_id`. G10 079 assumes that single row is full internal transfer; a cheaper replacement needs *both* internal credit of `min(originalReturnCredit,replacementTotal)` *and* actual remaining refund without double-counting. A00 must approve a **forward-only** unique-key/financial event contract and extend the **existing** partial-return/refund writers, with exact linked immutable evidence and restricted executor. Never reinterpret one recorded refund as real payout or create a duplicate refund engine. Required checks: physical/manual payout source identity, original/refund/stock linkage, idempotency, rollback, cross-shop RLS, customer due, and all report/CSV classifications.
2. **Drawer payout must be genuine:** the 038 `confirm_physical_cash_refund` requires a separate restricted physical-cash-refund executor, a real OPEN shift with sufficient expected balance, matching source `refund_records`, and paired immutable `cash_refund_payouts` + `cash_drawer_events`. `refund_records.recorded_only=true` alone does not mean money was disbursed. The approved A00 extension must reconcile the physical payout **within the authorized financial boundary**, or perform an explicit independently confirmed settlement state; never claim a PSP/bank success from the manual record.
3. **MUS transaction ownership:** reconcile latest A00 087–094 and subsequent migration IDs. Recheck selected active selling unit and version with sorted profile/stock locks at POST. Persist immutable selling unit ID, version, conversion factor, billed price, discounted tax/COGS snapshots and consumed base stock in canonical invoice lines and return/reservation/physical movement. Until full combined-SHA conservation and historical reporting tests, actual PACK/BOX/CARTON/custom unit exchange POST stays blocked.
4. **Route and executor:** A00 alone may approve/mount `registerG10AtomicExchangeRoutes`, reserve/approve any forward-only migration, provision `ozzyl_exchange_writer` independent login without privilege escalation to `ozzyl_app`, verify login `session_user`, FORCE RLS, subscription rechecks, CSRF, Owner-only exchange submit and Cashier request-only handoff. Audit inbox request is **not approval**. Review persistence/retention and proper owner-approved lifecycle.
5. **Remaining financial scope:** credit/partially paid originals and outstanding due are blocked, as are tax/coupon reversal, original unknown or inconsistent stock/cost, post-sale profile mismatch and unsupported provider refunds; activate only against explicit canonical financial contracts after the combined real-PG negative cases pass.
6. **Release qualification:** run exact integrated SHA PG18 across two shops, physical cash shift/refund tests, concurrent duplicate requests, rollback, reports and CSV, real mounted UI over real authenticated API, Android WebView process restart/storage eviction and signed APK QA, independent release/security review and valid existing scheduled recovery proof. Verify recorded vs physically paid metrics separately, migration checksums and rollback. Maintain `OZZYL_G10_EXCHANGE_ENABLED=false` until all applicable gates certify.

**Handoff:** A00 owns all shared writer, migration, route mounting and release decisions. No independent main merge, push-to-main, live deploy, refund execution, provider actions or flag activation performed by G10.
