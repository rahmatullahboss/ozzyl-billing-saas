# GL-05BK — Supplier AP Owner Mapping Readiness and Fiscal QA Repair

**Date:** 2026-12-10. Branch: `task/gl05bk-fiscal-qa-and-owner-readiness-20261210`.
**Scope:** Web mapping readiness and previously stale local Chromium fiscal mocks. No PostgreSQL migration or journal writer.

## Implementation

- `web/retail/GLPaymentMapping.tsx`: Owner sees a saved-account configuration readiness count. Requires distinct current active account identity/revision with correct account class for **Inventory Asset**, **Supplier AP Liability**, **Recorded Cash Clearing** and, when SQL299 candidate capability is present, **Supplier Refund Receivable (Asset)**, **Return Loss (Expense)**, **Return Gain (Revenue)**. An unsaved UI draft does not count as configured.
- Missing/stale slots are listed in Bengali. UI clearly distinguishes mapped *configuration* from source-linked receipts, independently verified external bank settlement, approved Return Gain/Loss accounting policy, and actual financial journal admission. Even 6/6 configured is never labeled financially ready; **Journal Posting OFF**. No bank inference and no automatic chart/mapping/balance creation.
- `browser-tests/gl-fiscal.spec.ts` fixed two **outdated mock responses** to supply the current strict `purchaseReceiptApSourceScope`, `supplierSettlementSourceReview` and Return/Refund/COGS source-evidence fields. The `GL05Q` assertion now checks the real newer UI phrase, `COGS Reversal Journal Receipt Matched: NO`. The production validators were **not changed** or weakened.
- Browser tests verify saved vs unsaved readiness, mapping revisions, mobile (390px) and cross-shop remount. No runtime backend API or schema changes.

## Executed pcare local QA

- `OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare NODE_ENV=test npx playwright test --config browser-tests/gl-fiscal.config.ts`: **9/9 PASS** (previously 7/9). Includes GL05BJ read-only bank-gap display and the two repaired GL05P/GL05Q strict-contract tests.
- `OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare NODE_ENV=test npx playwright test --config browser-tests/gl-chart.config.ts`: **14/14 PASS**, including new Owner mapping configuration readiness count and supplier adjustment mapping fixture.
- `npm run build`: TypeScript, Web/Vite and API/esbuild **PASS**.
- `git diff --check` **PASS**. No GitHub Actions/CI used.
- Image `ozzyl-billing:gl05bk-owner-mapping-readiness-20261210` is app-only; inherited from GL05BJ SQL300 image. Release overlay must modify only `app.image`. Safety checks in `scripts/gl05bk-live-app-release.mjs` preserve PostgreSQL 18 migration **286**, existing Compose/environment settings, receipt/audit/source counts, database FORCE RLS, and absence of app financial writer grants; includes rollback.

## Financial boundary

This is a **configuration readiness screen**, not a Production finance posting authorization. Actual live supplier receipt/payment/return and independent bank evidence were absent in the last live bounded read-only audit. Do not create synthetic Production transactions or automatically choose a chart account. Owner must configure account policy and evidence, then real merchant AP GL and bank payout need independent verification before posting can be approved.

**Production verified:** GL05BK app-only image Healthy, canonical schema 286 untouched and 91 previous Compose overlays/env retained, Owner endpoints anonymous-denied, source/journal/mapping rows unchanged. See [GL05BK Production Release Receipt](POS-GL05BK-PRODUCTION-RELEASE-20261210-BN.md). Financial posting **NO_GO**.
