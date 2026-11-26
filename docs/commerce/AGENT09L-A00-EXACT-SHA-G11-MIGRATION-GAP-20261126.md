# Agent 09L — A00 exact-SHA G11 rerun and migration admission gap

**Date:** 2026-11-26 (Bangladesh)
**Tested A00 application integration SHA:** `005b9e16ab17ae34946c086d095d519479102acb`
**Previously integrated G11 implementation:** `5c12c60178af8a3397c2da3364f291144085d9d7`
**QA scope:** Disposable PostgreSQL 18 and authenticated synthetic Fastify accounts on localhost, no SMS/provider activity. Do not mistake this G11 result for an independent complete Version 1 certification.

## What was actually rerun on the exact integrated source

- G11/MUS/campaign/loyalty pure focused suite: **60 PASS / 0 FAIL / 1 opt-in SKIP**. The isolated PostgreSQL dependency was subsequently tested separately.
- Fresh disposable PostgreSQL 18: original **87 canonical migrations** plus **3 QA-only G11 candidate SQL** and test-only restricted coupon writer + auth session/control roles. `A00_REAL_HTTP_DISPOSABLE_SCHEMA_PASS`.
- Verified email registration + real password/cookie login, authenticated real Fastify server + PostgreSQL, real canonical invoice/payment/stock writers: **27/27 PASS** (`AGENT09L_REAL_HTTP_PG18_FULL_PASS`). Includes two-shop scope, concurrent points redemption, expiry, membership, wholesale snapshot, coupon/product bundle, multi-unit BOX + points, exact replay, terminal refund discount compensation and stock/points conservation.
- Coupon eligibility actual PG18, immutable activation, seasonal/product/category scope, restricted FORCE RLS: **9/9 PASS**.
- Owner dashboard two-shop aggregate exact customer balances: **3/3 PASS**.
- Existing Agent 6 proposed migration-lineage and immutable-forward-manifest tests: **9/9 PASS**.

The first acceptance establishes **QA-only 87+3** behavior. An additional isolated compatibility run staged Agent 6's exact `87 original + 134 proposed` SQL via `scripts/agent6-final-migration-package.mjs` and the canonical `src/migrate.ts` into PostgreSQL 18: **221/221 migrations applied**. Only after that, the three unchanged core G11 source SQL candidates were transactionally applied to the **disposable** schema (not inserted into `schema_migrations`). All three applied without namespace/table conflict. Actual readback: **16 G11 tables / 16 FORCE RLS**, migration ledger remains exactly **221 entries**.

Against this combined **221+3 QA-only** database, the same source's actual authenticated Fastify acceptance independently ran **27/27 PASS**, including real canonical bills, payments, stock, discounts, coupon scope, rewards, expiry/void/refund compensation and cross-shop isolation. The explicit QA alternate target is `G11_AGENT09L_REAL_HTTP_QA=YES G11_AGENT09L_221_QA=YES NODE_ENV=test node --import tsx scripts/qa-agent09l-real-http-pg18.ts`, hardcoded to isolated `127.0.0.1:55586/g11qa`. This is **not** a valid command against an existing or production database; first provision the reviewed disposable staged schema, synthetic roles and Mailpit. The test-only expiry fixture uses a local disposable superuser only to age synthetic immutable data after normal posting; all application bill/payment/stock operations still use restricted roles. Execution log: `docs/commerce/evidence/g11-agent09l-a00-221plus3-pg18-http-20261126.jsonl`.

These tests demonstrate **source compatibility, not admission**. The three new G11 candidates are still missing from the **actual** 221 forward manifest; no numbers, checksums or migration ledger identities have been reserved or approved, and the test-only untracked SQL must not be reproduced as a live cutover. No production DB or live container was touched.

## Newly detected release-critical gap in the 221 proposal

The installed `src/migration-manifest.ts` source registers 87 migrations, including `065_g11_coupon_financial_ledger.sql`. The Agent 6 separate `AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json` contains 134 proposed follow-on entries (total 221). **None** of the following mandatory existing G11 sources occurs in either the registered source or the 134-entry proposal:

1. `sql/candidates/agent09l_rewards_unreserved.sql` (loyalty points/expiry/reversal/membership)
2. `sql/candidates/agent09l_pricing_unreserved.sql` (tier/wholesale pricing and invoice snapshots; depends on #1)
3. `sql/candidates/g11_coupon_eligibility_unreserved.sql` (product/category/season coupon scope; depends on original 065)

These three are explicitly reviewed, SHA-256-pinned QA candidates, **not** admitted production migrations. A 221-entry schema application alone does **not** prove these G11 application endpoints have their required database tables. Independently of SMS, this is a core operational schema dependency.

The three additional G11 marketing/provider sources are likewise outside the 221 proposal: `agent09m_g11_marketing_campaigns.sql`, `agent09m_g11_verified_marketing_m4.sql`, and `agent09m_g11_campaign_completion_m5.sql`. Their optional external provider integrations must remain disabled; owner has explicitly deferred SMS. Their presence/absence must not falsely count as positive delivery or imply provider activation.

## New source-controlled fail-closed evidence

`scripts/g11-forward-admission-gap.mjs` is **read-only**: validates pinned hashes of six candidate SQL files, original coupon ledger 065, duplicates, order and inclusion in the existing Agent 6 forward manifest. It never connects to a database, assigns numbers, edits SQL or grants privileges.

On exact `005b9e16` source, command:

```sh
node scripts/g11-forward-admission-gap.mjs
```

Expected evidence: `G11_CORE_FORWARD_ADMISSION_GAP_HOLD` and exit **2**, with three missing mandatory core paths and the optional marketing sources separately reported. Even synthetic correctly ordered inclusion produces only `G11_CORE_SOURCES_PRESENT_ADMISSION_REVIEW_HOLD` — **not** an admission approval.

```sh
node --test tests/g11-forward-admission-gap.test.mjs
```

Result: **6/6 PASS**, no skips. Tests include actual 221 gap, six pinned candidate hashes, deliberate nonzero preflight, reversed G11 dependency order, correct synthetic ordering still on HOLD, missing 065 and duplicate source identity.

## Required coordination, without unauthorized admission

**Agent 6:** Review G11 as a separate proposed **additive** migration packet alongside the 221 G16/finance/electronics proposal; account for all installed histories, new collision-free reserved forward IDs, G11 dependency order, checksum integrity, coupon restricted writer and rollback/replay. Do not edit the 87 historical entries or silently change the existing 134-entry proposal. Confirm marketing/provider scope independently and keep SMS deferred.

**A00:** Treat existing 221 source coverage and G11 87+3 QA acceptance as **two distinct gates**. Reconcile and integrate the numbered G11 extension only when Agent 6 delivers the reviewed admission packet and owner authorization. Exercise actual G11 user flows on the exact **new fully staged** schema before any flag or deployment change. Track the already reported G16 partial-return / nonstock COGS salvage blocker separately.

**Independent QA (Agent 5):** Independently retest the frozen eventual A00 SHA with all proposed numbered migrations, authenticated sessions and two-shop invoice/stock/payment/refund/RLS invariants. Previous 27/27 is author-side integrated-source confirmation, not a final independent release signoff.

**Holds retained:** G11 feature flags and all outbound SMS/provider workflows OFF; no production deployment, SQL admission, historical checksum rewrite, unreviewed role grant or live backup/restore. The G16 paid partial-return 409 and original persisted COGS salvage provenance proof remain unresolved outside this G11-only patch.
