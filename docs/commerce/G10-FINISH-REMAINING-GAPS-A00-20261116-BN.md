# G10 — Atomic Item Exchange remaining gaps / A00 integration handoff
**Date:** 2026-11-16 · **Disposition:** PARTIAL DELIVERY / PRODUCTION HOLD

## Verified source identities

- Repo: `rahmatullahboss/ozzyl-billing-saas`.
- Latest fetched canonical `origin/main` when work began: `31d8e757a5f545039977db9cd517b646f4298dfc`.
- Previous reviewed G10 branch: `task/g10-atomic-item-exchange-20261115` / `89d236bbd9203ab9a0bb1cd67bff24dfe48b8b63`.
- Current isolated continuation: `task/g10-finish-atomic-gaps-20261116`; source acceptance HEAD before this documentation commit: `4a3e862ac588c9318e8ee89f38ff9e1b86b5891e`.
- A00 MUS integration reviewed at `origin/integration/a00-mus-release-review-20261115` / `1bfe5f7dea3145414c5da541d3a6040fab3751e4`. MUS migrations **087–094 are on A00 branch, not main**. None are copied into production or registered by G10.
- No main merge, production deploy, live schema change, bank/provider payout, forced flags, source resets or production data mutation.

## Changes completed in this branch

1. `src/commerce/exchange-quote-repository.ts`: authenticated, shop-scoped, read-only PostgreSQL exchange preview for one original fully settled tracked physical invoice; current actor membership/subscription and Cashier's own today-only invoice restrictions rechecked from DB. Preserves immutable invoice-line amount, whole-invoice discount allocation via integer BigInt, existing partial-return count/credit and physical handover evidence. Returns originally known COGS only from immutable sale stock-event cost sidecars (unknown stays null, Cashier never sees COGS). Explicitly rejects previous returns, invalid stock, mismatched original totals, tax-on, original tax snapshots and coupon redemptions. Optional A00 087/088 support reads a scoped, active MUS profile (code/factor/price/version) and immutable sale snapshot, producing exact piece/pack/box/carton quote.
2. `src/commerce/exchange-routes.ts`: **unregistered** Fastify `POST /api/shops/:shopId/exchanges/quote`, using existing authenticated `requireShop`, active subscription checks and scoped `REPEATABLE READ` read-only transaction. Fastify's existing origin/CSRF policy remains intact. Unmodified Owner-only exchange POST and receipt GET still use canonical existing return/order/stock writers.
3. `web/commerce/g10-exchange-client.ts` and `G10ExchangeWorkspace.tsx`: authenticated `fetch` quote with mandatory `x-ozzyl-client: 1`, no client money/tax/COGS authority; selected unit changes invalidate quote; Owner can see server-priced conversion and Cashier can submit a review request. Existing durable per-actor pending POST key and read-only receipt recovery retained. **MUS selected profiles and downgrade posting remain hard-blocked regardless of claimed quote capability**.
4. `src/commerce/exchange-cashier-handoff.ts`: **request-only** Cashier `audit_events` append + existing `orderIdempotent` in one shop-scoped PG transaction; verifies physical inspection, real active Cashier membership, own today-only settled original and current quote. Owner-only read inbox returns last 50 audit requests. No new approval grants, payment, refund, stock, replacement invoice or new table; Owner must independently re-quote/inspect/reapprove.
5. `src/commerce/exchange-routes.ts`: unregistered POST/GET `/exchanges/handoffs`, Cashier request and Owner read-only inbox respectively. Web/Android shared React Owner inbox can prefill a candidate only after structural verification, clears quote, never grants cashier POST permissions.
6. Existing G10 canonical writer, receipt idempotency, rollback, zero-fake-refund guard, single transaction boundaries, original immutable snapshot helper, report readers, migration manifest and shared `src/app.ts` are **not rebuilt or modified**. `scripts/agent06-g10-079-real-pg18.mjs` is extended for real PG/Fastify/browser acceptance using synthetic data; includes optional A00 087/088 schema **only inside disposable PG18**.

## Exact source QA evidence

**At source SHA `4a3e862ac588c9318e8ee89f38ff9e1b86b5891e`:**

| Verification | Result | Scope and caveat |
|---|---|---|
| `npm run typecheck` | PASS | Entire TS project |
| `npm run build` | PASS | Web/Vite and Fastify/API build; existing Rollup annotations and chunk-size warnings are non-fatal |
| `node --import tsx --test tests/g10-immutable-mus-snapshot.test.ts tests/g10-web-android-client.test.ts tests/g10-pending-receipt-store.test.ts` | **17 PASS, 0 FAIL, 0 SKIP** | Pure quote, money, storage recovery, unit-profile posting guard, request-only handoff, Owner inbox |
| `./node_modules/.bin/playwright test -c browser-tests/g10-exchange.config.ts` | **10 PASS, 0 FAIL, 0 SKIP** | Isolated shared React/Capacitor browser harness 320/390px, mocked quote/POST, no physical Android |
| `node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only 4a3e862ac588c9318e8ee89f38ff9e1b86b5891e` | **32/32 named PG18 checks PASS; 59/59 report/finance matrix fields PASS** | Disposable PostgreSQL 18, 72 source migrations, candidate unregistered 079; A00 087/088 applied only in QA |
| Real Chrome at 390x844 with HttpOnly cookie + local Fastify + PG18 | PASS | Actual authenticated quote POST, Owner allowed/Cashier denied; existing sale/report API reads. **Not** the mounted production G10 UI or native device |
| Cashier handoff real Fastify + PG18 | PASS | Genuine Cashier invoice, append-only request, replay same key => one audit, changed same key => 409, Owner inbox only, zero refund/return events |
| Concurrency, isolation, rollbacks | PASS | Reused canonical existing writer: distinct-key race one commit, same-key replay, wrong shop deny, over-return, stock shortage, fail refund/replacement rollback, discounted price rounding, coupon/tax fail closed |
| Real Android device/emulator and Google Play | **SKIP** | No native device/emulator certification, shared WebView responsive browser only |
| Full MUS unit-specific actual exchange POST | **SKIP / HOLD** | A00 shared MUS writer/snapshot/return integration not certified on main |
| Downgrade real physical refund | **SKIP / HOLD** | Split refund writer/settlement evidence not implemented; deliberate guard |
| Production migration, provider payout, deployment | **SKIP / HOLD** | Explicitly outside agent permissions; no activation |

All PG18 tests used a new disposable Docker container with synthetic users/orders and cleaned it up. They did not touch real customers, private media, live DB, GitHub CI or cloud payment systems. The extended real-PG test uses A00's preexisting 087/088 SQL only as a local schema fixture; this is not a new migration registration.

## Mandatory A00 integration work — do not mark GO yet

1. **MUS POST/immutable history:** reconcile canonical A00 087–094 and any later migrations with latest main. Integrate selling-unit ID, version, factor, quantity, billed unit price, original discount/tax/COGS, consumed base stock, reservation, delivery and return into the EXISTING `createOrder`, `returnPartialTrackedOrder`, `invoice_lines`, `stock_movements` and reports. Recheck selected active profile/current unit price under POST locks. Quote supports PACK/BOX/CARTON, but **MUS POST is intentionally disabled** until exact immutable invoice-unit evidence and stock conservation are proven.
2. **Atomic downgrade (hard blocker):** current canonical partial-item return creates only **one** `refund_records` row per partial-return event (`refund_records_partial_event_once`) and its per-event `refund_minor` does not distinguish actual customer refund from exchange internal credit. Implement explicit split into transfer and actually evidenced physical refund under the **existing** partial-return/refund/payment writer, coordinated forward migration and restricted executor approved by A00, preserving event-date cashflow, physical cash evidence via 038 when relevant, no fake PSP success, and paired internal credit symmetry. Until transaction, refund evidence, cash reconciliation, tenant RLS, locks and rollback pass, downgrade `POST` **MUST remain blocked**, even for a client/server Boolean claiming certified.
3. **Owner queue and authorization:** review the added audit-only handoff for security, dedupe and retention; mount shared UI only after A00 review and source-verified Owner/Cashier auth. Audit request is never approval. Optional durable status transitions require A00-owned scoped workflow contract, not a parallel financial engine.
4. **Route/migration owner:** A00 alone registers `registerG10AtomicExchangeRoutes` in `src/app.ts`, assigns 079 or a non-colliding forward-only migration ID in the current SQL ledger, provisions restricted executor without gifting privileges to `ozzyl_app`, and gates `OZZYL_G10_EXCHANGE_ENABLED`. Check source/ledger checksum, audit/report classification, sessions, CSRF, noncash methods and RLS in a fresh combined exact SHA.
5. **Coupons/tax:** original coupon redemptions or tax snapshots and tax-enabled shops explicitly fail closed; discounted non-coupon line amount uses immutable proportional allocation. Do not enable coupon/tax exchange until actual canonical reversal accounting and immutable evidence integration pass.
6. **Real release:** server-verified Owner UI + Cashier handoff + screenshot/mobile Chromium with real API and full MUS checkout/returns; physical Capacitor Android restart/local storage exhaustion/role changes; exact stock/refund/payments/CSV parity; finance security gates, operator backup and source-matched existing recovery evidence, rollback and production smoke. Never equate mocked React tests with real transaction E2E.

## Final disposition

**Partial implementation in isolated task branch is reviewable; release remains HOLD.** Read-only quote, request-only handoff and legacy safe-subset writer QA are implemented and tested. Full feature completion requires A00's canonical MUS transaction integration and the authoritative split physical-refund writer. Keep G10 mutation flags off, do not merge/deploy prematurely.
