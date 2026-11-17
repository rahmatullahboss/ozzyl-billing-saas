# AGENT MUS-FIN — A00 implementation and QA handoff (2026-11-17)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Isolated branch:** `task/mus-g11-finance-interoperability-20261117`
**Published A00 base:** `integration/a00-non-electronics-final-20261116`, source SHA `6315759ce8dfbaa4beace2ba23cf9ba13302f40a`
**Exact implementation + test SHA:** `eeab6013786fa814e6d9d519f6f34f6034f69776`
**Status:** PARTIAL P0 IMPLEMENTATION; PG18 / INTEGRATED FINANCE QA HOLD. **NO main merge, no deploy, no live SQL, no flag activation.**

## Changes staged in the isolated branch

- `src/commerce/mus-g11-coupon-canonical-lines.ts` (NEW): generates exact bounded coupon eligibility line evidence from canonical expanded **product** identities and authoritatively priced invoice lines; refuses inconsistent totals/negative/fractional/unsafe money before posting.
- `src/app.ts` (A00-owned shared file, **candidate integration patch only**): passes server-expanded bundle components to existing G11 product/category/season quote authority instead of using buyer-supplied bundle placeholder line positions; permits bundle + coupon, retains existing manual/loyalty exclusivity. Existing invoice, stock, payment, idempotency and coupon ledger transaction are reused. A00 must own reconciliation and approval of this shared route edit.
- `src/commerce/mus03-bundle-expansion.ts`: rejects component allocations that do not reconcile to exact original bundle total or divide into exact integer-priced posted components. No implicit loss of poisha in coupon or invoice totals.
- `src/commerce/held-cart-repository.ts` and `src/commerce/held-cart-contract.ts`: G12 hold restore fetches current shop-scoped selected-unit version, reports `UNIT_VERSION_CHANGED` when stale. Restore continues to be advisory, `postingAllowed:false`. The final checkout must still lock/re-authorize/reprice stock, unit, permissions, coupon and customer from the server.
- `tests/mus-g11-finance-interoperability.test.ts` and `tests/mus-g11-held-cart-requote.test.ts`: targeted exact-money, multi-unit, product-line targeting, bundle, stale/cart revision and cross-shop checks.

## QA actually executed on implementation SHA eeab6013

| Command / scope | PASS | FAIL | SKIP | Notes |
| --- | ---: | ---: | ---: | --- |
| New MUS-G11 + G12 tests, existing MUS-03 and selected-unit hold tests | 16 | 0 | 0 | `node --import tsx --test ...` |
| G11 coupon quote, eligibility and loyalty pure tests | 38 | 0 | 0 | Original G11 helpers reused |
| G11 checkout contract, eligibility pure, billing discount, refunds, return guards, money, MUS-02A, G12 retention, G10 immutable snapshot | 69 | 0 | 2 | Existing real PG fixture skipped by test harness; 0 new PG assertions |
| Isolated browser MUS-02B unit, HID scanner, historical receipt | 2 | 0 | 0 | `npx playwright test -c browser-tests/mus02b.config.ts` |
| Isolated browser G11 coupon Owner/Cashier, customer, stale draft, thermal/A4 receipt | 5 | 0 | 0 | `npx playwright test -c browser-tests/g11-coupon-ux.config.ts` |
| `npm run typecheck` | PASS | 0 | 0 | TypeScript |
| `npm run build` | PASS | 0 | 0 | Vite + Fastify bundle |
| `npx cap sync android` | PASS | 0 | 0 | Shared Web assets synced locally only |
| `ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk ./gradlew :app:testDebugUnitTest --offline --no-daemon` | 23 | 0 | 0 | 8 JUnit XML suites; existing scanner/native Android unit tests, **not** emulator/hardware UAT |
| `npm run mobile:android:release:preflight` after sync | PASS | 0 | 0 | Package config only, **not** native/device certification |

**Real PG18 execution restriction:** `G11_COUPON065_LOCAL_ONLY=YES G11_COUPON065_EXPECTED_SHA=eeab6013... node --import tsx scripts/g11-coupon065-disposable-pg18.mjs` exited with an environmental safety assertion **before any PG18 test or container started**: `assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS)`. The present environment supplies a CI marker. This protection was **not** bypassed, cleared or masked. The failed attempt is an **environment/permission-blocked runner**, not a passing or failing finance assertion; no combined real PG18 acceptance is claimed.

## P0 acceptance NOT complete

1. Independently run real disposable PostgreSQL 18 (not CI/GitHub Actions), using the **exact reviewed combined A00 tree** and reviewed migrations: forward/replay, `ozzyl_app` least privilege + FORCE RLS, subscriber/member revocation, shop-switch, cross-shop product, concurrent stock races, sales retry and idempotent coupon consumption.
2. Assert actual Fastify checkout + PG invoice + payment + stock + coupon ledger for Piece/Box/Carton/Strip/KG; wholesale selected unit and mixed bundle with ALL/PRODUCT/CATEGORY/PRODUCT_OR_CATEGORY + season; row-level total and original historical receipt.
3. Finance parity: exact integer coupon/tax/due, affected commission, no duplicate loyalty credit/points on retries, full REFUND and eligible tracked partial-return per-line reward/coupon reversal. **Current tracked-order coupon combinations remain fail-closed**; this task has not implemented/proven all partial-return reward allocation, so do not promote them. Do not infer customer reward refunds or restore coupon usage on nonterminal partial returns.
4. Recovered G12 carts: fresh posting-authority checks on actual server transaction for coupon rule/price/stock/permission/version changes; browser restored quote is advisory only.
5. Run exact integrated source authenticated Web/Capacitor Android end-to-end smoke on changed unit/promotion/receipt paths, plus real Android/emulator hardware checks at an appropriate release gate.
6. Review shared `src/app.ts` patch and reconcile in A00 alone. At the time of inspection, the separate `ozzyl-a00-commerce-combined-source-20261117` local worktree held unresolved conflicts in `src/app.ts`, `src/migration-manifest.ts`, checkout UI and other modules. This agent **did not** edit or resolve that shared worktree.

**No G10 exchange writer, RI physical-cost writer, numbered migration, live financial data, feature flags or main branch were modified.** Existing published A00 source, coupon/loyalty repositories and G12 drafts were reused. This isolated branch is for A00 review; it is **NOT** an authorization to merge/deploy or claim production compatibility.
