# Ozzyl Billing — A00 Final Integration QA & Owner Handoff (2026-11-14)

**Scope:** code-review source only, not a production release certificate. **Latest tested runtime/source SHA:** `0f6ede3723efa8de2479158d710949659938a312` on `integration/a00-feature-followup-review-20261114`. Original G20 operator A00 source `92ce2539626fcca596b761c3defd4221152a73d0` remains unchanged and PR #30 DRAFT/HOLD.

## Fresh exact-tree combined QA

- Six independently generated disposable PostgreSQL 18 databases, one for each complete `*.test.ts` shard; all created and dropped by the existing canonical `scripts/verify-retail-qa.ts` runner.
- Each shard applied the exact **67** registered migrations, replayed with zero new migrations, and passed the existing local 31-table / 25-FORCE-RLS snapshot comparisons. Those snapshots explicitly do NOT certify production ACL restores, private R2 bytes or production archive recovery.
- Shard 1: **149 PASS, 0 FAIL, 3 SKIP** (152).
- Shard 2: **138 PASS, 0 FAIL, 2 SKIP** (140).
- Shard 3: **121 PASS, 0 FAIL, 3 SKIP** (124).
- Shard 4: **187 PASS, 0 FAIL, 1 SKIP** (188).
- Shard 5: **164 PASS, 0 FAIL, 3 SKIP** (167).
- Shard 6: **170 PASS, 0 FAIL, 4 SKIP** (174).
- **Combined 945 / 929 PASS / 0 FAIL / 16 SKIP**.
- The combined source also passed TypeScript, production React/Vite and Fastify build, 21 latest G20/CP88/Smart Pack operator tests. Earlier on the same Smart Pack schema/runtime, separate disposable PG18 synthetic `62 → 67` historical 065-then-080 reconciliation passed (5 forward SQL, 0 replay), plus authenticated two-shop Fastify/PG18 stock/void/permission checks passed.
- 16 skips are conditional feature-specific tests, NOT blanket certification. Some separately gated security, live role/ACL, actual physical printer/device and independent R2 tests are outside this local test scope.
- Historical full six-shard result 934 / 919 PASS / 15 SKIP refers to **older A00 66-file source**; it must not be substituted for this 67-file integrated result.

## Source integration inventory

- Original PR #30: `92ce253...`, production recovery operator code reviewed but actual fresh encrypted DB+private-media R2 paired restore and cron cutover **NOT executed**.
- Smart Pack/Loose Selling 081: current PR #32 changes merged without force into this isolated review branch, including removal of redundant backup-operator wrappers, reusing one A00 G20 operator contract; feature default OFF, no production SQL.
- Marketing M3/M4 PR #31, Warranty PR #24 and Dealer PR #14 are already ancestral source to A00; not pending cherry-picks. Their separate production activation gates remain OFF/unapproved.
- Storefront/Courier PR #26 and Pathao refinement PR #27 remain **divergent implementation**, NOT merged. Exploratory clean branch merge was aborted after conflicts in `scripts/verify-android-real-fastify.mjs`, `src/app.ts`, `src/migration-manifest.ts`, `tests/a00-ri03-pg-integration.test.ts`, `tests/g11-campaign-preview-pg.test.ts`. Old courier SQL proposes `067_storefront_courier.sql`, `068_storefront_custom_domains.sql`, `069_merchant_pathao_courier.sql`, `070_courier_environment_evidence.sql`, while canonical 067 is Warranty, 068/069 are Inventory and 080+081 already belong to Barcode/Smart Pack. Never force merge or silently substitute historical filenames.

## Work ownership / next steps

**A00 (integration/finishing):** one owner for main merge and production release decision; inspect agent patches and source changes; reserve numbered SQL centrally; reconcile shared `src/app.ts`, `src/migration-manifest.ts`, web routing and security invariants; run only applicable exact-SHA QA; repair integration regressions and report acceptance evidence. No live DB migrations or Docker deployment before recovery and ACL gates.

**Agent Courier (big implementation):** use latest reviewed 67-file branch as baseline. Extract only missing merchant Steadfast/Pathao/custom-domain functionality from old #26/#27 into own scoped branch, reuse existing 066 storefront/COD/tracked-order writers, move new *unapplied* courier candidate SQL into A00-approved forward-only namespace after 081 with any other reserved future 070/079 candidates reconciled; preserve immutable 001–081 checksums and current 065-then-080 live lineage. Strict per-shop encrypted credentials, host verification, provider webhook/signatures, no finance mutation from external courier status, async idempotency/uncertain response, shop isolation, browser+Android parity and disposable PG18 QA. Do NOT run provider production credentials or live booking.

**Agent 13 (privileged operations, not software rewrite):** execute the existing reviewed G20 operator workflow only from a genuinely authorized clean non-CI checkout. The original `92ce253` contract is 62→66. Produce a fresh encrypted R2 DB+WebP media pair with independent GET/decrypt restore and measured RPO/RTO, SQL history/effective ACL/RLS/Finance/media proof and correct single cron source; no guard weakening or CI unsetting. Later 67-source forward-plan/recovery certification must be separately approved by A00. Keep live application data unchanged.

**Agent 12 / Auth security owner:** finish effective-role and session DELETE grant positive/negative proof against actual approved production-equivalent authority, signed off separately; do not apply unreviewed Auth migrations or enable gated G10/G12. Ensure generic `ozzyl_app` cannot perform privileged auth/finance writes.

## Final release gates

1. Fresh source-matched production encrypted DB + private-media R2 backup and **independent real restore** with immutable ledger, actual RLS/ACL, money/stock/tenant parity and authentic WebP bytes.
2. Safe G20 non-CI cutover + genuine PostgreSQL COMMIT-ACK socket fault/idempotency + achieved RPO/RTO + approved app-only failback.
3. Auth ACL release signoff and real session/security/tenant adversarial acceptance.
4. Courier/new migration source integration and combined exact-SHA QA (if included in release); physical scanner/label/Android printer merchant UAT before hardware claims.
5. Final A00 release GO before any production SQL, new Docker app image, feature flags, external payment/marketing/courier providers or payouts. Otherwise **HOLD**.

**As of this document:** code review PASS; production recovery **HOLD**. No live production database, R2, cron, live provider or Docker writes performed for this report.
