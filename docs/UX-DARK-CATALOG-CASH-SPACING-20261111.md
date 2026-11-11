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

- [x] Integrate non-force to latest main, commit e04fcd37b685344bdcd0f5d72f3da3c6ecb0ba7a.
- [x] Build production-compatible UI-only image (see certification below).
- [x] Verify fresh R2 encrypted backup and independent database/media restore, rollback image, app-only deploy, live asset checksum, API health, unchanged DB ledger and tenant/financial RLS.

## Production certification (2026-11-11)

- GitHub main UI commit: `e04fcd37b685344bdcd0f5d72f3da3c6ecb0ba7a`.
- Live-compatible release branch: `release/dark-catalogcash-live-20261111`, CSS/UI commit `376057a`, QA compatibility commit `db7eb56dd8dbfed7325470c341e6f507ca6631b7`.
- Docker image: `sha256:af3579ad3a526254195edd45b5167077200929654c8694b6e3d208b14fb7c70e` tagged `ozzyl-billing:dark-catalogcash-376057a` and `ozzyl-billing:public`.
- Preserved rollback image: `ozzyl-billing:rollback-before-catalogcash-spacing-20261111`, previous SHA `sha256:1ee734d37434440f9a3fa59e1941bb5cad2a4d12823fe7da1366a417bfccec7f`.
- Isolated native QA: migrations/permissions PASS, TypeScript and frontend/API build PASS, Stock Guard 8/8 PASS, Operations 18/18 PASS.
- Isolated Chromium: Catalog Intelligence/Cash Shift desktop and mobile, both Dark and Light PASS; all-page Dark/Light, barcode-label modal, prior five-page spacing, mobile billing polish regression PASS.
- Current production has only existing Product Intelligence and Cash Shift UI. **COGS Coverage is a newer main-only component absent from this older production source; it was not deployed as a new feature.** Its stylesheet is ready for a separately certified future full-main release. The production-compatible QA acknowledges this difference rather than inventing a component.
- Pre-deploy R2 encrypted backup/checksum, independent PostgreSQL and media restore PASS: 2026-11-11T10:42:43Z.
- App-only Docker Compose recreate using the existing three Compose files; PostgreSQL and Cloudflare Tunnel not restarted.
- Production app HEALTHY; `/api/ready` HTTP 200 and public-config HTTP 200. Served stylesheet `index-DhGOvAtk.css` exact SHA-256 match to the tested local build.
- Database unchanged: 35 migrations through `039_supplier_paid_return_receivables.sql`, Shop/Invoice/Invoice Payment/Product row counts 4/12/12/7, 10/10 checked FORCE RLS.
- Post-deploy R2 encrypted backup/checksum, independent PostgreSQL and media restore PASS: 2026-11-11T10:51:13Z.
- Rollback: retag preserved `rollback-before-catalogcash-spacing-20261111` image to `ozzyl-billing:public`, recreate **app only** with `--no-deps --no-build --force-recreate`, confirm ready/schema/row counts; never revert DB data to roll back CSS.
- Real-user authenticated walkthrough and physical printer/USB scanner/mobile camera UAT remain outside these isolated browser checks.
