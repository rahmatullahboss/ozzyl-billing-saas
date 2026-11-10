# CP80 — POSNEXT-first Dealer Forward-only Integration Candidate

**Date:** 10 November 2026 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Integration branch:** `integration/cp80-dealer-forward-only-on-posnext-20261110`  
**Exact tested implementation SHA:** `e99f7c6aabb9101b81d6bef2fdad7dc4d226fd66`  
**Pinned POSNEXT base:** `52a31637ff9aed4b4974c60ca84c8d6ada86f81d`  
**Synced current main safety commit:** `b561e69d564882a9cbc6ba2c9977357813edade9` (the update affected the Cash Refund Executor release gate, not schema).  
**Original Dealer evidence source:** `task/dealer-cp79-migration-namespace-restore-rehearsal-20261110` @ `42aa7e61e1778aea7f5172ad49c5e5adf4a8c891`.

**Verdict:** **Schema-only staged integration QA PASS; PRODUCTION NO-GO**. Nothing was merged into `main`, applied to production PostgreSQL, deployed to web/API, connected to bKash/bank or authorized for Dealer earnings/payouts.

## Problem solved (staged, not final release)

CP79 proved POSNEXT `main` and standalone Dealer branch assigned incompatible migrations to `032–039`. Silently merging manifests would cause a checksum/namespace mismatch and possibly corrupt finance controls. CP80 therefore starts **from the authoritative POSNEXT main** and preserves all **35 historical POSNEXT files through 039** with exact original SHA-256 content. It appends **14 byte-identical Dealer SQL sources**, *forward-only*, numbered **040–053**. This creates a **49-file canonical candidate**.

### Immutable source-to-candidate map

| Previously isolated Dealer source | POSNEXT-first candidate |
|---|---|
| `032_dealer_control_plane.sql` | `040_dealer_control_plane.sql` |
| `033_manual_subscription_evidence.sql` | `041_manual_subscription_evidence.sql` |
| `034_manual_saas_finance_attestations.sql` | `042_manual_saas_finance_attestations.sql` |
| `035_manual_saas_subscription_allocation_candidates.sql` | `043_manual_saas_subscription_allocation_candidates.sql` |
| `036_dealer_commission_eligibility_previews.sql` | `044_dealer_commission_eligibility_previews.sql` |
| `037_manual_saas_settlement_clearing_candidates.sql` | `045_manual_saas_settlement_clearing_candidates.sql` |
| `038_owner_certified_manual_saas_receipts.sql` | `046_owner_certified_manual_saas_receipts.sql` |
| `039_owner_certified_manual_saas_refunds.sql` | `047_owner_certified_manual_saas_refunds.sql` |
| `040_owner_approved_saas_entitlements.sql` | `048_owner_approved_saas_entitlements.sql` |
| `041_saas_refund_review_case_intake.sql` | `049_saas_refund_review_case_intake.sql` |
| `042_saas_settlement_proof_requests.sql` | `050_saas_settlement_proof_requests.sql` |
| `043_saas_settlement_evidence_intake.sql` | `051_saas_settlement_evidence_intake.sql` |
| `044_saas_settlement_evidence_independent_review.sql` | `052_saas_settlement_evidence_independent_review.sql` |
| `045_saas_provider_auth_risk_readiness.sql` | `053_saas_provider_auth_risk_readiness.sql` |

**SQL content is unchanged** when copied; only candidate filenames/manifest positions differ. Runtime database objects retain their original Dealer names. No original POSNEXT 032–039 migration or checksum was overwritten.

## Code and safety controls

- `src/migration-manifest.ts`: POSNEXT 001–039 plus Dealer 040–053; imported CP79 `migrationNumber`, `findMigrationNamespaceCollisions`, `assertMigrationNamespaceCompatible` helpers.
- `src/migrate.ts`: reject incompatible numeric/filename migration history before baselining or any new DDL. Old standalone Dealer-only recorded 032–045 cannot be silently relabelled to POSNEXT.
- `tests/cp80-forward-only-migrations.test.ts`: six source/ordering/old-Dealer-namespace tests, plus existing POSNEXT migration, history and RLS source tests.
- `scripts/cp80-combined-migration-pg18-qa.mjs`: **explicit local-only** exact-SHA PG18 Docker harness. Requires already available two pinned local Git commit objects, checks every original POSNEXT SQL SHA-256 and each of 14 exact Dealer copied SQL SHA-256. Refuses CI, NODE_ENV=production, dotenv, dirty checkout, stale SHA. Only random-credential disposable Docker, random 127.0.0.1 port, no external provider or production DB connection. Docker container removed on exit.
- Synced latest `main` Cash Refund Executor release-gate files **into this integration branch only**, without merging to `main`.

## Actual PostgreSQL 18 migration and restore evidence — 13/13 PASS

All checks executed on exact SHA `e99f7c6aabb9101b81d6bef2fdad7dc4d226fd66`.

1. **Existing POSNEXT `039`** simulation: 35 original, checksum-verified migrations + synthetic canary → real `pg_dump` → `pg_restore` into another disposable DB. Run **actual `src/migrate.ts`** → exactly **14 Dealer migrations applied**; 35 pre-existing skipped.
2. Second real migrator run: **0 applied, 49 skipped**. The original first 35 ledger filenames/checksums remain unchanged.
3. App role on upgraded DB can SELECT original POSNEXT `purchase_receipts` and Dealer `dealers`; cannot UPDATE Dealer private evidence or DELETE immutable review actions.
4. `stock_movements` and `purchase_receipts`: RLS and **FORCE RLS** remain enabled, `ozzyl_app` cannot bypass RLS.
5. Real `pg_dump → pg_restore` **after upgrade**: all 49 migration records, synthetic canary rows and structural fingerprints preserved.
6. Structural comparison: **fresh 49 SQL migration schema = restored POSNEXT 039 + 14** for table/view inventory, columns/defaults, RLS policies, user triggers and table privileges.
7. **Historical 27-applied POSNEXT `031`** simulation (important because an earlier separate read-only production audit reported 27 then; it does not establish today's production ledger): actual migrator applies **22** (eight POSNEXT 032–039 + fourteen Dealer 040–053), skips **27**. Exact previous ledger/canary preserved; schema parity and separate `pg_dump/pg_restore` PASS.
8. **Old Dealer-only 032–045 ledger:** actual migrator fails closed with `MIGRATION_NAMESPACE_CONFLICT` before applying new schema; canary and original ledger unchanged.
9. Restored combined PostgreSQL preserves POSNEXT supplier AP read and Dealer source read while app-role INSERT on the owner-only settlement certificate remains denied.

**Runner final status:** `CP80_COMBINED_PG18_STAGED_PASS`; **13/13 named checks PASS**; 35 original + 14 appended = 49; historical alternate path 27+22=49; both restore paths PASS; production money, bank verification and earning posting all false.

## Other exact-SHA QA

| Suite | Result |
|---|---|
| CP80 + existing POSNEXT migration/manifest tests | **13/13 PASS** |
| Current main Cash Refund Executor release-gate tests | **5/5 PASS** |
| POS purchase quantity, stock service engine, returns, money and supplier paid-return **database-independent** tests | **100/100 PASS** |
| TypeScript `npm run typecheck` | **PASS** |
| Vite frontend + Fastify API `npm run build` | **PASS** (existing nonfatal chunk warning) |
| Disposable Docker PG18 QA container after run | **ABSENT** |
| Live production database, production roles, flags or external providers | **NOT ACCESSED / NOT MODIFIED** |

### Known additional test failure — NOT silently reported as PASS

One intentionally broader mixed test invocation included `tests/stock.test.ts`, which connects to the repository's **default local development PostgreSQL** and performs new synthetic Shop/API registration. In that local environment, a tracked-stock product API insertion produced an internal PostgreSQL error / HTTP **500 instead of 201**. The combined run therefore finished **100 PASS, 1 FAIL**. Follow-up ran only the **100 database-independent unit tests**, with **100 PASS / 0 FAIL**. The failing local DB-backed stock test has **not** been certified against the freshly staged 49-migration schema with the matching local Mailpit test transport. Its underlying environment/schema mismatch is unresolved and remains a release blocker, not a successful end-to-end claim. No production DB was contacted.

## Remaining work and required handoff to A00

1. **Schema integration only.** CP80 does NOT bring CP63–78 Dealer Fastify routes, Admin/Dealer React UI, feature gates, signed territory/contract user flows, service modules and browser tests onto the main-based application. A00/CP81 must integrate those files with current POSNET/RI02/RI03 runtime, reconcile source interfaces, and certify real Fastify login, strict auth, Shop/Dealer isolation and UI end-to-end. CP80's newly present tables must not be interpreted as an active Dealer subsystem.
2. The **staged 040–053 filename assignments are only valid against the pinned POSNEXT lineage ending 039**. Future upstream migration 040+ or other agents' forward-only work may collide; at actual integration/GO, re-fetch current `main`, reconcile the complete manifest and exact checksums before choosing final numbers. Never overwrite historic `039` nor relabel already-applied Dealer-only history.
3. If a real database has historical standalone Dealer 032–045 records, **direct auto-upgrade is deliberately prohibited**. It needs a separate independently reviewed schema/data consolidation, authority and ledger lineage migration strategy. CP80's POSNEXT-first path alone does not solve that adoption case.
4. **Production copy restore and privacy**: disposable synthetic data/canary is not a masked production-backup+private R2 object restore. Must obtain approved encrypted production-copy restore, verify Shop/Dealer finance RLS, stocks, returns, cash drawer and billing data, then exercise rollback/failback.
5. **Provider authenticity is still false.** CP78 bank/bKash Merchant status remains NOT_CONFIGURED. No source-verified money, earned 50% Dealer liability, commission reversals, payout, merchant suspension or refund final decision was authorized.
6. Independent release gate: complete failing stock API test in isolated matching DB, POSNEXT 039 and current RI02/RI03 Full QA, A00 legal/privacy and human-reviewed UAT, Finance approver policy, exact SHA GO, and approved production change window.

**Final CP80 decision: staged forward-only combined PostgreSQL migration candidate COMPLETE; app integration / full production certification OPEN; RELEASE NO-GO.**
