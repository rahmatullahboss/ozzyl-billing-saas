# POS V11-10 — Owner Fiscal Calendar Settings (configuration only)

**Date:** 2026-12-04 · **Base Main:** `a2a66072e12431faf5a5b89abf5aa20031bd3665` · **Migration:** additive `253_gl_fiscal_calendar_config_only.sql`.

## Implemented
- Existing Owner-only G16 Workspace now exposes a separate **Accounting Period Settings — শুধু Calendar Setup** collapse, next to V11-09 Chart of Accounts. Finance date selector and billing screens are unchanged.
- Shop owner can explicitly choose fiscal-year starting month (1–12). There is **no auto-created or default saved policy**. Timezone is fixed to `Asia/Dhaka`; cadence `MONTHLY`. Date preview shows current Dhaka month and fiscal-year start/end, but is expressly **advisory** and is not a posted/open/closed period.
- `shared/gl-fiscal-calendar-preview.ts` is a pure UTC-arithmetic date window preview and validates strict YYYY-MM-DD including leap years. Server authoritative Dhaka date supplied by the owner-only GET. It does not alter existing G16 Finance report date ranges.
- `sql/253_gl_fiscal_calendar_config_only.sql`: per-shop `gl_fiscal_policies` table keyed by shop UUID, validated fiscal start month, timezone, cadence, revision and configured-by. FORCE RLS, OWNER-only definer policy, **no direct generic `ozzyl_app` table grants**.
- Functions `g17_fiscal_policy_get` and `g17_fiscal_policy_put` reuse **existing immutable GL252 `g17_chart_owner_authorized` cryptographic HttpOnly session proof**, scoped transaction GUC, live OWNER membership, active subscription. Owner login identity is derived from session hash, never caller-provided. Initial PUT exact replay idempotent; other duplicate, changed payload and stale version -> conflict; subsequent CAS update increments revision. No balance/journal fields or activity triggers.
- Existing `src/retail/gl-chart-routes.ts` registers `GET/PUT /api/shops/:shopId/accounting/fiscal-calendar` with shop Owner gate, existing CSRF rule, rate limits, private no-store cache and read-only GET transaction. Every response sets `canOpenPeriod:false`, `canClosePeriod:false`, `canPostJournal:false`, `financeReportsChanged:false`.
- UI only displays a Saved confirmation after exact canonical version proof. HTTP 200 alone is **insufficient**. No journal mapping, reconciliation, opening balances, period close, automatic posting, tax, provider settlement, transaction, or inventory data affected.
- Chart endpoint previously returned constant `fiscalPeriodConfigured:false`, which could misrepresent status after policy configuration; replaced by `fiscalPeriodPolicyChecked:false`, leaving fiscal status to its dedicated owner-only endpoint.

## QA
- Exact 253 SQL applied **only in a disposable PG18 QA fixture** that also includes exact GL252 SQL and minimal existing auth data. Real PG18 authorization tests verify anonymous/cashier/other-shop denial, OWNER/UUID scope, exact initial version replay, changed initial conflicting retry, CAS stale conflict, invalid month validation, locked timezone/cadence, FORCE RLS, no direct table privileges and no amount/status/journal columns.
- `node --import tsx --test tests/gl-chart-pg.integration.test.ts tests/gl-fiscal-calendar-preview.test.ts tests/accounting-readiness.test.ts tests/migration-manifest.test.ts` → **15/15 PASS**.
- `npx playwright test --config browser-tests/gl-fiscal.config.ts` → **2/2 PASS** at 390px: initial unsaved state, month preview, CAS success, cross-shop UI reset, no financial API writers, 409 conflict and HTTP 200 without canonical version proof never shows Saved.
- `npm run typecheck` PASS. `npm run mobile:android:sync` PASS including Vite Web/API build and Capacitor assets. `npm run mobile:android:release:preflight` → `PACKAGE_CONFIG_PASS`, Gradle `assembleDebug --offline --no-daemon` → `BUILD SUCCESSFUL`, `apksigner` v2 debug signature verified. Android `com.ozzyl.billing`, internal **versionCode 20**, `1.2.17-fiscal-calendar-qa.20261204`, SHA256 `99c58ec01092d73000f58b7ef00defefa24f2fe114d272058683d06f8a89bd1d`. No real-device test, production-signed APK or Play release.
- Existing Chart of Accounts Chromium suite `npx playwright test --config browser-tests/gl-chart.config.ts` → 2/2 PASS after Fiscal changes. No Billing checkout screen files touched. Production cutover evidence to be appended only after verified.

## Safe production release contract
1. Reconcile source `MIGRATION_FILES` 239 entries: live exactly **238/238** immutable source checksums; 253 absent, GL252 present. Host-pinned `ozzyl-billing-postgres-1` owner socket; do **not** read DB owner secrets or pass them to application. Fresh paired encrypted DB/media recovery marker, all current app/DB healthy.
2. Within canonical PostgreSQL advisory lock `pg_advisory_xact_lock(2026,1106)`, recheck every old receipt exactly. Execute **only** immutable SQL253 and insert new SHA receipt in the same transaction; no replay. Confirm resulting **239/239**, empty policy table, RLS/privilege boundaries and absence of financial columns.
3. New exact Main source OCI image, Compose image-only override with all existing settings/env/volumes/networks unchanged. Healthy App, unchanged PG container, anonymous GET 401, existing storefront 2/2, no-op repeat. Previous app image remains available for rollback; forward-only additive 253 schema is not rolled back.
4. Any checksum drift, schema collision, source change, missing backup, commit uncertainty, unhealthy service, database permission difference = **HOLD**, not a guessed repair.

## Explicitly still not delivered
- Fiscal-year policy does **not** apply retroactively to business reports. There are no financial periods opened, posting dates locked, amounts synthesized or source-backed opening balances verified.
- Real General Ledger debit/credit, trial balance, provider bank reconciliation, period close, audited net profit, offline completed sale and production signed Android/physical printer tests remain OPEN.
