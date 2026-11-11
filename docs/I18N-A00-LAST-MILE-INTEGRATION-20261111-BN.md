# Ozzyl Billing — A00 Localization Last Mile, Source Integration & QA

**Date:** 2026-11-11 (Asia/Dhaka)
**Baseline:** GitHub `main@6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df`.
**Exact tested runtime source SHA:** `a6e7948c13ce45645c2d14c54ec293264eb5e390`.
**Integration branch:** `integration/a00-i18n-last-mile-20261111`.

## Reused existing source, no duplicate framework

- Non-force merged `task/i18n-dealer-error-safe-20261111` into the main-based branch. This localizes fail-closed CP75 proof-request errors and CP78 risk signals, review state and provider-adapter statuses without changing API enums.
- Non-force merged `task/ui-dark-i18n-combined-qa-20261111`. This contributes Chromium localization/responsive QA only; existing production React/theme CSS remains authoritative.
- Reviewed and fixed 6 missing `providerRisk.*` translation dictionary entries discovered when combined source TypeScript initially failed. These were `reviewPending`, `reviewHeld`, `reviewRejected`, `reviewRevoked`, `reviewUnknown`, and `adapterNotConfigured`.
- Updated CP77 independent review user-facing state, success notice, metadata flags and fail-closed error display using existing `useLanguage` and `t()`. Persisted `review_status` and posted action enums, evidence references, finance amounts, authorization and immutable audit paths remain unchanged. Added locale tests for these labels.

## Fresh exact-source evidence

| Gate | Result |
| --- | --- |
| `npm ci --ignore-scripts --no-audit --no-fund` | PASS |
| `npm run typecheck` | PASS after missing-key fix |
| `npm run build` | PASS (existing bundle size warnings remain) |
| `node --import tsx --test tests/i18n.test.ts tests/dealer-cp77-independent-evidence-review.test.ts tests/dealer-cp78-provider-risk.test.ts` | **25/25 PASS**, 0 FAIL/SKIP |
| `node --import tsx scripts/qa-a00-ri57-batch.mjs migrations` | **51/51** migrations applied, **51/51** replay skipped, **51** checksums PASS on disposable PG18 |
| `node --import tsx scripts/qa-a00-ri57-batch.mjs native 40 10` | **61/61 PASS** |
| `node --import tsx scripts/qa-a00-ri57-batch.mjs native 50 10` | **44/44 PASS** |
| `npx tsx scripts/verify-ui-i18n-qa.ts` | 1 Playwright case PASS; **96/96** BN/EN/light/dark loaded page combinations at 1024/320px, no document overflow |
| `OZZYL_UI_QA_WIDTHS=1366,390 npx tsx scripts/verify-ui-i18n-qa.ts` | 1 Playwright case PASS; **96/96** at 1366/390px, no document overflow |
| `OZZYL_UI_QA_SUITE=i18n npx tsx scripts/verify-ui-i18n-qa.ts` | **6/6 PASS** |
| `OZZYL_UI_QA_SUITE=billing npx tsx scripts/verify-ui-i18n-qa.ts` | **2/2 PASS** |
| `OZZYL_UI_QA_SUITE=print npx tsx scripts/verify-ui-i18n-qa.ts` | **2/2 PASS** (virtual raster, not real paper) |
| `OZZYL_UI_QA_SUITE=allpages npx tsx scripts/verify-ui-i18n-qa.ts` | **1/1 PASS** (overflow; contrast warnings separately tracked) |
| `npm run mobile:android:sync` | PASS |
| `npm run mobile:android:qa` | PASS (emulator; not physical hardware) |
| `npm run mobile:android:qa:fastify` | **2/2 PASS** with 2 isolated shops, 3 QA invoices, cashier/tenant denial, no production changes |

The focused 25 tests overlap with the 44-case Native shard; do **not** add them to 105/105 as independent unique cases. The 2 responsive Playwright cases each enumerate 96 loaded combinations, not 192 separate Playwright tests. All QA scripts used disposable PostgreSQL and cleaned their test databases.

## Open inventory and release HOLD

- **Other Dealer Admin panels** still show raw `e.message` in several error paths, including `SaasEntitlementPanel`, `SaasRefundReviewCasePanel`, `ManualFinanceAttestationPanel`, `SaasSettlementEvidencePanel`, `ManualEvidenceAdminPanel`, `ManualSaasRefundPanel`, `SaasEvidenceIndependentReviewPanel` (resolved in this change), `CommissionEligibilityPreviewPanel` and `DealerAdminDashboard`. Coordinate typed error-code mapping with their module owners; do not suppress a duplicate-post/unknown-outcome retry safety warning.
- **CP77/CP78** status labels are now localized in this integration. No server enum, provider auth or money movement is localized or enabled.
- **Print contrast:** existing Dark All-pages scanner reports **17 candidate contrast warnings** on Branding white sample-paper text (approximately 4.48:1 in the prior UI handoff). A passing overflow/layout test is not a WCAG or real receipt/label approval. Print/Invoice owner must evaluate actual output deliberately, not apply a global CSS override.
- **Current broader source coverage:** 128 Native test files and **55** Browser spec files (new UI matrix adds a spec). The **entire 128/55 serial matrix was not run here**; only the named focused subsets above have fresh evidence. Keep PASS/FAIL/SKIP separate.
- Legal notices and official Bangla marketing consent remain unchanged; no binding English legal copy without approval. Standalone Invoice Maker translation and real Android thermal hardware tests are owned separately.
- **Production release is HOLD:** no production Docker restart, PostgreSQL migration, R2 backup mutation, financial/provider/Dealer activation, live payouts, signed APK/AAB or printer certification was performed. Future runtime release requires A00 independently reviewed exact-source gates, fresh encrypted DB + private-media R2 backup and independent restore, migration ledger/readiness/role probes, rollback and post-release smoke.

## A00 next handoff

1. Continue per-component untranslated/error-code audit without altering API or financial semantics.
2. Complete remaining full 128/55 local PG18 Native/Browser regression when a coordinated QA slot is available; record current source SHA and coverage.
3. Review Print Studio contrast warnings and any approved legal translation with their owners.
4. Keep source integration (GitHub main) distinct from production deployment approval and Android store release.
