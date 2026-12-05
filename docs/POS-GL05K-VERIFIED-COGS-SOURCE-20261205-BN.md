# GL-05K — Source-verified Original COGS (read-only, no posting)

**Date:** 2026-12-05. **Repository:** `rahmatullahboss/ozzyl-billing-saas`.
**Branch:** `task/gl05k-verified-cogs-source-20261205`.
**Base Main:** `178d9ce4` (GL04H already complete). GL04I contemporaneously owns SQL268; **GL05K reserves no SQL migration** and does not touch GL04I's dirty PG harness, original-owner-source routes or app bootstrap.

## Implemented

- `src/retail/gl-cogs-source-admission.ts` introduces a bounded, strictly shop-scoped, read-only canonical Original COGS source scan. It reuses the existing RI06 `verifiedOriginalSoldBase` physical-quantity conversion and `originalCogsSourceProofSql` purchase-receipt/approved-opening evidence predicate.
- One invoice per request; POSTED immediate sale only, no tracked-order, refund, return, partial return, corrected or negative payment. Every original line must be a tracked physical product, completely handed over, with exact sold base units, no unknown cost and no foreign product/movement references. Each stock movement must align physically and its independently captured asset delta must equal its original cost. Unknown or mismatched evidence blocks the entire invoice rather than counting unverifiable cost as zero. 100 line and 500 stock event caps fail closed, exact string/BigInt poisha prevents float or overflow.
- Owner-only GET `/api/shops/:shopId/accounting/cogs-source/:invoiceId` uses existing signed Owner role/subscription authorization, REPEATABLE READ read-only tenant transaction, no-store and 12/min limit. It makes **no SQL migrations, financial writes or alterations to operational sales/stock**.
- Reused Owner Fiscal Calendar surface adds an Invoice UUID source check, responsive 390px layout and accessible blocked/verified source status. It permanently labels `invoiceJournalConfirmed=false`, `inventoryLedgerReconciled=false`, `returnsCovered=false` and `canPostJournal=false`. **An eligible physical cost is not a posted/settled or certified accounting figure.**
- Separate read-only coordination guard `scripts/gl-agent-coordination-preflight.mjs --enforce`: inspects accounting worktrees' uncommitted file overlaps, Main ancestry and migration reservations before integration. No locks or other-agent termination; manually rerun after `git fetch origin main` and before merge/deploy. The previous collision with GL04I in `tests/gl-chart-pg.integration.test.ts` was resolved by removing GL05K changes to that shared harness and moving native cost-source acceptance to a separate file.

## Verified acceptance
- Unit source/unknown/foreign-product/discount-free event/overflow/quantity path **9/9 PASS**.
- Native isolated PostgreSQL 18 test `tests/gl-cogs-source-pg.integration.test.ts` **1/1 PASS**: verified original opening cost and separately original PO→GRN→PURCHASE movement→valuation source; invalid original acquisition amount drops eligibility; FORCE RLS different shop rejects visibility; app read-only transaction. No merchant data.
- Existing PostgreSQL GL252–267 and migrator regression **6/6 PASS** before moving new GL05K checks to a noncompeting file.
- Mobile Chromium fiscal/report/calendar **5/5 PASS**, includes COGS check, blocked response, cross-shop isolation and no horizontal scroll.
- TypeScript **PASS**. **No actual COGS postings** or automatic source writer; no claimed full P&L or Profit.

## Production release (verified)
- Source **`da774ae71f46a518cd6f5b3462cbf87a15515016`** merged nonforce into Main, including concurrent GL04I SQL268 at `201abeea`. No GL05K migration or competing SQL268. Worktree preflight PASS, zero overlapping dirty paths, all previously reserved migrations retained.
- Docker `ozzyl-billing:gl05k-cogs-da774ae7-20261205` image exact source SHA, healthy. Image-only deployment from prior `ozzyl-billing:gl04i-owner-201abeea-20261205` PASS. PostgreSQL container unchanged, existing migrations **254/254**, checksum ledger match, 40 previous Compose overlays present, only app image changed, verified paired recovery evidence, Storefront public read parity and anonymous Owner COGS endpoint HTTP 401 PASS. Previous image retained.
- Guarded release scripts: `scripts/gl05k-cogs-source-image-only-release.mjs`, `ops/releases/gl05k-cogs-da774ae7.image.yml`; active Compose override `/data/pos/ozzyl-gl05k-cogs-da774ae7-release.yml`. No app migration executed or financial transactions modified by release.
- Android debug **v37** (`1.2.34-cogs-source-readonly-qa.20261205`): Vite, Capacitor sync, portable settings, package preflight and offline Gradle `assembleDebug` PASS. APK SHA256 `45d4dfa90ab2e0544ecfc1e745670b6b3f3e80e4dfb71dd0ed1d05c7c804549e`. This does **not** certify actual device install, physical printer or production-signed distribution.
- Source valuation status remains **source evidence only**; invoice journal source linkage, current Inventory Asset balance and Return/COGS posting are explicitly not verified. A successful source check never means full P&L has been completed.
