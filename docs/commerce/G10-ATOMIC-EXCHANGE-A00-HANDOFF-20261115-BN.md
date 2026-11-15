# G10 Atomic Item Exchange — Agent task handoff to A00 (2026-11-15)

## Boundary and source audit

- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Checked/fetched `origin/main` and the specified `task/agent06-commerce-g10-g12-20261111` history before work.
- Base at worktree creation: `31d8e757a5f545039977db9cd517b646f4298dfc`.
- Isolated branch: `task/g10-atomic-item-exchange-20261115`.
- **NO main merge, no deploy, no live migration, no activation or real bank/PSP refund**.

### Existing code reused (do not duplicate)

`src/commerce/agent06-preflight.ts` provides exact integer price delta (EVEN / EXTRA_COLLECTION / MANUAL_REFUND_DUE). Existing `exchange-preflight.ts`, `exchange-atomic-workflow.ts`, `exchange-canonical-writer-ports.ts`, `exchange-db.ts` and unmounted `exchange-routes.ts` remain the only exchange posting candidates; they reuse `returnPartialTrackedOrder`, `createOrder`, canonical stock writers and one PostgreSQL transaction. Original invoice lock, idempotency, unique allocation, restricted executor and RLS are **existing** constraints, not new certifications.

`sql/candidates/079_g10_non_cash_exchange_allocation.sql` is **provisional**, not in the registered migration manifest. A00 owns SQL versions and executor provisioning. The seven noncash reporting consumers were previously patched; this task does not overwrite them.

### New implementation (unmounted / no activation)

1. `src/commerce/exchange-sale-snapshot.ts`: pure BigInt proof-oriented price delta and base-unit mapping from **immutable** original line snapshots and a **locked active** replacement selling-unit quote. Exact piece/box/carton factors, discounted original credit with cumulative floor, returned vs delivered base bounds, stock, original price/tax/COGS evidence (unknown COGS remains unknown). Equal/upgrade/downgrade quote; **no money or stock mutation**.
2. `web/commerce/g10-exchange-client.ts`: exact owner-only submit guard, server-preview version matching and shop binding, explicit manual collection method, no assumed refund execution, at-most-one POST on unknown transport outcome and read-only committed receipt lookup. Downgrade **posting stays blocked** even if a preview claims a split writer is ready—an actual canonical writer/evidence contract has not been integrated.
3. `web/commerce/G10ExchangeWorkspace.tsx`: reusable responsive React/Capacitor workspace, cashier review/handoff-only, Owner gated submit, actual physically received/restockable checkbox, server-derived quote, delta display, lost-ACK read-only receipt lookup. **Not mounted in `web/main.tsx` or `src/app.ts`**. A00 must supply authenticated list/quote and approve route.
4. Focused node and isolated browser coverage in `tests/g10-*.test.ts`, `browser-tests/g10-exchange-*`.

### Mandatory remaining A00 dependencies (not safe for independent agent action)

1. **MUS schema/checkout integration:** `shared/selling-units.ts` exists on separate MUS foundation/A00 integration work, **not this source main**. A00 must merge canonical MUS implementation and reserve/approve 087/088 or newer noncolliding migration numbers; persist immutable sale factor, unit identifier, unit price, discounted allocation, tax, original COGS and base consumption on invoice/handover/return. The current 079 writer only handles legacy unit codes, not true PACK/BOX/CARTON posting.
2. **Cheaper replacement / actual refund:** existing return schema 027 allows only one refund record per partial return. Current canonical G10 writer deliberately blocks replacement price below original credit. Split internal credit + **verified** manual physical refund must be implemented **inside existing canonical partial-return/refund/payment writers** with accounting/RLS restrictions and A00-owned forward migration if required. Do not create a second refund table/engine, use fake provider success, or use external payment method for internal credit.
3. **Server read-only exchange quote:** implement and bind an authenticated, tenant-checked authoritative preflight for both roles, including original-line immutable snapshots, cumulative returned/delivered quantities, replacement selected selling profile and price, stock reservations, current return eligibility, tax/coupon gates. Quote is advisory; original invoice and sorted stock/profile rows must be rechecked under the same one-transaction POST lock. A00 owns route registration and owner approval workflow persistence.
4. **Cashier permissions:** cashier can prepare a local handoff but cannot POST refund/exchange; no server-side approval-inbox persistence exists. Add one only through reviewed existing authorization and audit architecture.
5. **Post integration:** A00 register audited G10 079 and dedicated restricted login only after all seven report/cash/customer/COGS/CSV physical-vs-internal reconciliation gates, repeated PG18 races, same/different idempotency-key replay, 2-shop RLS, returns/stock rollback, exact migration checksums, real authenticated browser tests, Android emulator/device parity and restoration/rollback signoff. Existing tax-on or coupon-affected exchanges remain blocked until certified.
6. **Unknown-commit safety:** current UX stores the idempotency key in in-memory React state and never retries a failed POST automatically. For actual Android process death/restart use durable, shop-bound, non-financial receipt recovery state with tenant switch/logout protection before operational activation; never invent transaction success.

## Results and interpretation

- Pure quote + existing Agent06 focused tests: PASS (see exact terminal QA log).
- Web/Android exchange client focused tests: PASS.
- Isolated Chromium browser harness Owner/Cashier/mobile/unknown-ACK: PASS (mock quote and mock POST responses only).
- App TypeScript: PASS.
- **Real PostgreSQL 18 tests:** pending exact-committed-SHA replay via `scripts/agent06-g10-079-real-pg18.mjs --isolated-only <SHA>`; script uses disposable isolated Docker PG with provisional 079 applied **only in QA**, never production.
- Physical Android device, payment evidence/bank PSP, full MUS invoice, downgrade posting, tax-on/coupon, 2-shop end-to-end G10 UI: NOT CERTIFIED.

**Release status: HOLD.** These new candidates are not a claim that the requested complete atomic G10 implementation is deployable. Preserve original financial evidence, leave features OFF, and require A00 to integrate migrations/routes under the established guarded process.
