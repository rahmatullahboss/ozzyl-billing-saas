# G11 Coupon 065 — A00 full-paid checkout and refund/void transaction integration (2026-11-12)

**Status:** SOURCE-ONLY candidate, not customer-facing. Exact tested feature SHA **`5b72644d60e7d17c424b514061f4c924fd735f9e`**. A00 final main merge and production review must use a fresh combined SHA.

## Reused authoritative code

- `src/app.ts`: the SAME existing Fastify `POST /api/shops/:shopId/bills` and one invoice/line/stock/payment/audit/idempotency transaction. Optional `couponCode` is uppercase code; old clients omit it. No second checkout or invoice engine.
- `src/g11-coupon-pg-repository.ts`: the previously merged real offer-lock, exact-poisha quote and append-only redemption.
- `src/g11-coupon-checkout-db.ts`: existing optional dedicated PostgreSQL login for one transaction containing BOTH invoice and coupon receipt.
- `src/retail/refund-repository.ts` and existing `src/app.ts` OWNER void: canonical refund/stock/status/evidence remains unchanged. Coupon full reversal is inserted in that SAME transaction before COMMIT, without separate money-out.
- New `src/g11-coupon-aware-financial-tx.ts`: shop-scoped read-only proof of whether the original invoice contains a coupon, then picks ordinary PG transaction or dedicated coupon writer for refund/void. No coupon ⇒ ordinary writer unchanged. Existing coupon ⇒ fail closed if writer not configured.
- `sql/065_g11_coupon_financial_ledger.sql` **candidate only**: generic `ozzyl_app` obtains SELECT ONLY on RLS-filtered redemptions/reversals to route refunds safely. Direct generic SQL INSERT/UPDATE/DELETE remains denied. A deferred invoice closure constraint prevents coupon invoices from moving to REFUNDED or VOIDED unless full matching immutable coupon reversal evidence exists in the SAME transaction, even if the application flag is mistakenly turned off.

## Feature flags and safety

- `G11_COUPON_LEDGER_PRESENT='true'`: **only after** forward-only 065 is safely applied. Once any coupon sale occurs, keep it enabled across app instances for future refunds.
- `G11_COUPON_POSTING_ENABLED='true'`: only after the production schema, dedicated writer, compensation hooks, recovery, financial QA and Owner approval have passed. **Default is OFF**. Without a coupon code the existing billing route continues unchanged.
- `G11_COUPON_CHECKOUT_DATABASE_URL`: independently provisioned, non-owner, non-superuser PG LOGIN inheriting only `ozzyl_app` + NOLOGIN `ozzyl_coupon_writer`; never reuses generic app, Auth, Consent, Dealer, cash refund or migration owner DB credentials.
- Manual bargaining discount cannot stack with coupon. A coupon requires an active linked customer and full-paid checkout. Shop scope, owner-issued active offer, min cart, time window, use limit and exact money come from locked PostgreSQL state, never client-provided totals.
- Coupon receipt amounts are represented in the original invoice's existing `discount_minor` snapshot, with coupon source recorded independently as immutable redemption evidence; no historical rewrite.
- **Tracked credit/deferred/partial delivery checkout remains coupon-ineligible**, because it does not accept a coupon input. Therefore its separate partial/full returns remain unchanged. Enabling coupons on tracked orders will require its own same-tx compensation integration and regression.
- No coupon Owner management screen, cashier UI field, product/category-scoped coupon rule, tax-ON compatibility certification or customer device UAT is claimed. No external SMS/WhatsApp send.

## Exact-SHA QA

1. Fresh localhost-only disposable PostgreSQL **18**: canonical **60/60** migration apply/replay PASS; candidate 065 applied in this QA DB alone; **3 FORCE RLS** tables; ordinary SQL forgery denied; independent PG dump→different DB restore: 5 synthetic offers, 6 claims, 3 reversals.
2. Actual Fastify session-authenticated HTTP: `POST /bills` with coupon returns 201; same-key replay 200 without duplicate bill/claim; changed request under same key 409.
3. HTTP full refund 201 records exact coupon reversal and restores one-use eligibility; next coupon bill succeeds. HTTP Owner Void records matching immutable reversal. Ordinary billing/refund remains 201 when new coupon posting flag is OFF, coupon request rejected 409.
4. Deliberate unauthorized raw app-role SQL `UPDATE invoices.status='VOIDED'` without matching coupon reversal is rejected at deferred COMMIT with **23514**, and the original invoice remains POSTED.
5. Partial-return coupon accounting candidate remains verified at exact **333 + 667 poisha**, forged intermediate 500 rejected, no premature use restoration. This is source-side future tracked return evidence, not a live tracked coupon feature.
6. Full native: **602 total / 566 PASS / 0 FAIL / 36 SKIP**; TypeScript PASS; API/Web production build PASS; 5/5 Chromium G11 draft UI; 18/18 ops. All disposable Docker containers removed. Synthetic tests do not mutate production data.

## Still required before production redemption

- Coordinate candidate migration 065 registration/one-way schema rollout and checksum; paired encrypted R2 PostgreSQL+private media backup/independent restore and post-release rollback plan.
- Provision scoped coupon checkout LOGIN securely on production host, prove credentials absent from public/Android and generic POS role.
- Real release acceptance: Owner offer CRUD and cashier coupon entry/quote, invoice/receipt readback, refund/void and tax interaction, cross-shop/cashier security, concurrent refund-vs-claim, physical merchant UAT.
- Only after these gates activate both flags in a coordinated release; no direct provider sending or external payment settlement.

**Merge direction:** Integrate this source as **inactive foundation only**. Do not put 065 in migration manifest or provision live coupon credentials from this task. Existing Billing continues without coupons.
