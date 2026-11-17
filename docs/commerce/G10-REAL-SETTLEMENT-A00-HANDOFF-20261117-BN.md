# G10 — Real settlement writer, restricted downgrade cash & A00 handoff

Date: 2026-11-17. Priority: P0. Owner: G10 task branch. **HOLD / DO NOT DEPLOY**.

Repository: `rahmatullahboss/ozzyl-billing-saas`
Task branch: `task/g10-real-settlement-writer-20261117`
Reviewed integration baseline: `6315759ce8dfbaa4beace2ba23cf9ba13302f40a` (`integration/a00-non-electronics-final-20261116`).
Task final SHA: use the exact pushed branch SHA from the delivery report; this handoff is not an integration approval.

## Exact implementation, not a duplicate checkout or money ledger

- `src/commerce/exchange-canonical-writer-ports.ts`: existing canonical return, replacement checkout, stock and allocation ports run in ONE restricted transaction. Same-value and upgrades preserve previous behavior. Downgrade splits *server-computed* return credit into actual replacement internal credit and a **physical CASH amount**. Proves 038 refund source/payout/drawer rows match and inserts a non-ledger linkage receipt only after canonical posting.
- `src/order-partial-return-repository.ts`: opt-in **internal** split contract writes `EXCHANGE_CREDIT` and `CASH` refund rows against the ONE canonical partial-return event, invokes existing `confirm_physical_cash_refund` within the same transaction, and returns IDs of actual payout evidence. Legacy public return API without opt-in is unchanged. No cash payout is claimed from a mere recorded-only refund.
- `src/commerce/exchange-atomic-workflow.ts`: owner cash-shift UUID, explicit physical-handover assertion and handout reference hashed into idempotency; fails if the evidence IDs or amounts do not match. `externalReversalExecuted` remains false: manual drawer cash is NOT a bank/PSP reversal.
- `src/commerce/exchange-db.ts`: dedicated executor allows precisely the two original inherit-only, non-settable grants or precisely those plus the existing restricted 038 cash executor grant. No other direct membership or role SET allowed. This is a security-sensitive review target for A00.
- `web/commerce/g10-exchange-client.ts`, `G10ExchangeWorkspace.tsx`: optional Owner-only OPEN shift / handover ref / attestation, accepted only when a fresh server quote explicitly certifies real downgrade payout. Default UI remains OFF; a cashier can only submit a review handoff. A00 must provide authenticated shift choices, mount UI and own route registration.
- `docs/commerce/UNNUMBERED_G10_REAL_CASH_SPLIT_A00_PROPOSAL.sql`: proposed forward-only addition to 027/038/079. Not in the canonical migration manifest, not executed in production, and **must remain unnumbered** for A00 to review. Adds method-disjoint unique partial-return indexes, non-ledger linked receipt with FORCE RLS and immutable proof, deferred exact-balance validators, and later-CASH-injection rejection. No parallel general ledger.

## PostgreSQL 18 independent local QA

Run: `node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only <exact HEAD SHA>`.

Script creates its own disposable PostgreSQL **18-alpine** Docker container; applies canonical migrations, provisional unregistered 079 and only there the unnumbered G10 cash-split proposal; grants existing 038 cash executor to synthetic restricted exchange login; explicitly tears down disposable container. All QA uses actual canonical writers and cash refund function, not fake finance callbacks.

Verified: same-value, upgrade, downgrade 6000 internal/4000 real physical payout, full physical return, partial/discounted/1-poisha floor, fractional KG, real stock replacement, single payout under concurrent distinct keys, same-key replay, changed-key denial, lost-ack receipt readback, actual rollback injection, missing shift rollback, cross-tenant read denial, FORCE RLS, ordinary app role SQL denial, immutable cash receipt, later forged cash row rejection, cashier/owner authorization, 59-field historical report matrix, refund-vs-internal split export and verified gross-margin semantics. Additional local targeted unit/contract tests run separately: 39 PASS, 0 FAIL. TypeScript + build PASS.

**Scope limitations / remaining blockers (not claims of completed work):**
1. **A00 migration approval**: unnumbered SQL and provisional 079 must be reconciled with canonical latest migration ledger; immutable table grants, review of combined restricted login, migration forward/replay, final PG authorization tests and production backup/smoke needed for any live posting.
2. **MUS selling-unit POST remains blocked** for PACK/BOX/CARTON until A00 integrates its canonical unit-pricing/immutable snapshot writer. Quote/legacy snapshot QA does not authorize MUS POST. No fake unit evidence.
3. **Partially-paid original and unsettled credit-sale exchange still fail closed**; entitlement, due transfer/refund eligibility and account ledger model require additional A00 Finance review.
4. Current quote still advertises `downgradeRefundWriterCertified=false` / `postingAllowed=false` for downgrade. A00 must own guarded activation after migration, real financial evidence review and independent approval. UI cash shift options are provided via authenticated props only when A00 integrates.
5. Promo/coupon and active tax liability reversals remain blocked; no unsupported liability rewrite.
6. No production feature flag enabled, no route mounted, no main merge and no deploy.

## A00 integration sequence

1. Review actual diff relative to `6315759c` + latest main, verify that code source does not overwrite newer A00 logic.
2. Assign a NEW migration number to the unnumbered proposal (do NOT rename/edit historic 027/038/079). Reconcile full SQL against latest A00 canonical schema. Verify checksum, forward-only upgrade and replay on disposable PG18 and production-like restored DB; no live operation before release authority.
3. Review exact 038 cash executor function and the three-role login proof, direct GRANTs, FORCE RLS, two-shop boundary, deferred triggers. Refuse generic `ozzyl_app` payout privileges.
4. Supply authenticated Owner OPEN-shift choices; wire disabled-by-default quote activation and shared Web/Android workspace with exact row-lock and idempotency requirements; A00 owns route registration and migration manifest.
5. Integrate MUS / original-credit extensions only through independently approved canonical finance, inventory and immutable-selling-unit writers. Keep these flows OFF pending QA.
6. Independently certify report/export/cashflow/margin labels, physical cash vs recorded refunds, actual receipt and rollback/concurrency before enabling feature flags.
7. Do not merge this task branch into `main` or deploy from G10. Preserve existing old return, invoice, payment, stock and cash behavior.
