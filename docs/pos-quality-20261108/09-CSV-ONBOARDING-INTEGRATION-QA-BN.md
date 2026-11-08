# Ozzyl Billing — CSV Product Import + Guided Onboarding QA (8 November 2026)

**Current status:** SOURCE INTEGRATION QA PASS on combined fullscreen billing/brand source (`a373c9452938b10158a507968f210f06a0f701e2`, merged latest observed `main` = `fce7afd856077d5b011a10c2606046c130cbc61d`). **NOT automatically live.** Code/QA task branch has not yet been deployed.

## Product scope
- Existing Product Management page, Owner only: download UTF-8 CSV sample; parse quoted commas, escaped quotes, BOM and decimal BDT safely; preview max 250 products (max 180 kB), errors by row; server authoritative validation; one atomic import transaction; return stable generated internal barcode.
- Columns `name,sku,unit_price,track_stock,initial_stock,cost_price,category`; cost is Owner only, prices stored in integer poisha, category must already exist; existing product names/SKUs never overwritten by importer.
- New server API `POST /api/shops/:shopId/products/import` requires authenticated active OWNER, current active subscription, explicit shop ID + transaction-local RLS, server-side role recheck with row lock, idempotency key and content hash, atomic audit + INITIAL stock movement + idempotency result.
- Same request/key retries replay original response without duplicate stock/audit. Different payload/key conflict 409. Duplicate name or SKU blocks all rows; cashier/other shop forbidden. Shop-scoped product list supports Owner-only up to 500 while cashier/checkout remains capped at 200.
- Dashboard shows onboarding facts from read-only Owner-only API `GET /api/shops/:shopId/onboarding` based on real shop receipt address/phone, at least one active catalog product, active cashier, and any recorded invoice. Printer step explicitly manual and cannot be marked PASS by visiting UI. No new dashboard data cache or storage of customer PII.
- No new SQL migration, invoice/payment/tax/financial mutation, dealer subscription, offline or warehouse features.

## QA evidence (pre-integration branch)
- `node --import tsx --test tests/catalog-import-csv.test.ts` — **7 PASS** for BOM, quoted/multiline CSV, exact prices, categories, duplicate name/SKU, malformed input, formula and size guards.
- `npx tsx scripts/verify-retail-qa.ts` — disposable local PostgreSQL 18 with migration twice, backend **163 PASS / 0 FAIL / 4 environment-gated SKIP**; RLS, tenant, atomic import, idempotency and concurrency, rollback, 250-row batch, owner/cashier list bounds and cost privacy. Local synthetic snapshot restore 28 tables / 22 FORCE RLS PASS. **NOT production backup**.
- `OZZYL_RETAIL_BROWSER_QA=product npx tsx scripts/verify-retail-qa.ts` — 2 Chrome PASS: CSV preview + import + generated barcode/stock + invalid-file refusal + onboarding; existing branded receipt/catalog regression.
- `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=1..16 OZZYL_E2E_END_BATCH=... npx tsx scripts/verify-pos-isolated-release.ts` — 8 isolated invocations, two batches per invocation, **16/16 batch PASS, 32 spec files PASS**, each against newly randomized disposable PostgreSQL with role grant/RLS preflight. All 32 were run against pre-merge source before reconciling new fullscreen billing code.
- `npm run build` — TypeScript + Vite + API PASS on task source. Extra split CSV importer ~10.56 kB lazy-loaded only when requested. Main checkout chunk ~502 kB, not proven p95 speed gain.

## Integrated latest-main candidate QA
- Existing fullscreen-billing/branding commits from `fce7afd` merged normally into CSV branch, no source conflict, retained latest checkout UI.
- First run of `OZZYL_RETAIL_BROWSER_QA=product npx tsx scripts/verify-retail-qa.ts` exposed outdated sidebar assumption in *new CSV browser test*; updated it to use the canonical `exitBillingForNavigation` helper; rerun **2/2 Chrome PASS**.
- On combined SHA `a373c9452938b10158a507968f210f06a0f701e2`: `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts` **PASS** (QA grants/10 RLS, TypeScript, stock 7/7, ops 18/18, Vite/API build).
- `npx tsx scripts/verify-retail-qa.ts` **163 PASS / 0 FAIL / 4 environment-gated SKIP**; local synthetic snapshot restore 28 tables/22 forced RLS PASS.
- Eight sequential command invocations with `POS_RELEASE_STAGE=browser` and `OZZYL_E2E_START_BATCH` /`OZZYL_E2E_END_BATCH` set to (1-2), (3-4), (5-6), (7-8), (9-10), (11-12), (13-14), (15-16): **16/16 batches PASS, 32 spec files PASS** against disposable PostgreSQL; every invocation performs permission/schema preflight. No GitHub Actions or CI.
- `npm audit --omit=dev --audit-level=high` — **0 vulnerabilities**.
- Generated screenshots from Chrome tests are local artifacts only, never committed.

## Release boundaries
- Recheck GitHub `main` immediately before merge/deploy; do not overwrite other owners' fullscreen checkout/UI work.
- Before any live update: encrypted offsite PostgreSQL+media R2 backup and independently restored candidate-source production-copy with tenant RLS, finance and role checks; validated rollback image; production operator smoke; postdeploy backup/restore. No physical printer/scanner success or genuine merchant account UAT can be claimed without evidence.
- Media object bytes remained empty in prior production backup samples: a zero-object media PASS does not certify a nonempty media restore. Daily logical backup not PITR.
- Fresh complete release evidence and SHA required in follow-up report. Keep visual screenshot fixtures, node_modules symlink and other agents' local uncommitted changes unstaged.
