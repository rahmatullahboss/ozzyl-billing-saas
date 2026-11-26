# Agent 09L — G11 final commerce acceptance (QA-only handoff)

**Base A00 integration:** `b0ebb2b31cf3b5c23ab1cb12f340e20af13f9572`

**Task branch:** `task/g11-agent09l-final-acceptance-20261126`

**Status:** Tested task-source patch for A00 review, **NOT** migration admitted, main-merged or production-deployed.
**Execution:** 2026-11-26, isolated PostgreSQL 18, synthetic verified users on Mailpit, authenticated actual Fastify routes. No external SMS/provider activity.

## Existing implementations reused, not recreated

- `src/g11-loyalty-repository.ts`: canonical locked-account earn/redeem/expiry/referral/reversal; no change.
- `src/g11-coupon-pg-repository.ts` and `src/g11-coupon-aware-financial-tx.ts`: original restricted coupon writer, immutable redemption/compensation; no change.
- `src/commerce/mus03-bundle-expansion.ts`, `src/commerce/mus-g11-coupon-canonical-lines.ts`, canonical `POST /bills`, stock, payment, original refund: no new writer.
- Existing tier/membership/wholesale campaigns, owner dashboard and external-provider policies retained.
- Original 87 registered migrations and every historical checksum untouched. No numbered SQL or migration manifest edited.

## Reproduced production-code defects and smallest reviewed patch

1. **Bundle / selected unit with points and manual discount rejected:** Existing general-purpose `BUNDLE_PRICE_COMBINATION_PENDING` and `SELLING_UNIT_LOYALTY_CONFLICT` guards rejected server-repriced, authorized combinations with a genuine checkout 422. Narrowed to forbid **TIER/WHOLESALE unit-price overrides** while permitting ordinary bundle manual discounts and `POINTS` discount on the canonical expanded subtotal. `assertLoyaltyPricingPrecedence` remains authoritative: coupon/points/manual/tier/wholesale monetary programs never silently stack.
2. **Coupon Owner scope HTTP 500 under real restricted role:** `readG11CouponScopeTx` did `FOR SHARE` on immutable scope table; PostgreSQL requires UPDATE privilege for row-locking, which `ozzyl_coupon_writer` intentionally lacks. Removed the unnecessary read row lock. Mutations, activation and financial quote already serialize through the parent offer lock. **Did not grant UPDATE, relax RLS or alter candidate SQL.** Scope modification after activation remains denied.

## Executable fresh disposable acceptance

Prerequisites: Docker `postgres:18`, Docker `axllent/mailpit:v1.30.4`, Node 22, project `npm ci`. Run only in an isolated **local QA worktree**, never production. Do not reuse any other Agent's container/port.

```sh
docker run -d --rm --name ozzyl-agent09l-pg18-20261126 \
  -e POSTGRES_USER=ozzyl_owner \
  -e POSTGRES_DB=ozzyl_09l_realhttp_qa \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  -p 127.0.0.1:55583:5432 postgres:18

docker run -d --rm --name ozzyl-agent09l-mailpit-20261126 \
  -p 127.0.0.1:55494:1025 -p 127.0.0.1:55493:8025 \
  axllent/mailpit:v1.30.4

A00_G11L_REAL_HTTP_QA_PREP=YES NODE_ENV=test \
  node --import tsx scripts/a00-prepare-loyalty-real-http-pg18.ts

G11_AGENT09L_REAL_HTTP_QA=YES NODE_ENV=test \
  node --import tsx scripts/qa-agent09l-real-http-pg18.ts

G11_SCOPE_PG18_QA=YES NODE_ENV=test \
  node --import tsx --test tests/g11-coupon-eligibility-pg18.test.ts

G11_DASHBOARD_PG18_QA=YES NODE_ENV=test \
  node --import tsx --test tests/g11-loyalty-owner-dashboard-pg18.test.ts
```

The fresh setup **must** return `A00_REAL_HTTP_DISPOSABLE_SCHEMA_PASS`, `canonicalMigrations:87`, `g11UnnumberedCandidates:3`, `restrictedCouponWriter:true`, `genericCouponScopeReadDenied:true`, `couponScopeUpdateDenied:true`, `productionMutated:false`. The real authenticated Fastify script **must** report `AGENT09L_REAL_HTTP_PG18_FULL_PASS`, `tests:27`, `production:false`.

To rerun immutable points ledger fixtures, provision **another fresh** isolated PG18 database/container, apply original 87 plus only `agent09l_rewards_unreserved.sql` and `agent09l_pricing_unreserved.sql`, load `tests/fixtures/g11-loyalty-pg18-qa.sql`, and run these **sequentially** (not concurrent or finance-first; both share fixed synthetic invoice IDs):

```sh
G11_LOYALTY_PG18_QA_CONTAINER=ozzyl-agent09l-pg18-ledger20261126 \
G11_LOYALTY_PG18_QA_DATABASE=ozzyl_agent09l_ledgerqa NODE_ENV=test \
  node --import tsx --test tests/g11-loyalty-pg18.test.ts

G11_LOYALTY_PG18_QA_CONTAINER=ozzyl-agent09l-pg18-ledger20261126 \
G11_LOYALTY_PG18_QA_DATABASE=ozzyl_agent09l_ledgerqa NODE_ENV=test \
  node --import tsx --test tests/g11-loyalty-pg18-finance.test.ts
```

Both fixtures were actually executed on PostgreSQL 18 and passed 14/14 and 6/6, respectively. Reversing their order contaminates the RLS fixture's precondition of exactly one earned event; that shared-test ordering failure is not an application RLS breach.

## Exact results obtained on the task-source patch

| Verification | PASS | FAIL | Notes |
| --- | ---: | ---: | --- |
| Fresh disposal schema/dual-restricted coupon writer | 1 | 0 | 87 original + 3 unnumbered QA candidates, separate auth-control candidate |
| Actual authenticated Fastify/PG18 with verified login | 27 | 0 | Earn/redeem/expiry/referral, concurrency, bundle/unit, coupon, immutable activation, refunds, two shops, auth revocation |
| Canonical loyalty SQL / PG18 RLS / concurrency | 14 | 0 | Clean fixed fixture |
| Financial expiry, refund and price snapshot PG18 | 6 | 0 | Run after RLS fixture |
| Coupon scope season/product/category PG18 and FORCE RLS | 9 | 0 | Includes eligible subtotal and deferred database discount proof |
| Owner dashboard PG18 | 3 | 0 | Two-shop aggregate equals underlying customer balances |
| Pure G11 coupon/loyalty/MUS/campaign/cart regressions | 60 | 0 | No skipped suites in specified scope |
| TypeScript | PASS | 0 | `npm run typecheck` |
| Web/API build | PASS | 0 | `npm run build` |

Specific positive financial evidence: physical bundle component stock and payments posted in existing invoice transaction; a 25% **product-only** coupon on a mixed bundle discounts exactly 3,250 of 13,000 eligible poisha, not the other 1,500 component; exactly one coupon redemption for one invoice; same-key replay doesn't repost stock/payment; terminal 11,250 refund compensates exactly the original 3,250 coupon credit. Other full refunds restore redeemed points and reverse earned points without creating a second posting writer. Coupon+points and tier/manual stacking denied.

## Agent 6 migration handoff (must review before A00 integration)

QA source candidates applied **only** in disposable PG18:

1. `sql/candidates/agent09l_rewards_unreserved.sql` — account/events/referrals/earn-redeem immutable constraints.
2. `sql/candidates/agent09l_pricing_unreserved.sql` — customer tier/wholesale immutable invoice price.
3. `sql/candidates/g11_coupon_eligibility_unreserved.sql` — coupon targeting/scope/season, dependent on the previously installed coupon ledger 065.

All above are **NOT_ADMITTED** until Agent 6 assigns reviewed forward-only migration IDs/identities, installation-aware history and checksums. The restricted coupon writer already exists in original 065, while the **test-only** login `ozzyl_coupon_09l_qa` is created exclusively by `scripts/a00-prepare-loyalty-real-http-pg18.ts`; it MUST NEVER be copied to production admission. A00 must preserve historical hashes and apply reviewed role grants only within its canonical schema admission contract.

No live SQL, no deployment, no Main merge, no unreviewed registration, no weakened role/policy checks, no SMS/provider activation. No claim is made for real provider, hardware, owner activation, full Version 1 release, or independently certified final A00 SHA.

## A00 review steps

- Review only these task-specific changes: `src/app.ts`, `src/g11-coupon-eligibility-repository.ts`, the two executable QA scripts, and this handoff. Do not blanket-merge historical Agent branches.
- Obtain Agent 6 reviewed numbered migration packet, validate restricted role admission, replay and checksum lineage before schema activation.
- Re-run affected real authenticated PG18 suites on **exact new A00 integration SHA** after merge; Agent 5 independently certifies that frozen candidate.
- Keep `G11_COUPON_POSTING_ENABLED`, `G11_COUPON_MANAGEMENT_ENABLED`, `G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT` and loyalty/campaign external provider flags default OFF in production until migration/owner gates. SMS explicitly deferred.
