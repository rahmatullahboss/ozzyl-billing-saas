# Ozzyl Billing Agent 09 — G11 M2 Server-Side Aggregate Preview / PG18 Acceptance

**Date:** 2026-11-11 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Base GitHub main:** `6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df`  
**Exact QA code SHA:** `d8479bd9c1e5d49a1cac6cf054599496e6757b7c`  
**Task branch:** `task/g11-agent09-m1-coupon-transaction-20261111`  
**Status:** ISOLATED CODE / NOT REGISTERED / NOT MERGED / NOT LIVE. Production and existing POS unchanged.

## Scope and correctness

This is **M2 read-only, zero-verified-recipient preview**, not campaign delivery or active coupon redemption.

- `src/g11-campaign-preview-service.ts` reuses **existing `CUSTOMER_INTELLIGENCE_SQL` from RI-03**, not a duplicate segmentation engine. One tenant-local `scopedTx(...,{isolation:'REPEATABLE READ',readOnly:true})` verifies active OWNER membership, optional catalog product (shop_id + active), correct selected segment and exact RI-03 total/coverage. Only 1 internal row is projected regardless of cohort size; **no customer IDs/names/phones/emails are sent in API output**.
- `src/g11-campaign-preview-routes.ts` defines strictly validated POST-only `/api/shops/:shopId/g11/campaigns/preview`; requires actor, OWNER, same-shop draft and CSRF; rate-limit metadata and `cache-control: private, no-store`. **NOT registered in `src/app.ts`**: A00 owns eventual wiring, runtime test and main integration.
- `web/G11CampaignDraftApi.ts` is a same-origin, credentialed, no-send frontend transport candidate. No live UI mounts it.
- `shared/g11-campaign-preview.ts` now distinguishes `RI03_ONLY_NO_VERIFIED_CONSENT` from `RI03_AND_RI07`; `G11CampaignDraftPanel` validates the former must have zero eligible, all suppressed, zero provider cost estimate and kill-switch engaged.
- Existing 054 only supports SMS/EMAIL owner-recorded affirmative consent; direct verified customer transport, channel binding, STOP and WhatsApp are **not ready**. Therefore preview always returns **`eligibleCount='0'`, `suppressedCount=selectedCount`, `sendingEnabled=false`, `activationAllowed=false`, `killSwitchEngaged=true`**. It never pretends the RI-07 per-recipient proof was checked. Costs are assumed unit input only; actual provider costs, delivery and conversion fields remain `null`.
- Birthday targeting is deliberately denied with `G11_BIRTHDAY_EVIDENCE_UNAVAILABLE` until verified DOB evidence exists; no guessed birthdays.
- Browser synthetic harness now uses zero-eligibility shape instead of a fabricated verified recipient. No external network/message calls occur in G11 candidate flow.
- Existing coupon quote and transaction-bound port remain entirely separate; real redemption PG ledger/invoice/return integration still NOT implemented.

## Tested exact SHA and QA evidence

Local checkout: `/data/pos/ozzyl-billing-g11-coupon-qa-20261110`, detached at exact SHA `d8479bd9c1e5d49a1cac6cf054599496e6757b7c`. Dependency cache is a read-only-purpose symlink to already installed `../ozzyl-billing-a00-i18n-reconcile-20261111/node_modules`. No other agent source or live database was modified.

| Verification | Actual result |
|---|---|
| `node --import tsx --test tests/g11-coupon-quote.test.ts tests/g11-coupon-checkout-contract.test.ts tests/g11-campaign-preview.test.ts tests/g11-campaign-draft.test.ts tests/g11-campaign-preview-service.test.ts tests/g11-campaign-preview-routes.test.ts` | **67 PASS / 0 FAIL / 0 SKIP** |
| `node --import tsx --test tests/g11-campaign-preview-pg.test.ts` | **1 PASS / 0 FAIL / 0 SKIP**, actual disposable localhost **PostgreSQL 18**, 2 shops, FORCE RLS, cross-shop/archived product, revoked owner, inactive catalog, missing-link integrity, unverified birthday blocked |
| `node --import tsx --test tests/a00-ri03-pg-integration.test.ts` | **1 PASS / 0 FAIL / 0 SKIP** at preceding code SHA; existing RI-03 real PG18 source test reused |
| `npx playwright test --config browser-tests/g11-campaign-draft.config.ts` | **5/5 Chromium PASS** (320px/390px, cashier, stale preview, invalid product, language, no sends), synthetic Vite harness |
| `npm run typecheck` | **PASS** on preceding PG source SHA; exact final SHA additionally passed `npm run build` which executes `tsc --noEmit` |
| `npm run build` | **PASS** on exact final code SHA; existing Rollup large-chunk/Zod comment advisories only |
| Real PostgreSQL coupon redemption / void / partial return ledger | **NOT RUN / NOT IMPLEMENTED** |
| Exact combined main integration + full app Browser/regression + production restored DB/media gate | **NOT RUN** |
| Live WhatsApp/SMS provider, webhook verification and STOP | **OFF / NOT CONFIGURED** |

The new G11 PG test has its own production-refusal guard: only 127.0.0.1 PostgreSQL 18 owner/app credentials on port 55492 may run. It creates a random isolated `ozzyl_g11_preview_*` database, applies the 51 canonical migrations, seeds synthetic two-shop actors/customers/invoices/products, then drops that **task-owned disposable database**. It does not delete any existing database. This proves the read-only candidate's tenant/RLS boundaries, **not** new coupon posting or sending.

## 15-slice G11 matrix

| Slice | Status | Grounded behavior |
|---|---|---|
| G11-01 | DONE (prior LIVE) | Reuse RI-03 owner-only segmentation |
| G11-02 | PARTIAL | Immutable 054 SMS/EMAIL consent code; verified customer identity/STOP/WhatsApp still missing; 059 A00-owned and HOLD |
| G11-03 | PARTIAL | Coupon/promotion quote logic only, no persisted OWNER offer lifecycle |
| G11-04 | PARTIAL | Quote + unmounted atomic checkout port, fake transaction QA only, no PG redemption ledger |
| G11-05 | PARTIAL | BN/EN React Campaign Draft Composer, product/media reuse, browser QA; no server persistence, not mounted |
| G11-06 | PARTIAL | New OWNER-only server aggregate candidate + actual PG18 QA; all suppressed with missing verified channel consent, no frozen send snapshot |
| G11-07 | OPEN | Official WhatsApp Business approved templates/sender/opt-in |
| G11-08 | OPEN | Approved SMS gateway, sender, STOP, reliable delivery cost |
| G11-09 | OPEN | Durable outbox, signed webhooks, retry, spending guard, kill switch |
| G11-10 | OPEN | Separate immutable points earn/redeem/reversal ledger |
| G11-11 | OPEN | Silver/Gold/VIP per-customer entitlement |
| G11-12 | OPEN | Referral identity/proof/anti-fraud |
| G11-13 | OPEN | Frequency cap, quiet hours, opt-in automation |
| G11-14 | OPEN | Provider-confirmed message event/cost and attributable invoice only |
| G11-15 | OPEN | Wholesale price snapshots/discount precedence |

**1 DONE / 5 PARTIAL / 9 OPEN**. Code on isolated branch does not equal a live module.

## A00 / Dealer Security integration dependencies

1. **Migration authority:** Main 054/055 source is canonical. A00's separate `task/a00-g11-cp86-consent-059-20261111` owns candidate `059_marketing_consent_authority_row_locks.sql`. Do not overwrite, reuse, rewrite or claim 059 production applied. Dealer 056–058 staging/integration may change migration ordering; only A00 may reserve a future slot.
2. **Optional M2 route:** Review A00-owned `src/app.ts` registration of `registerG11CampaignPreviewRoutes`; preserve existing CSRF, role, rate limiting and tenant RLS. Wire `g11CampaignDraftTransport` only to authenticated OWNER UI and trusted shop-scoped active product selector. Validate HTTP 401/403/422/409 on exact app before release. The isolated route testing does NOT imply this is already deployed.
3. **M0 identity and proof:** Design verified direct-customer opt-in, proof of channel ownership and immediate STOP/revocation on each shop/channel/purpose. No historical phone, owner checkbox or imported list can silently unlock eligibility. Until then **zero proven message recipients**.
4. **M1 checkout:** Separate new A00-allocated schema + two-shop FORCE RLS + immutable coupon claim/compensation with invoice/stock/payment/return atomicity, one-use locks, idempotency, refund/void replay. Current port is not an implementation.
5. **M2 onward:** Eventually server-saved drafts, complete frozen consented audience, true product photos, provider estimates, budget; independent provider/legal review and signed webhooks/quiet hours before enabling any send.
6. **Release:** Exact combined-main SHA local native + real PG18 + browser + backup/media restore, latest applied production migration ledger, independent security review and A00 non-force main integration. No release solely on this task's tests.

**Decision: A00 HANDOFF / MAIN MERGE HOLD / PRODUCTION NO-GO / SENDING DEFAULT OFF.**
