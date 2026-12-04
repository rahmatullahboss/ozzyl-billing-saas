# Ozzyl Billing — Non-Billing UI/UX V2 release evidence (2026-12-04)

## Owner scope
- Redesign and normalize all management and public UI surfaces without touching the **New Bill / POS checkout** page.
- No schema, API, financial, stock, transaction, printing or authorization contracts changed by this task.
- All new admin CSS is scoped to `.app.oz-admin-v2` under `@media screen`; the `/app/billing` route is intentionally **not** given this class. Receipt/print paper styles are excluded.
- Storefront-owner component also runs in a standalone harness; its `[hidden]` behavior is scoped to `.oz-admin-online`.

## User-facing improvements
- Navigation: grouped desktop sidebar sections, compact spacing, role-aware menu; existing mobile bottom navigation retained.
- Dashboard: responsive KPIs, recent bills before analytics, smaller quick actions.
- Reports: primary figures and invoice list shown before collapsible chart analysis. CSV/export authority unchanged.
- Catalog: separate stock, categories, medicine master and product/profit insight tabs; expanded product list when form closed; unnecessary nested list scrollbar removed.
- Gross margin: bordered and padded content, plain-language display for unknown values. The underlying UNKNOWN/NULL and CSV financial semantics remain unchanged.
- Online store: separated Product, Order, Settings and Courier/Domain sections; unsaved Settings draft preserved. Main's independently added bulk publishing, eligibility and retry rules retained.
- Customers, Expenses and Purchases: responsive form/list columns, readable tables, consistent controls and padding.
- Stock, Warranty, EMI, Staff, Branch/Warehouse and Audit: responsive module spacing, keyboard focus states, card/table containment and mobile layouts. Optional modules remain gated by existing feature flags.
- Other already-existing routed modules (orders, cash shifts, instant print, branding, platform, dealer and public storefront) receive only scoped spacing/typography normalization; financial/print flow remains canonical.

## Affected routes
`/app/dashboard`, `/app/orders`, `/app/branch-pickup`, `/app/today`, `/app/shifts`, `/app/reports`, `/app/expenses`, `/app/purchases`, `/app/customers`, `/app/staff`, `/app/catalog`, `/app/online-store`, `/app/warranty`, `/app/emi`, `/app/stock`, `/app/branches`, `/app/audit`, `/app/branding`, `/app/instant-print`, `/app/settings`, `/app/platform` plus existing public Storefront, Auth, Guest Invoice and Dealer Portal surfaces.

## Explicitly excluded
`/app/billing` — no checkout implementation, UI primitives, screen-scoped CSS, billing-specific CSS, keyboard action, scanner, tax, discount, payment, serial, delivery, invoice paper, printing or business contract edits.

## Evidence and commands
All local browser suites use synthetic data, force non-GET merchant API writes to 405 and never access production merchant data.

- `npx playwright test --config browser-tests/admin-experience-v2.mock.config.ts` — **5/5 PASS**: catalog, dashboard, reports, settings, online store, customer, expense, purchase, stock, warranty, staff, audit and billing isolation across responsive light/dark views.
- `npx playwright test --config browser-tests/admin-experience-v2.features.mock.config.ts` — **1/1 PASS**: feature-gated EMI and G16 branch layouts, 1366px/390px light/dark, no billing class.
- `npx playwright test --config browser-tests/ri06-verified-margin.config.ts` — **10/10 PASS**: financial UNKNOWN not zero, snapshot integrity, CSV injection/coverage.
- `npx playwright test --config browser-tests/storefront-owner.mock.config.ts` — **1/1 PASS**: owner bulk publish, selective retry, disabled states, settings tab, persisted draft.
- `npm run typecheck` — **PASS**.
- `npm run build` — **PASS** (existing chunk-size warning only; backend and frontend built).
- `npm run storage:preflight` — **PASS** (`/data`: 320.81 GiB free, 22.65%).
- Deployed-image SHA and production smoke are recorded only if deployment occurs; do not infer these from source tests.

## QA exclusions and interpretation
- This is UI-only scope. Do not rerun full PostgreSQL migrations, destructive restore drills, device printer hardware QA, or dedicated stock/finance writer suites unless the affected contract changed.
- Existing scoped production deployment must preserve current settings, merchant DB/data, all migration receipts and owner-only permissions.
- Synthetic Playwright pass is not production authenticated smoke, so check production readiness and rollback after deploying.
- Native Android app continues sharing web React code; no APK/AAB signed or published by this UI task.

## Rollback
- Keep current container image ID and compose state before rolling the UI image.
- UI-only rollback should switch to the previous reviewed image, not run inverse schema migrations.
- No database or backup retention change is authorized.
