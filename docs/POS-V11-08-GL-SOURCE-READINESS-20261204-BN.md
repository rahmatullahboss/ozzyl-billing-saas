# POS V11-08 — G16 Owner General Ledger Source Readiness (read-only)

**Date:** 2026-12-04 · **base Main:** `a0ffe8ff38429acce1365a8e924837700bc465b1` · **Scope:** implement a no-posting GL source readiness preview on existing owner G16 Finance.

## Canonical architecture reused
- `src/branch/g16-finance-period.ts` already returns authenticated shop/branch scoped, transaction-snapshot, event-date finance categories, payment methods (physical cash vs recorded manual bank/mobile vs internal exchange), historical due boundaries and `g16RecordedOperatingResultTx`.
- `src/branch/g16-recorded-operating-result.ts` already checks original invoice/tax, return/refund, physical stock/COGS, incurred expense and supplier/loss source coverage; its `coverage` can be `INCOMPLETE_UNKNOWN`. `src/retail/ri06-daily-monthly-service.ts` provides separate verified-only gross margins. **These are operational records, not accounting journals.**
- Existing Owner-only `web/retail/G16BranchWorkspace.tsx` Finance section is unchanged in data fetching; append `G16AccountingReadiness` read-only panel to the **same snapshot**. No new API endpoints, DB migrations, app permissions, journal tables, tax writer or checkout UI.
- Source checks derive from pure `shared/accounting-readiness.ts` contract, showing 11 expected original source event types, COGS/recorded operating coverage, reconstructed due and whether the cutoff is actual completed day vs current snapshot. Missing/invalid amounts and missing kinds cannot be replaced with zero.
- Even with all operational sources complete, **GL_NOT_READY is unconditional**: Chart of Accounts/opening balances, immutable double-entry journal, Trial Balance, period close and provider bank settlement are **NOT_IMPLEMENTED or NOT_VERIFIED**. No P&L, cash balance or Balance Sheet is published by this panel.
- Explicit block reasons are displayed in compact responsive Owner UI. Provider settlement is still manual/unverified. Supplier evidence and inventory valuation are not represented as verified journal postings. This is not a new source of truth or an accounting certification.

## QA / release evidence
- `node --import tsx --test tests/accounting-readiness.test.ts`: **6/6 PASS** (complete recorded source remains GL blocked; missing COGS; historical due unknown vs current snapshot; duplicate/forged source; invalid dates, signed correction and sanitized blockers).
- `npx playwright test --config browser-tests/g16-accounting-readiness.config.ts`: **2/2 PASS** on Chromium 390px, complete/incomplete source; explicit GL OFF and unavailable trial balance, no fake net profit, no horizontal page overflow, **0 financial API POSTs**. Synthetic UI harness only, not a live merchant GL proof.
- `npm run typecheck`: PASS. The existing G16 and money writers remain untouched. G16 finance period queries and reconciliation gates are reused rather than rerunning a full PG18 migration/regression battery.
- `npm run mobile:android:sync` PASS (Web/API build, Capacitor assets and portable config). `npm run mobile:android:release:preflight` → `PACKAGE_CONFIG_PASS`. `ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk ./gradlew :app:assembleDebug --offline --no-daemon` → **BUILD SUCCESSFUL**. Android internal QA `com.ozzyl.billing` versionCode **18**, versionName `1.2.15-gl-readiness-qa.20261204`, minSdk24 targetSdk36, `apksigner` v2 **debug** signature PASS. Local QA APK SHA256: `8f8aed891c11dee5b6811dba01c6acd7cfb23526c564bd52bcfc30e87fe33824`. Not installed on a connected device or Production-signed. Browser and native package tests are separate evidence.
- Read-only live catalog `node --import tsx scripts/storefront-live-ledger-readonly.ts` → **SOURCE_LEDGER_MATCH 237/237**, zero pending and zero changed Production rows prior to deployment.

## V11-08 full GL implementation sequence (OPEN, not in this patch)
1. **Canonical COA/period configuration:** shop-tenant scoped user-configurable Chart of Accounts with opening balances and immutable period policy; no hardcoded owner-specific brands. Opening stock/cost, outstanding receivables, supplier AP and bank/cash opening must be source-backed and balanced.
2. **Reconciled source adapter:** map existing immutable canonical invoice/return/refund, payments, COGS movements, supplier GRN/AP, expense incurred/settled, stock revaluation, tax snapshots and cash payout events. Resolve exact effective vs recorded dates, exchanges and historical backfills before defining posting rules.
3. **Exactly-once double entry:** journal header and debit/credit lines with a unique `shop_id/source_kind/source_id/source_revision` identity, all arithmetic exact minor units with no inferred value from unknown COGS; isolated PG18 transaction, RLS, maker/approver and idempotency invariants; signed reversals only, never mutation of posted entries.
4. **Reconciliation proofs:** historical migration of sources with immutable receipt/coverage vs booked trial balance, no unverified provider settlement counted as bank funds; bank fees, outstanding customer debt, supplier credit notes and physical refunds must be distinguished.
5. **Reports and close:** trial balance, General Ledger per account, P&L, Balance Sheet, closing/opening carryforward, adjustments and reopen authorization with month-end cutoff, reproducible snapshot; negative tests for tenant isolation, duplicate replay, partial failure, rounding, dates and unknown cost.
6. **Gradual activation:** limited synthetic and authorized merchant UAT; compare existing reporting with GL and explicitly classify historical unknowns. Only publish complete audited-like statements if actual evidence exists. No automatic tax/VAT/EFD compliance claims.

## Known blockers
- Genuine source-backed account opening and reviewed accounting policy not established.
- Provider-confirmed bKash/Nagad/bank settlement is not installed; current G13 manual matches do not verify provider execution.
- Some historical COGS, due and stock movements have unknown source cost; can be partial/missing. Do not manufacture a balancing entry or pretend unknown=zero.
- This panel has no journal posting, no new payments and no irreversible Production writes. No full GL readiness certification.
