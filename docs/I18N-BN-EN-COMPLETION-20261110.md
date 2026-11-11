# Ozzyl Billing — Bangla / English dual-language status

Updated: 10 November 2026. Source of truth is branch `task/ui-i18n-bn-en-20261110` on top of the reviewed main baseline. **No production release claim.**

## Contract
- One বাংলা / English UI preference, saved in browser and carried across navigations/reloads; no forced logout.
- Translation is presentation-only: keep user-entered merchant, customer, product, memo, address, notes and transaction information unchanged.
- Never change financial calculations, exact integer minor amounts, tenant IDs, permissions, server enum values, idempotency tokens, audit evidence, inventory stock movements or legal validity.
- Localized labels, dates and accessibility text must honor selection; preserve the BDT currency mark (৳).
- Client/server error codes should be translated by stable mapping without rewriting financial API messages or persisting translations into user records.

## Implemented in isolated GitHub task branch
- Central typed BN/EN `web/i18n.tsx` catalog, React provider, local browser persistence and accessible selector.
- Main desktop/mobile navigation, user Account Settings, Landing Page and Guest Login / Signup / Password Reset.
- Customer selector, Customer Management balances, collection/refund history, credit sale / partial payment and delayed delivery checkout, credit/delivery tracking.
- POS billing form: product lookup, scanning, line items, discount fields, payment methods, hold/retry and key validations.
- Owner dashboard, sales chart and reporting KPIs, payment and employee breakdown, bill history and invoice preview main shell.
- Expense overview, categories, period filters, expense creation and partial payment, settlement, correction, void, ledger, and A4/A5 expense voucher.
- POS58/POS80 invoice labels and thermal raster receipt copy; A4/A5 invoice and related refund evidence; due-payment receipt and handover memo document.
- Browser regression: `browser-tests/i18n.spec.ts` verifies English/Bangla switch, guest landing copy, reload persistence, login continuity, 390px mobile viewport and 320px mobile no-overflow/header control bounds.
- Added product catalog primary labels and stock action translations; localized subscription expiry/trial notices and Shop Branding / printer profile editor.
- Added `web/language-layout.css` for responsive picker widths, Bangla/English fonts, long button wrapping, and catalog action layout to address language-dependent UI presentation issues.

## Verified on actual QA task-branch source
- `npm ci --prefer-offline` succeeded.
- `npm run build`: TypeScript + Vite + API build PASS on exact QA branch commit `1ca3ac79d6d8bb5a4d8a0bd8affefbff79d9cf90`.
- `node --import tsx --test tests/i18n.test.ts`: **2/2 PASS**.
- `npx playwright test browser-tests/i18n.spec.ts`: **3/3 PASS** (including 320px viewport no horizontal overflow).
- Not yet run full end-to-end finance/inventory/RLS/restore production certification on the integration candidate. Browser localization smoke does **not** prove every screen is language-complete.
- **Regression blocker discovered**: existing `browser-tests/billing.spec.ts --grep 'mobile viewport keeps cashier billing usable'` failed twice on the task branch. Checkout returns a generic server-error alert and an unresolved retry state; receipt dialog is absent (`.r-total` not found, expected ৳42.50). This must be diagnosed against the equivalent main/local DB baseline before release. The local QA schema preflight, `npm run qa:prepare`, also **FAILS**: migration 028 detects duplicate catalog SKU values and refuses upgrade pending owner-reviewed remediation (`SQLSTATE 23505`). This is a separate reproducible QA database blocker and a plausible cause of the billing API failure; causation not yet proven. Do not delete or remap SKU rows automatically. It is **not** permissible to claim mobile billing E2E PASS. New browser i18n tests 2/2 PASS independently.

## Remaining release blockers
1. Finish remaining Shop Product/Stock & Branding secondary strings (`StoreTools`), Product CSV, labels and hardware UI; Supplier Purchases and Cash Shifts.
2. Refund, partial return and customer intelligence/product intelligence screens, and any embedded secondary warning dialogs.
3. Platform Admin, subscription controls/notices, Account Security, and other `web/retail` components.
4. All frontend/API validation/error-code localization; today some backend response messages remain in Bangla in English UI.
5. Audit hardcoded strings and untranslated chart labels throughout all screen modules; ensure English mode has zero unexpected Bengali UI strings and Bangla mode no English-only descriptive UI.
6. Print copy and headings in every remaining voucher, legacy or non-React PDF/CSV export path; mobile/Capacitor appearance and language.
7. Full browser functional regression for both languages: signup, billing, barcode, customer ledger, partial collection, handover, returns/refunds, print, owner/cashier permissions and tenant isolation. Confirm numbers, dates, customer inputs and money remain consistent.
8. Run established local release gates, encrypted backup + independent restore, conflict-safe main integration and production smoke before any merge/deploy.

## Current repository integration status
- The task branch and latest main have diverged: branch was 51 commits ahead and 11 commits behind at the last comparison. Do not force-merge, overwrite other agents' work, or promote this pre-reconciliation source.
- Existing mobile billing regression fails twice with a server-error and missing receipt, while localization-only browser checks pass.

## Release state
**PARTIAL IMPLEMENTATION IN REVIEW; MOBILE BILLING REGRESSION BLOCKER OPEN; NOT COMPLETE; NOT MERGED INTO MAIN; NOT DEPLOYED.**

## Current branch validation update
- Source branch latest changes included UI layout polish and primary catalog translations; `npm run build` and `tests/i18n.test.ts` **PASS** on `02cc257`; `browser-tests/i18n.spec.ts` **3/3 PASS** on `06a5775` (test-only follow-up).
- Screenshot-specific visual parity remains unverified; no complete production browser billing regression certification. Release blocked.

## Continuation — Cash Shift & Supplier Purchase
- Cash Shift main screen translated (open/close, cash counts, variance, cash in/out, recent shifts, event history); subscription warning and money/date display labels follow selected locale. Cash refunds subform translated with its physical handover confirmation and double-count warning retained.
- Supplier Purchase core screens translated: suppliers, draft order, receiving entry and payable/manual payment controls. Supplier returns, credit notes, advanced refund claims and backend error messages still require complete bilingual audit.
- Verified on translation branch through `4400b407`: TypeScript/Vite/API build PASS; i18n browser tests 3/3 PASS. Extended dictionary unit checks at `69107a80`: 3/3 PASS.
- **Still blocked from integration/deploy**: previous mobile billing receipt E2E failure, QA migration 028 duplicate SKU preflight, divergence with main and untranslated secondary screens. No data deletion or production changes performed.

## 10 November continued implementation — broad surface coverage
- Completed UI-language wiring for Supplier Return, Supplier Credit Notes, manual Supplier Refunds, Product CSV import, Account Security, Product Intelligence, Partial Item Returns, Sales Tax, Printer/Scanner Hardware QA, Barcode/Stock Label settings, Low Stock and Damage, Category/Cost Price management, full-sale refund, whole-memo return, cashier refund permissions, Platform Subscription dashboard, Platform-only shell, Trial & Shop Access Controls, Google OAuth setup and Audit Viewer.
- All changes isolated on `task/ui-i18n-bn-en-20261110`. User data (names, reasons, categories, products, SKUs, legal records) is intentionally not translated. A fixed Bengali glyph specimen remains in synthetic printer QA even in English mode; it is device testing content, not UI text.
- Exact branch up through `58ea6de894377d426a51c8ce3e083eab671ca9fb`: `npm run build` PASS; `node --import tsx --test tests/i18n.test.ts` 3/3 PASS; `npx playwright test browser-tests/i18n.spec.ts` 3/3 PASS. Build reported non-blocking large-chunk warning.
- **Release preflight FAIL remains reproducible** on `npm run qa:prepare`: migration 028 reports duplicate catalog SKU, SQLSTATE 23505. No production data mutation or automatic deduplication attempted.
- The old Mobile Billing receipt E2E failure remains unaddressed and must be reproduced after clean isolated QA database setup; the 3 passing i18n browser tests do not cover authenticated checkout.
- Current `main` and feature branch are diverged (11 main-only commits at last comparison); several shared files have overlapping brand/landing/auth/sidebar changes. Reconcile without overwriting main branding. Full authorization, inventory, refunds, barcode, printing, tenant isolation, migration/backup restore, and production smoke verification required before promotion.
- Not yet certified as *every visible line in every screen* bilingual: secondary frontend components and backend-authored freeform error messages may remain untranslated. Keep this release blocked rather than claiming a false 100% result.

## 10 November — isolated billing regression and conflict-safe integration probe

- Latest isolated QA after additional Catalog UI labels: `OZZYL_RETAIL_BROWSER_QA=i18n npx tsx scripts/verify-retail-qa.ts` **PASS** using a random disposable local PostgreSQL database (dedicated owner/app roles, `127.0.0.1:55492` only). Migration **35 applied / 0 skipped**, rerun **0 applied / 35 skipped**.
- Retail catalog PostgreSQL check **1/1 PASS**. Local QA consistent-snapshot restore verification **PASS**, 28 tables and 22 forced-RLS tables checked (not offsite or production restoration).
- Existing responsive mobile checkout browser acceptance: **1/1 PASS**, including customer identity, mobile payment, exact ৳42.50 invoice and receipt, mobile Dashboard, Report, Bill History, Catalog, Staff, Invoice Design and 320px overflow. Previous "receipt missing" result does not reproduce on a clean disposable database; the later failure was an obsolete test locator for Reports, now corrected.
- Language browser suite **4/4 PASS**. New authenticated E2E switches Bangla → English on a real signed-in mobile QA shop, creates a ৳19.75 bill, reads the translated receipt, checks English mobile navigation and confirms language persists across reload.
- Independent isolated core gate `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts` **PASS**: migration/grants/forced RLS, TypeScript, 8/8 stock guards, 18/18 operations tests and frontend/API builds. Current translation branch also passes `npm run build` and `tests/i18n.test.ts` **3/3**.
- Catalog source UI now additionally localizes units, gross-margin help, tracking ON/OFF, optional stock, product lists, image editor, adjustments, inventory history, printer DPI and paper settings. A small number of non-UI exported legacy strings and backend-authored messages still require audit; the UI is **not** independently certified 100% bilingual.
- Shared **old** local QA database still fails migration 028 due to duplicate SKUs. No owner data was deduplicated/deleted. A fresh isolated database passes; production migration compatibility must be reviewed on a verified snapshot before release.
- Fresh `main` comparison: feature branch ahead **108 commits** and behind **11** at time of probe. Automatic merge in independent temporary worktree reported four content conflicts: `web/LandingPage.tsx`, `web/PlatformOnlyApp.tsx`, `web/SecureAuth.tsx` and `web/main.tsx`. Conflict-sensitive auth/branding integration was not verified, and thus **no merge commit or production deployment occurred**. Probe was aborted and removed; no direct `main` changes.
- Before release: resolve four overlaps while retaining latest SVG brand assets, new login behavior and both BN/EN labels; perform fresh integrated build, complete release regression, secure backup/restore, and production smoke. Do not force-push or auto-dedupe catalog rows.

**Current status: tested translation task branch; isolated checkout and language smoke GREEN; cross-branch integration and full production release gate OPEN.**

## 11 November 2026 — Latest-main merge candidate and RI07 consent

### Safe source integration

- Dedicated `task/ui-i18n-main-sync-20261111` combined the prior reviewed bilingual branch with the latest `main` containing dealer controls, consent, COGS and the full `055` schema.
- Four content conflicts were resolved without removing main's route or authorization paths: `web/CustomerManagement.tsx` preserves MarketingConsentPanel; `web/LandingPage.tsx` retains dealer entry points and bilingual copy; `web/PlatformOnlyApp.tsx` preserves server capability-checked dealer authorization and translation controls; `web/main.tsx` preserves platform/dealer routes and COGS panel.
- Do not treat a translation selector, URL, merchant session or localStorage as dealer authorization. Permission derives only from the latest server capability handshake, scoped to the authenticated principal.
- The existing `ozzyl-consent-bn-v1` official marketing notice stays **verbatim Bangla** in either UI language until a separately approved/versioned English legal notice exists. Translation covers navigation, status, control labels, purpose and safe explanatory text only. No implicit opt-in or automated SMS/Email sending is introduced.

### Executed QA — integration commit snapshot

- `npm run typecheck` PASS and `npm run build` PASS on `7c7d1cdd7cc57acb0a9305a9eed7bb60633c2f94` merged-source snapshot (before the RI07 UI-only follow-up).
- Unit translations `tests/i18n.test.ts` **3/3 PASS**; brand assets **3 PASS, 1 SKIP**.
- Official local-only PostgreSQL migration regression for 51 migrations: **51 applied**, replay **51 skipped**, 51 checksum entries; randomly named QA DB and restricted executor both cleaned up.
- Latest-main isolated browser (51 migrations): `browser-tests/i18n.spec.ts` **4/4 PASS**, `billing.spec.ts` **2/2 PASS**, `expense-live-integration.spec.ts` **1/1 PASS**, `retail-refund-integration.spec.ts` **1/1 PASS**, `customers.spec.ts` **1/1 PASS**.
- Consent standalone browser with `LanguageProvider`: **2/2 PASS**, including 390px layout, English strings, approved Bangla notice unchanged, explicit opt-in, withdrawal and no external-send behavior.
- Isolated PostgreSQL COGS and Consent native modules `tests/ri05-cogs-core.test.ts`, `ri07-consent-core.test.ts`, `ri07-consent-routes.test.ts`: **35/35 PASS** using the 51-migration runner.
- Prior integrated source (35 migrations) passed 6/6 native shards (**343 PASS, 5 SKIP, 0 FAIL**) and 6/6 targeted browser batches (**17/17 PASS**). Those are historical evidence, **not** a substitute for the latest-main release gate.
- New UI-only marketing-consent follow-up verified by TypeScript and isolated browser; full post-follow-up production release matrix not yet rerun.

### Unfinished release criteria (not falsely marked complete)

- The dealer-administration submodules, some newly added public/legal pages, and backend-generated dynamic error messages still require complete BN/EN coverage audit. Do not call every surface fully translated.
- Current-main full native (115 file suite) and complete browser (49 spec files) acceptance, production-copy migration preflight, authorized deploy and live smoke are separate release steps.
- Older shared local QA database still has duplicate SKU collision for migration 028; do **not** auto-deduplicate owner data. The fresh isolated 51-migration test passed. Real database migration requires an approved, read-only preflight and safe remediation.
- Do **not** auto-merge a stale ref or deploy merely because a focused browser smoke passed. Check main/head divergence, code review and branch protection immediately before promotion.

**Status:** translated and main-integrated candidate, with reviewed focused QA. Production deploy: **not performed**.

## 11 November — Public Dealer / About / Security UI bilingual expansion and PR

- Newly localized all visible landing Dealer program sections: desktop/mobile header and footer, 8 benefits, 5 process steps, 7 FAQs, eligibility, dealer vs Ozzyl duties, hypothetical 50% commission and non-guarantee, SEO titles/descriptions. Canonical SVG wordmark replaces legacy "O" brand.
- Dealer application, contact and legal routes still fail closed. The paused routes and not-found page are localized in BN/EN. `DEALER_APPLICATION_ENABLED`, `DEALER_LEGAL_PUBLISHED`, `DEALER_CONTACT_VERIFIED` remain false; neither a live form nor private dealer access is enabled.
- Informational About and Security pages plus shared public info layout are bilingual; ordinary POS invoice is still explicitly not an NBR-approved VAT/EFD receipt. The Draft legal policy UI clearly states that no English legal translation has been approved; binding legal content is not translated or published.
- Desktop and 390px/320px mobile language pickers preserve selection; Dealer route and meta robots privacy gates were independently tested.
- `node --import tsx --test tests/dealer-public-pages.test.ts tests/i18n.test.ts` **9/9 PASS**. Updated existing source-string tests to assert both catalog languages and business policy rather than old hardcoded Bengali literals.
- `node --import tsx scripts/qa-a00-ri57-batch.mjs browser 17 1` from latest 51-migration isolated QA: **6/6 PASS**, including new Dealer/paused-route and About/Security EN layout checks, authenticated POS English invoice/receipt and language persistence; disposable database and restricted executor cleaned.
- `npm run build`, `npm run typecheck` PASS. Fresh-build `node scripts/check-billing-dark-contrast.mjs` **17/17 PASS**. Brand asset unit tests **3 PASS / 1 SKIP**.
- Merged latest `main` documentation-only dark-mode evidence without conflicts, then submitted [Draft PR #15](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/15). PR is a review candidate; no production deployment.
- Remaining: some separately owned Dealer Admin and future live application/legal UI not fully localized; full new-main native/browser release matrix and real backup/production migration preflight are not certified. No auto-merge, real payments or catalog SKU deletion.

## 11 November — Dealer Admin extended translation (continued)

- Localized Dealer Admin read-only overview, statuses, denied-session states, dealer/application lists, filters, paging, detail records, territorial grants, private-contract read restrictions, and the Operations cards. Translated protected-action dialogs (PDF hash confirmation, user UUID, reason, retry/idempotency and safe-closure messaging) without changing API payloads, permissions, gates, or finance effects.
- Paired dictionary entries added to `web/i18n.tsx`; English values contain no Bangla glyphs. Existing typed helper uses the chosen locale for metric numbers and timestamps. Human-entered dealer names and private contract data remain untouched.
- Commit `75167ec5fa118ead84660ad1ebb9dbb10a323237`: `npm run typecheck` PASS, `npm run build` PASS. `tests/dealer-cp57-mounted-default-off.test.ts`, `tests/cp82-dealer-public-portal.test.ts`, `tests/i18n.test.ts` **11/11 PASS**. `tests/dealer-public-pages.test.ts` and `tests/i18n.test.ts` **10/10 PASS**.
- Same source SHA `75167ec5`: isolated PostgreSQL/browser `billing.spec.ts` **2/2 PASS** and `i18n.spec.ts` **6/6 PASS**, with disposable QA database and restricted executor cleaned. Dark Billing Counter contrast **17/17 PASS**.
- Latest `main` updates only invoice-maker/Capacitor handoff documentation and README were integrated without conflicts; sync merge `54a292b`. No live deploy and no Android application implementation.
- Still not certified fully bilingual: nested Dealer Admin finance/settlement panels, server-authored freeform error messages, and unapproved legal documents require separate coverage and review. Historical isolated 51-migration QA evidence is not sufficient for production migration authorization. Full current-main regression and release approvals remain open.

## 11 November — nested Commission Preview / latest-main CP88 sync

- Extended the nested `CommissionEligibilityPreviewPanel` with 47 paired BN/EN keys, preserving all read and mutation gating, payloads, idempotent retry and exact-money/half-paisa values. Warnings explicitly say that net readiness, preview and 50% provisional values are **not** independently verified receipts, earned commissions or payout.
- Commit `3cdb119`: scoped `npm run typecheck`, `npm run build` PASS; `tests/dealer-cp66-commission-preview.test.ts` + `tests/i18n.test.ts` **9/9 PASS**. Added independent dictionary guard for commission preview, **10/10 PASS** at `cb6f731`.
- Synced the then-latest `main` containing new CP88 backup/restore QA and dark-overlay CSS without conflicts; merge `c454a8b`. Integration `npm run typecheck`, build, and billing dark contrast 17/17 PASS.
- On `c454a8b`, isolated 51-migration Browser language suite failed 1/6 on first run (landing heading not found), then **6/6 PASS** on rerun. Billing 1/2 on first run because the cashier invite form was not found before the 45s timeout, then **2/2 PASS** on rerun. These intermittent failures must remain documented as stability findings, NOT erased by reruns.
- No changes to production databases, financial state or production deployment. Nested manual finance/evidence, SaaS refund/settlement and backend freeform errors remain untranslated in places; complete main suite and production-copy migration checks remain open.

## 11 November — manual Finance & evidence, Android native scanner compatibility

- `ManualFinanceAttestationPanel.tsx`: 33 paired BN/EN labels and warnings covering independent third-party finance review, exact amount/hash/reference, owner-approved gate, unresolved requestKey retries and explicit **not collected, not commission, not payout** wording. No permission or finance code changed.
- `ManualEvidenceAdminPanel.tsx`: 57 paired BN/EN keys for payment claim intake, two-admin independent evidence review, status labels, exact reference/amount, statement SHA-256 and blocked collection/renewal/payout warnings. Replaced hardcoded visible text without changing request payload or claim validation.
- Focused `tests/dealer-cp63-manual-evidence.test.ts`, `tests/dealer-cp64-finance-attestation.test.ts` and `tests/i18n.test.ts`: **18/18 PASS** including new explicit no-funds and separation-of-duties localization assertions.
- Latest `main` brought Android/Capacitor native API bridge, camera batch scanning, label PDF sharing and native report CSV export. Three UI merge conflicts were reconciled preserving **both** the Android native dispatch functions and the typed BN/EN UI. Added in-component `activeScanShopId` reference to ensure pending native scanner responses are rejected on shop change.
- `npm ci` after the native Capacitor dependency lock update; TypeScript and frontend/API build **PASS**. Native API + Finance + translations **23/23 PASS** at integration SHA `0193f8c`; dark Billing Counter contrast **17/17 PASS**. Scoped isolated PostgreSQL 51-migration browser language **6/6 PASS** and billing **2/2 PASS** at `0193f8c`; database and limited executor dropped after each batch.
- Additional `main` CP88 local-only restore guard changes were integrated without conflict at merge `f6b4ef1`, with no change to live data or release mode.
- No Android emulator or physical printer QA claimed from the web/native unit tests. Complete latest-main production-copy preflight, 115+ Native tests and the full Browser suite remain **not certified**; automatic PR merge/deployment is still blocked.

## 11 November — CP67 clearing + CP68 owner receipts

- Localized `ManualClearingCandidatePanel.tsx`: 32 paired BN/EN labels including independent role separation, approved masked account, immutable exact amount/reference, SHA-256 only, future-timestamp guard, and non-payable/non-PSP warnings. No money or authorization code changed.
- Localized `ManualSaasReceiptPanel.tsx`: 27 paired labels covering owner certificate requirements, manually certified receipt status, explicit absence of automatic entitlement/commission/payout, immutable provider amounts and independent Finance operator check.
- Added dictionary assertions in `tests/i18n.test.ts`; focused CP67, CP68 and translation tests **18/18 PASS**.
- Latest main's dark UI spacing fixes integrated without conflict at `0677452d7b5be8e93cd44e1a402959f512158ff3`; TypeScript and full frontend/API build PASS, dark contrast 17/17 PASS.
- At same exact SHA `0677452d` isolated 51-migration Language Browser **6/6 PASS**, Billing Browser **2/2 PASS**; disposable QA PostgreSQL database and restricted executor removed.
- No real clearing, posting, entitlement activation, commission or payout executed; PR #15 remains a Draft. Full native/browser and data-specific production backup/migration gates still open.

## 11 November — CP69 SaaS Refund & CP70 paid entitlement

- `ManualSaasRefundPanel.tsx`: 37 BN/EN keys for independent internal refund/chargeback records and net reconciliation. Explicitly no PSP refund dispatch, POS refund, subscription change, dealer earnings or payout.
- `SaasEntitlementPanel.tsx`: 52 BN/EN keys for owner-approved paid period, unrefunded receipt requirements, refund-review-only queue, cursor pagination, immutable source data and no automatic cancellation of subscriber access.
- All requests, status enumerations, idempotency request keys, exact monetary math and server permission gates remain unchanged. Translation-only modifications to those panels.
- Added targeted key assertions; `tests/dealer-cp69-saas-refund.test.ts`, `tests/dealer-cp70-entitlement.test.ts` and `tests/i18n.test.ts` **24/24 PASS** at source SHA `099e019a8ba30164a2e0b42f8a4aa447956a1ed0`.
- Same SHA: TypeScript, frontend/API build, billing dark contrast **17/17 PASS**; isolated PostgreSQL Browser language **6/6 PASS** and billing **2/2 PASS**, with disposable QA DB and executor cleaned.
- At verification, PR branch contains latest `main` (`behind_by=0`), still a Draft; no production deployment or main-branch merge. Full release matrix, remaining settlement/review panels and freeform backend errors have not been certified.

## 11 November — CP76 Settlement Evidence Intake + CP77 Independent Review

- `SaasSettlementEvidencePanel.tsx`: 39 paired BN/EN keys for independently held PDF/CSV statement evidence, browser-only SHA-256, approved private custody reference, UNVERIFIED metadata matching and no payment/entitlement/commission/payout side effects.
- `SaasEvidenceIndependentReviewPanel.tsx`: 36 paired BN/EN keys for independent HOLD/REJECT/REVOKE decisions, terminal outcome warnings, paginated review queue and unverified evidence. Canonical action enum values unchanged.
- Added `tests/i18n.test.ts` regression asserting that English UI contains no Bengali glyphs and neither the CP76 match nor CP77 review is represented as bank verification.
- Scoped `tests/dealer-cp76-evidence-intake.test.ts`, `tests/dealer-cp77-independent-evidence-review.test.ts` and `tests/i18n.test.ts` **24/24 PASS** at SHA `218875c623c016c4fc552b1cfeec3e386718df0f`; TypeScript + frontend/API build PASS.
- At same SHA, 51-migration disposable PostgreSQL Browser language **6/6 PASS**, Billing **2/2 PASS**; QA database and restricted executor removed. Dark Billing contrast **17/17 PASS**.
- Latest `main` was an ancestor at comparison (`behind_by=0`), though subsequent concurrent commits may require a new sync. No release, main merge or production write. Further SaaS proof request, provider-risk, settlement/readiness panels and server-authored freeform errors are outside this focused completion.
