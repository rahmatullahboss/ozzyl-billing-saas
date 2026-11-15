# G11 — Coupon, Loyalty, Membership — A00 Integration Handoff

**Branch:** `task/g11-coupon-loyalty-membership-20261115`  
**Based on origin/main:** `31d8e757a5f545039977db9cd517b646f4298dfc`  
**State:** G11-owned implementation and focused verification finished; **NOT integrated into main, NOT deployed, and NOT activated**.

## Reused canonical source (no competing writer)

- Coupon 065 immutable offers/redemptions/reversals, fixed/percentage, dates, total/customer limits, exact poisha, exclusive manual discounts, full-refund/void compensation: preserved.
- Consent migrations 054/059/060/063 and the customer segmentation model: preserved. A customer's phone number is **not** marketing opt-in.
- Customer loyalty policies, Silver/Gold/VIP, wholesale rules, immutable membership/price/points histories, fraud-guarded referral, FIFO expiry, and G11 loyalty/price candidate SQL: reused.
- Invoice, line, payment, stock, refund and return writers: **not changed**. No second money writer or independent coupon posting.

## New G11-owned changes

1. `shared/g11-coupon-eligibility.ts`: deterministic BigInt coupon eligibility (ALL, PRODUCT, CATEGORY, PRODUCT_OR_CATEGORY), optional season code and half-open time window. Never accepts client category as authoritative.
2. `src/g11-coupon-eligibility-repository.ts`: owner draft targeting with PG shop-scoped product/category verification, catalog row locks, accurate eligible subtotal resolved from the canonical line evidence.
3. `sql/candidates/g11_coupon_eligibility_unreserved.sql`: **UNNUMBERED, UNREGISTERED** forward-only candidate. Three FORCE-RLS scope tables, composite tenant FKs, immutable-on-activation, constrained coupon writer grants and a deferred scope financial-parity trigger. Discount mismatch aborts the whole transaction, even if the caller mistakenly passes an all-items subtotal.
4. G11 coupon management routes and owner UI: draft scope GET/PUT, product/category picker and seasonal targeting; existing 065 quote path unchanged for offers without scopes. Once a scope exists, the quote **fails closed** if trusted line evidence is missing.
5. Loyalty repository: deterministic sorted account locks for reciprocal referrals, canonical POSTED invoice/customer/paid-total/discount revalidation before points writer, transactional DB expiry clock, enrollment requirement for issuing referral codes.
6. G11 owner aggregate dashboard read-only route/UI: Silver/Gold/VIP, wholesale, active points, adjustment debt, expired pending, earn/redeem and referrals; no PII or money claims.
7. Focused unit and real PostgreSQL 18 QA.

## Mandatory A00 integration (shared file ownership)

**A00 owns** `src/app.ts` checkout, numbered migration reservation, main merge, final real Browser/Android UAT, deployment decision.

- Apply `sql/candidates/g11_coupon_eligibility_unreserved.sql` only through A00's checksum-locked migrator and an explicitly reserved **new** migration number. Do **not** modify SQL 065 or reuse preliminary 070–073 numbers without coordinating their actual reservations.
- In **the existing** coupon call in `src/app.ts` (currently within `POST /api/shops/:shopId/bills`), pass canonical line evidence **after** `calculateLines` and shop product authorization/revalidation:

  ```ts
  authoritativeLines: computed.lines.map((line, i) => ({
    productId: body.lines[i].productId ?? null,
    lineTotalMinor: String(line.lineTotalMinor),
  })),
  ```

- Retain **the original** `authoritativeSubtotalMinor` and existing coupon quote; the G11 repository itself calculates scoped eligible subtotal after locking the catalog, not from the caller-supplied `authoritativeEligibleSubtotalMinor`.
- Add `G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT=true` **only after verified migration across all replicas**. The runtime stays OFF otherwise. A00 must validate coupon + scoped eligibility together in real authenticated browser/Android checkout; initial scoped coupon checkout without the A00 line evidence returns `G11_COUPON_SCOPED_LINES_REQUIRED` and posts **no invoice**.
- Preserve `G11_LOYALTY_SCHEMA_PRESENT`, `G11_LOYALTY_MANAGEMENT_ENABLED`, `G11_LOYALTY_POSTING_ENABLED`, `G11_COUPON_POSTING_ENABLED` **OFF** pending independent release approval. Existing 065 reversal/ledger-read gate must not be switched off for outstanding historical coupons.
- Before activation: verify schema 065 checksum, target-specific coupon activation and recall, simulated lost-ack replay, simultaneous two-cashier redemption, void/refund and store+Android parity under exact integrated SHA.
- Current **tracked-order coupons are ineligible** under `src/g11-coupon-aware-financial-tx.ts`; do **not** silently enable partial tracked coupon returns. Future item-level returns require canonical eligible-line discount snapshot and item-return allocation rules coordinated with G10 and A00.
- No customer email/SMS, consent mutation or marketing enrollment comes from any G11 phone data.

## New QA evidence, current task branch only

| Evidence | Result |
| --- | --- |
| TypeScript + production Vite/API build | PASS |
| Focused G11 coupon/loyalty quote, route, scope | **62/62 PASS** |
| Genuine two-shop authenticated Fastify + PG18 HTTP loyalty sale, concurrency, replay, refund, referral, tier/wholesale, expiration, session revocation | **18/18 PASS** |
| New scoped-coupon PG18 (DRAFT, product/category, exact quote, deferred financial parity positive/negative, scope lock, FORCE RLS, cross-shop) | **9/9 PASS** |
| Read-only owner dashboard compared to per-customer PG18 balances across 2 shops | **3/3 PASS** |
| Scope candidate SQL applied in fresh disposable PG18 | PASS |
| `git diff --check` | PASS |
| Real browser and Android UI acceptance on integrated SHA | **NOT RUN: A00 integration required** |
| Production migration/feature enable/deployment | **NOT RUN / PROHIBITED** |

Isolated disposable DB: `ozzyl_09l_realhttp_qa` on loopback 55583, Postgres 18. Fresh **72** canonical migrations plus two existing unregistered loyalty candidate SQLs and one unregistered scope candidate applied to this **nonproduction** database for QA only. No production data copied or mutated. Do not count these as migration registry entries or a production release.

**QA commands used:**

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node --import tsx --test tests/g11-coupon-quote.test.ts tests/g11-coupon-checkout-contract.test.ts tests/g11-coupon-eligibility.test.ts tests/g11-loyalty-contract.test.ts tests/g11-loyalty-routes.test.ts
A00_G11L_REAL_HTTP_QA_PREP=YES NODE_ENV=test node --import tsx scripts/a00-prepare-loyalty-real-http-pg18.ts
G11_AGENT09L_REAL_HTTP_QA=YES NODE_ENV=test node --import tsx scripts/qa-agent09l-real-http-pg18.ts
G11_SCOPE_PG18_QA=YES NODE_ENV=test node --import tsx --test tests/g11-coupon-eligibility-pg18.test.ts
G11_DASHBOARD_PG18_QA=YES NODE_ENV=test node --import tsx --test tests/g11-loyalty-owner-dashboard-pg18.test.ts
```

QA setup is explicitly gated to an empty disposable database at loopback 55583. Never run against live PostgreSQL.

**Important limitation:** No evidence here that the new scoped coupon is checkout-wired under A00's shared `src/app.ts`. The fail-closed bridge and SQL protection have been tested independently; full end-to-end scoped checkout remains A00's integration gate.
