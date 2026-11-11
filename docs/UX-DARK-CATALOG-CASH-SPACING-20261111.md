# Ozzyl Billing — Catalog + Cash Shift Dark Spacing Follow-up

Date: 11 November 2026. Source: screenshots of /app/catalog and /app/shifts.

## Screenshot findings and changes

- [x] Catalog Product Intelligence / “পণ্য বিক্রির গতি ও স্টক”: headings, filters, date caption, empty state, pagination and reorder disclaimer were flush against the parent edge. Add inset padding, consistent line-height and compact spacing on desktop/mobile.
- [x] Catalog COGS / “স্টকের ক্রয়মূল্য ও COGS”: adjacent panel shared the same edge collision. Add independent inset, improve heading, empty state and navigation spacing. Do not alter opening-cost calculations, approvals or read-only policy.
- [x] Cash Shift opening form: title and starting-float label/input touched the border. Add inner padding and input/button spacing, without opening or closing a real shift.
- [x] Cash Shift recent history: heading, empty-state message and rows touched the panel edge. Increase inset and line-height.
- [x] Light/Dark theme: preserve readable ink and keep desktop/mobile layout compact. Tested 1366px and 390px without horizontal overflow.

## Isolated QA already performed

- [x] Browser: catalog and shifts, Dark+Light at desktop+mobile (8 page-view checks) PASS.
- [x] Browser: previous five-page spacing regression PASS.
- [x] Browser: all-page Dark/Light plus barcode-label modal PASS.
- [x] Isolated PostgreSQL migration/permissions PASS.
- [x] Stock guard 8/8 PASS, Operations 18/18 PASS.
- [x] TypeScript + Vite and API production build PASS.

Implementation: web/retail/dark-catalog-cash-spacing.css imported after spacing-detail-polish.css from web/main.tsx.
Test: browser-tests/zzzz-ui-catalog-cash-spacing.spec.ts.

Scope is UI-only; no API, SQL migration, stock/COGS calculation or Cash Shift transaction changes. Do not treat Chromium coverage as real operator authentication or physical printer/scanner UAT.

## Release gates

- [ ] Integrate non-force to latest main and confirm exact SHA.
- [ ] Produce a production-compatible app image rather than deploying unrelated newer main migrations.
- [ ] Verify fresh R2 encrypted backup and independent database/media restore, rollback image, app-only deploy, live asset checksum, API health, unchanged DB ledger and tenant/financial RLS.
