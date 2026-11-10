# A00 CP84 — Dealer + RI-02/03 + RI-05/07 Combined Release-Candidate QA
Date: 2026-11-10 (Asia/Dhaka)
Repository: `rahmatullahboss/ozzyl-billing-saas`

**Decision: DEVELOPMENT INTEGRATION QA ACCEPTED, PRODUCTION GO = NO.**
Source tested (no later application code modifications): `8153f5de14043995121fad93703011000e7a9aa9`
Integration branch: `integration/a00-ri05-ri07-dealer-055-20261110`.

## Integration scope
- Canonical POSNEXT `001–039`: **35 existing SQL migrations untouched**.
- Dealer Program `040–053`: **14 forward-only migrations**, default-OFF runtime writes and all protection checks preserved.
- RI-07 Marketing Consent: **054_marketing_consent_events.sql**, explicit Owner-recorded affirmative opt-in, per-customer/shop/channel/purpose consent events, revocation, immutable history, tenant FORCE RLS, no actual marketing sender.
- RI-05 COGS: **055_cogs_evidence_sidecar.sql**, exact-money valuation with verified opening/purchase cost, immutable sale-time evidence, inspected physically returned stock cost recovery, UNKNOWN on unverified past cost, append-only/forgery protections. Nonblocking stock posting, no false net-profit or automatic bank/cash/expense postings.
- Existing RI-02/RI-03 Owner analytics and customer/product UI, current Label PDF, platform routing, latest teal branding/PWA and barcode cross-session guard preserved.
- After latest branding merge the social-preview spec expected the obsolete v1 image. A00 updated that spec to canonical `/images/ozzyl-billing-social-v2.png?v=1` with valid optimized image-size bounds. Browser batch 35–39 reran PASS on final source. **No production screenshot nor app-runtime branding was reverted.**

## Exact-source A00 regression
| Gate | Result |
|---|---|
| 51 SQL clean apply | **51 applied**, 0 FAIL |
| Manifest replay & SHA-256 | 0 applied, **51 skipped**, 51 checksums |
| Native (discovered) | **114 distinct files, 529 PASS, 0 FAIL, 9 gated SKIP** |
| Browser (discovered) | **48 distinct specs, 84 PASS, 0 FAIL, 2 intentional isolated-component SKIP** |
| RI-02 standalone Chrome 390px | **1/1 PASS** |
| RI-07 standalone Chrome 390px | **1/1 PASS** |
| Brand assets | **3 PASS, 1 Android-only SKIP**, verified favicon/PWA/social dimensions |
| TypeScript | PASS |
| Fastify + Vite release build | PASS (nonblocking Vite chunk-size advisory) |
| Batch DB + restricted executor cleanup | **15/15 native and 10/10 browser PASS** |

The 9 native skips are optional environment-gated QA, and two regular browser skips are separate Vite component harnesses which independently passed. Do not count these as production hardware acceptance.

## CP84 adversarial/staged PG18 tests
`CP84_COMBINED_RI57_PG18_STAGED_PASS`, **17 PASS, zero FAIL** on disposable loopback-only PostgreSQL 18, with fresh random QA credentials:
- Forward upgrade from canonical 35-migration `039` history to 51, complete replay and checksum ledger preservation.
- Independent 27-migration historical `031` upgrade to 51, fresh schema parity and restore/replay.
- Rejects incompatible historic Dealer 032–045 ledger without mutating canary data.
- Actual Fastify authenticated Dealer two-principal access, revoked user denial, cross-dealer isolation, and default-OFF finance/write controls.
- Actual Owner/Cashier/two-Shop Product and Customer Intelligence read-only isolation.
- New Consent/COGS 4/4 table FORCE RLS, append-only grants and no forged cost/consent rewrite.
- No provider-authenticated funds, earnings payout, or live money movement; Dealer activation remains OFF.

## Actual encrypted production backup (isolated restore)
Fresh encrypted backup `ozzyl-billing-2026-11-10T10-37-07.738Z-bac3da28.pgc.gcm`, independently restored to disposable PostgreSQL:
- Restore-copy preflight PASS against current 51-SQL source.
- Historical **20 fingerprints preserved**, **7 finance zero-difference integrity checks**, **12 historical invoices**.
- **23 existing FORCE RLS** and **4 new Consent/COGS FORCE RLS**, app-role least privilege & two-tenant probes PASS.
- **productionDatabaseMutated=false**. This run is database-only, **private media bytes not recertified**.

## Current live facts (read-only)
- Production PostgreSQL currently has **35 applied migration entries**, last `039_supplier_paid_return_receivables.sql`; new Dealer/RI `040–055` not applied.
- Official GitHub merchant/physical hardware UAT Issue **#11 remains OPEN** as verified 2026-11-10; no claim of real POS58/POS80 cutter, 38mm QR/Code128 label, scanner and physical cash drawer witness.
- The integrated branch is not production. `main` and live DB must remain unchanged until release-governance and operator UAT gates are resolved.

## Gate to next action
- Verify latest GitHub main again just before any merge.
- Require authenticated Owner/Cashier public-browser smoke, real physical hardware witness, signed restore/rollback window, and explicit release approval for applying dealer 040–053 plus consent/cost 054–055.
- Recheck no other agents are modifying the same migration namespace; no rewriting previously applied SQL.
- Keep Dealer finance disabled until independently authenticated provider funds/commission evidence is accepted.
- A00 owns integration, bugfix, security verification and final release; other Agents own only feature implementation.

**This document and JSON evidence are for the exact tested source; the documentation-only commit that adds them is not a claim of a separate production deploy.**
