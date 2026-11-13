# Agent 09-L — G11 Customer Loyalty, Referral & Wholesale Pricing
**Date:** 2026-11-13 (Asia/Dhaka)
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Task branch:** `task/agent09-l-loyalty-20261113`
**Baseline (remote main fetched before checkout):** `ffe6eeec4b20331bd78aa0438eb31c5c2455e3e7`
**Status:** Branch-only implementation and isolated QA. **NOT production active, NOT A00 merged.**

## Ownership and reuse
- **G11-10:** shop-customer points earn/redeem, expiry (lazy ledger materialization), exactly-once invoice evidence and full refunded/voided invoice compensations.
- **G11-11:** Silver/Gold/VIP tiers, earn multipliers, owner-only membership management and append-only tier history.
- **G11-12:** unpredictable shop-scoped referral codes, one claim per referred customer/qualifying invoice, same-phone/self and repeat-new-buyer rejection, invoice-linked reward.
- **G11-15:** Owner-set tier/wholesale per-product prices (or exact-poisha customer-tier percentage fallback when no explicit tier rule exists), server quote and frozen invoice-line price snapshot.
- **G11-13 campaign scheduling & G11-14 delivery analytics:** **Agent 09-M** owns these, using RI03 segments, RI07 consent and G11 coupon/marketing; **do not duplicate** WhatsApp/SMS sending or count phone number as consent.
- Reused canonical Billing invoice/payments/stock/receipt/void, `src/retail/refund-repository.ts`, Customer Management, existing 065 Coupon exclusive-discount policy, shop membership and active-session permissions. There is **no second POS financial writer**.
- These are **customer reward memberships**; never the `shops` Ozzyl Billing SaaS subscription.

## Schema & A00 migration reservation
The branch contains **TWO UNNUMBERED, tenant-scoped, forward-only migration candidates**. The owner refers to them as provisional **071–072**, which are **not yet final/pinned**:
1. `sql/candidates/agent09l_rewards_unreserved.sql`: policies, memberships/history, account lock anchor, points history, referral codes/claims. Includes FORCE RLS on every table, composite tenant FKs, immutable ledger triggers, invoice/refund/void evidence guards and role grants. SQL enforces 1 earned lot per invoice, one reversal, unique referral claims, exact points and deferred matching to frozen invoice discount. `FOR UPDATE` on lock anchor uses narrowly granted `UPDATE(created_at)` permission with an immutable trigger; financial history has no UPDATE/DELETE.
2. `sql/candidates/agent09l_pricing_unreserved.sql`: tier/wholesale product price rules, immutable price-rule event history and immutable invoice-line price snapshots with tenant FKs and FORCE RLS.

**A00 must confirm or reassign provisional 071–072 after checking current main and other agents.** Do not rename to 066 blindly, replay old migrations, or merge without checksum locking in the canonical migration manifest. Both candidates applied in order to disposable PostgreSQL 18.6 after canonical SQL 001–065. They remain **unregistered** in this branch and will not auto-deploy.

## Feature flags — safe OFF by default
All three are OFF by default:
- `G11_LOYALTY_SCHEMA_PRESENT=true`: **only after** both verified migrations applied. Also enables lookup of legacy reward events for refunds.
- `G11_LOYALTY_MANAGEMENT_ENABLED=true`: Owner-only policy, membership, price-rule and referral management after schema approval.
- `G11_LOYALTY_POSTING_ENABLED=true`: Allows new reward posting in existing FULLY PAID ordinary checkout only, after A00 authorizes and verifies full HTTP+PostgreSQL integration.

Without flags the normal POS invoice, discount, stock, receipts, refunds and SaaS subscription flows remain unchanged. Never enable flags on production until A00's complete release gates pass.

## Financial policy
- Points/BDT are separate; money always **integer poisha**. Each earned lot has expiry; redemption allocates **earliest-expiring first**.
- Concurrency: transaction-scoped per-shop/per-customer `FOR UPDATE` account lock; row-level RLS, invoice uniqueness, lot balance guards and duplicate replay protection. A second simultaneous redemption cannot overdraw the same lot.
- Standard sale: at most ONE of manual discount and coupon. Tier product pricing, wholesale product pricing and points redemption are **exclusive** with manual discount and coupon, never stacked. No customer-entered unit-price quote is trusted; the owner-set product rule and recorded invoice line must match server quote.
- Earned/redeemed/referral points are inserted in the **same transaction** as invoice, payment, stock and idempotency key. No independent financial posting.
- Full `POSTED → REFUNDED` and Owner void `POSTED → VOIDED` record immutable compensating point events in the existing refund/void transaction; refund/void source evidence is mandatory at DB level.
- Expired points are unusable even if due-expiration events have not been materialized; redemption/checkout materializes due expirations. Refund reversal does **not** double-debit an already expired lot; already-spent benefits become negative carry-forward debt.
- Referral requires valid qualifying paid first invoice, a real referrer with prior posted purchase, distinct customer identities/phone, unique shop-scoped code and first-use claim. Marketing consent is unrelated.

## Source changes
- `shared/g11-loyalty-contract.ts` — exact math, discount mode exclusivity, FIFO expiry allocation.
- `src/g11-loyalty-repository.ts` — same-transaction PG18 business logic, authorization, immutable points, pricing, referral.
- `src/g11-loyalty-routes.ts` — Fastify Owner/Cashier boundaries; OFF default; minimal cashier benefits and quote, owner policy/membership/ledger/rule APIs.
- `src/app.ts` — optional loyalty flags/fields, server verified pricing, coupon precedence, existing atomic invoice posting + void compensation.
- `src/retail/refund-repository.ts` — compensation after real full recorded refund, within the original transaction.
- `web/G11LoyaltyPanel.tsx`, `web/G11LoyaltyCheckoutField.tsx`, `web/g11-loyalty.css`, modified `web/CustomerManagement.tsx`, `web/BillingWorkspace.tsx`, `web/main.tsx` — shared responsive React/Capacitor UI; no second mobile stack.
- Tests and synthetic browser harness in `tests/g11-loyalty-*.test.ts`, `tests/fixtures/g11-loyalty-pg18-qa.sql`, `scripts/verify-g11-loyalty-browser.mjs`, `web/qa-g11-loyalty.*`.

## Verified QA in this branch
- Disposable **PostgreSQL 18.6**: canonical 001–065 schema + both new candidates + synthetic two-shop fixture applied; no production DB modified.
- **PG18 13/13 subtests PASS** (14 including parent): FORCE RLS; two-shop SELECT/INSERT isolation; append-only ledger; earn duplicate; exact invoice discount; one successful redemption from two concurrent attempts; unique first-sale referral; fraud rejection; tenant price isolation.
- **PG18 Finance 5/5 subtests PASS** (6 including parent): time-based expiry, forged refund-reversal rejection, recorded full refund with zero double-debit, duplicate reversal, frozen wholesale invoice snapshot.
- **16/16 loyalty pure contract tests PASS**: poisha math, Silver/Gold/VIP and wholesale exclusivity, coupon stacking, earliest-expiry FIFO, invalid inputs.
- **7/7 Fastify subtests PASS** (8 including parent): RBAC for owner/cashier/anonymous, feature gates OFF, cross-tenant route guard, malformed IDs.
- **Focused Coupon+Customer+Discount+Loyalty+Fastify route regression:** 60 PASS, 1 guarded integration test SKIPPED, 0 FAIL (61 total).
- **TypeScript** `npm run typecheck` PASS; **Vite+API** `npm run build` PASS.
- **Chromium actual browser with mocked UI API** PASS: responsive widths 390, 768, 1280; owner Silver→Gold update, price quote, 5 points→500 poisha discount. **Separate from actual real HTTP+PG18 certification below.**

## A00 remaining gates / not yet claimed
1. Reserve migration numbers; review grants/policies with current latest main and Agent 12 auth/security changes; register scripts in canonical migration manifest, checksum-lock and run fresh local SQL migration QA.
2. **Real authenticated owner API+PG18 checkout/void/full-refund E2E is now certified on this branch** (see below). A00 still needs a fresh combined-main SHA with Agent 12 auth changes, dedicated cashier permissions, and CSRF negative cases; branch-only proof does not certify production.
3. Verify browser on real API 390/768/1280 with actual two shops, reset/price switching, user authorization; current browser QA uses mocked API and does not certify production.
4. Verify physical POS58/POS80/scanner/real merchant acceptance separately when applicable. No physical hardware PASS is claimed.
5. Review partial tracked-return loyalty clawback and credit/deferred-delivery eligibility before expansion; v1 loyalty supports **fully paid ordinary POS bills, full recorded refunds and voids only**. No active tax-ON/credit checkout UI for this feature.
6. Run overall protected regressions and release backup/restore. Deploy **only from A00-approved main**; no production migration, flag activation, provider send, payout or subscription entitlement change by 09-L.

**No credentials, marketing sends, customer phone consent assumptions or live money movement in this handoff.**

## 2026-11-13 real HTTP + PG18 finishing and A00 handoff update

**Result: 16/16 authenticated HTTP + PostgreSQL 18.6 scenarios PASS in a fresh disposable database.** This is no longer a direct-SQL-only claim.

- The repeatable script is `scripts/qa-agent09l-real-http-pg18.ts`. It requires explicit `G11_AGENT09L_REAL_HTTP_QA=YES`; its target is the disposable localhost database `ozzyl_09l_realhttp_qa` on port 55583 and Fastify on 58757. Mailpit remains loopback SMTP 55494/API 55493. No real customers or production resources.
- Real signup, Mailpit verification, Argon2 password login with dedicated restricted PostgreSQL session/control SQL LOGIN identities, HTTP session cookies, two shops, cross-shop rejection and committed sale/payment/points readback passed. The disposable PostgreSQL container uses localhost-only test `trust` host authentication; SQL role grants are enforced but this is **not a production password/TLS credential acceptance**.
- 16 scenarios cover EARN, REDEEM, simultaneous 80+80 redemption (exactly one 201, one 409), idempotency replay, coupon/manual precedence, owner VOID including RESTORE_REDEEM, full refund and replay, runtime flag-OFF closed-invoice deferred guard, legitimate/duplicate/self/foreign referral, refund reversal of both the referred buyer and referrer bonus, SILVER/GOLD/VIP tiers, locked wholesale/tier quoted pricing and immutable invoice snapshots, expired lot denial/materialization, and refund-after-expiry without double debit.
- The expiry scenario uses an intentionally controlled **disposable QA-only time-travel fixture**: a legally earned lot is aged by an owner SQL transaction with its immutable update trigger temporarily disabled and safely re-enabled, then the HTTP API must reject redemption and write the right compensation events. This is not a production data mutation path.
- Fresh schema: canonical 001–065 plus candidate rewards and pricing SQL (provisional 071/072), both applied in order. The rewards candidate adds a DEFERRABLE closed-invoice compensation guard to reject a full refund/void when the Loyalty schema flag is mistakenly disabled, avoiding orphaned rewards.
- Fixed actual HTTP defects: LoyaltyPolicyError and SQL G11 constraint conflicts previously surfaced as 500 instead of safe 409; PostgreSQL microsecond expiry truncation in JS Date prevented RESTORE_REDEEM on genuine void; tier/wholesale quote tried FOR SHARE inside a READ ONLY transaction; owner referral-code POST sent empty JSON content type; one scoped client used Promise.all queries and caused pg@9 deprecation warnings. All have source fixes.
- Focused Coupon/Customer/Discount/Loyalty/Fastify tests: 60 PASS, one intentionally guarded integration SKIP, zero FAIL. `npm run build`: PASS. Chromium 390/768/1280 mocked UI browser: PASS. Distinguish browser-mock evidence from real Fastify+PG evidence.

### Still required from A00 before deployment

1. Reconfirm provisional 071–072 migration slots versus other agents; register finalized files in canonical immutable migration manifest without historical checksum changes.
2. Bring changes forward to current origin/main (most recently observed `6810bb313fb2f8391eeaa70db01815dab6ee61c2`), reconcile Agent 12 authentication and shared billing/refund files; do not blindly merge.
3. Run the same real HTTP+PG18 suite on the **exact integrated main SHA** and additional staff/cashier permission & CSRF negatives. Repeat full release regression, scoped grants, media+database restore, and UI smoke.
4. Only then enable schema/management/posting flags under A00 release controls. No production migration, messaging, money transfer, provider activation, or live deployment was performed by Agent 09-L.

**Status: branch task handoff ready; production activation is NOT certified.**
