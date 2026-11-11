# Ozzyl Billing — Combined UI/UX + BN/EN Localization Chromium QA Handoff

Date: 11 November 2026  
Accountable UI agent: UI/UX & Dark Mode. **A00 retains main integration and production release authority.**

## Canonical references
- Base remote main on this branch: `6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df`.
- Translation Draft PR #15 is **merged**, not pending; previous integration blocker is resolved.
- Previous isolated task branch `task/ui-dark-responsive-final-20261111` (SHA `91c947ec47ea0f3d1a498380c51bf39e9e44c9c7`) is behind current main and must **not** be merged as-is.
- Replacement combined-language task branch: `task/ui-dark-i18n-combined-qa-20261111`.
- Exact tested source/QA commit before documentation and cosmetic log adjustment: `9dfadbf40f634eb9fb9afd6ddaf49e59d855b5e3`.
- Exact code commit after runner log-only cleanup: `1dd344dca006204015d72e71fe046ce8627c5fd1`.
- Existing UI implementation is reused: `web/main.tsx`, `web/BillingWorkspace.tsx`, `web/MobileAppNavigation.tsx`, `web/retail/theme-tokens.css`, `web/retail/dark-*.css`, `web/retail/spacing-detail-polish.css`, `web/i18n.tsx`, `web/LanguageSwitcher.tsx`, `web/language-layout.css`.
- **No production React/CSS/business-logic file changed on this branch.** This is source-backed test-only acceptance.

## Changed files
1. `browser-tests/zzzz-ui-i18n-responsive.spec.ts`: authenticates a synthetic owner and tests fully rendered pages, not lazy-loading placeholders. Covers **12 routes × 4 viewport widths (1366/1024/390/320) × 2 themes (dark/light) × 2 languages (bn/en) = 192 loaded-page combinations**. Measures document overflow, content-ready markers, customer and supplier heading inset, mobile nav position and translated Billing label, and visible white receipt sample paper. Creates screenshots under `test-results/`, not tracked visual evidence.
2. `scripts/verify-ui-i18n-qa.ts`: isolated, disposable PostgreSQL 18/migrations runner with secure localhost owner/app role checks, independent random QA DB, free ports, cleanup in `finally`, and suites `responsive`, `i18n`, `allpages`, `modal`, `billing`, `print`, `pos`, `customers`, `discount`, `scanner`, `spacing`.
3. This documentation.

## Fresh local Chromium evidence
Local checkout: `/data/pos/ozzyl-billing-dark-qa-20261111`, exact `9dfadbf40...` source tested; no production network writes or shared QA DB migration.

| Command | Evidence |
| --- | --- |
| `npm ci --no-audit --no-fund` | PASS |
| `npm run typecheck` | PASS |
| `npx tsx scripts/verify-ui-i18n-qa.ts` | 1/1 Playwright test PASS, **96 loaded pages** at 1024/320; 0 document overflow |
| `OZZYL_UI_QA_WIDTHS=1366,390 npx tsx scripts/verify-ui-i18n-qa.ts` | 1/1 Playwright test PASS, **96 loaded pages** at 1366/390; 0 document overflow |
| `OZZYL_UI_QA_SUITE=i18n npx tsx scripts/verify-ui-i18n-qa.ts` | 6/6 PASS; public switch/persistence, 320px landing, authenticated English billing/receipt, dealer public and About/Security |
| `OZZYL_UI_QA_SUITE=billing npx tsx scripts/verify-ui-i18n-qa.ts` | 2/2 PASS; owner/cashier billing, reports and mobile cashier |
| `OZZYL_UI_QA_SUITE=print npx tsx scripts/verify-ui-i18n-qa.ts` | 2/2 PASS; thermal POS58/POS80 raster and print designs |
| `OZZYL_UI_QA_SUITE=allpages npx tsx scripts/verify-ui-i18n-qa.ts` | 1/1 PASS; 15 owner routes dark desktop/mobile plus original light parity |

**TOTAL 13/13 fresh browser test cases PASS** across six isolated runs (2 matrix cases + 6 localization + 2 billing + 2 print + 1 allpages), and **192/192 bilingual theme/viewport page combinations PASS**. Every suite applied the current 51 migrations inside its own throwaway database and dropped it afterward.

A first bilingual matrix run initially failed due to **test-only `addInitScript` resetting the selected theme and language on every navigation**. It was corrected at `9dfadbf40...`; both complete 96-page reruns PASSED. No application source or persisted data changed to conceal the error.

## Visual acceptance and known limitations
- 320px English/BN mobile screenshots reviewed; Billing compact page and bottom nav, Customers and Supplier content visibly fit. All validated views had **0 document-level horizontal overflow**; Customer Intelligence and Purchase heading inset >=12px. White print-preview paper remained `rgb(255,255,255)` in both languages/themes.
- Existing all-page contrast scanner prints 17 candidate warnings on Branding white sample paper, each ~4.48:1 for `rgb(119,119,119)` text over white. Its test PASS enforces no overflow; **it does not certify every text contrast**. This is **print-template ownership**, not a safe place for global dark CSS overrides. Request coordinated review from Print/Invoice owner without changing physical receipt template blindly.
- English coverage in other platform/dealer/admin/legal areas is Translation Agent scope and not certified 100% by this UI visual matrix. Do not activate legal or disabled public dealer routes.
- Physical Android device, Bluetooth/USB printers, real scanner/camera, full WCAG manual audit, Android keyboard/safe-area IME, signed APK/AAB and Play release were **not** certified. Web code is shared with bundled Capacitor, but a Web deploy does not OTA-update the installed APK.
- No redundant production CSS refactor was needed: prior spacing & dark fixes are in main already. Existing logic and receipt/label rendering were not altered.

## A00 integration contract
- Review the **two test-only additions** on this branch against the exact current main SHA. The old UI QA branch is historical and diverged; never force merge or duplicate its tests.
- Verify `main` plus any local unpublished commits; integrate non-force **only through A00** after review. Run TypeScript, build, and the responsive/i18n/print/billing suites on the exact integrated SHA.
- No DB schema, backend, financial, translation-dictionary, print-style or Android-native changes on this branch. **No production deployment, schema migration, backup mutation or Android APK release is requested by QA-only integration.**
- If any localization or shared CSS later changes, rerun the complete 192-page bilingual matrix plus physical-device checks for a native release.
