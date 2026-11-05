# Ozzyl Billing SaaS — Product Catalog UI Refresh (2026-11-05)

**Scope:** Existing public Fastify + React/Vite + PostgreSQL Ozzyl Billing SaaS. This work is a visual and interaction redesign of Owner → পণ্য তালিকা; no additional application and no Hono migration.

## Problem in user's screenshot
At desktop width ~1440 px, product rows in the right-side card were squeezed horizontally: product name, SKU, barcode, stock status, price and five actions shared one narrow row; a horizontal scrollbar was visible. The left Add Product form and right product list had similar widths despite very different content demands.

## Changes
- New top overview with exact **total product count**, **active product count**, and **tracked-stock product count**, directly from the current authorized shop's product list.
- Desktop form/list grid now favors the catalog (approx. 36/64 split at wide widths). The catalog grows in height, not width; row actions wrap onto separate lines.
- Individual product cards have a clear product identity area, SKU, active badge, on-hand stock badge, barcode code, large price and a distinct button toolbar.
- Search box and working status filters (All / Active / Inactive); precise visible item count.
- Bulk selection and label-print functions preserved and made responsive; Select All applies to the current filter.
- Editing opens the existing form with saved values; existing stock OFF/ON warnings, explicit confirmation, idempotent adjustment, histories and barcode label generation remain.
- Mobile: catalog/search is shown first; the add/edit form opens on demand, with improved touch targets and no horizontal page overflow.
- Reused canonical landing-page deep teal / green / mint palette.
- Data-facing error and success messages appear even when the mobile form is collapsed.

## Nonchanges / safety
Existing product, stock, label, invoice, authorization and tenant-scoped API operations are unchanged. No PostgreSQL migration, new write path, pricing change or change to financial calculations. Product photos and extra supplier metadata are not invented.

## Browser evidence
- `docs/visual-evidence/ozzyl-catalog-refresh-desktop.png`: Chrome viewport screenshot at 1280 px with two actual synthetic products, full catalog UI and actions.
- `docs/visual-evidence/ozzyl-catalog-refresh-mobile.png`: Pixel 7 mobile capture of catalog-first design.
- `browser-tests/stock-labels.spec.ts`: asserts wider list panel, zero overflow, product count and status filters, mobile collapsed/expanded form, label printing, stock adjustments and scanner, preserving existing test flows.

## QA result
`npm run verify:release-local`: **PASS** (TypeScript, 15/15 API & unit, 12/12 Chrome browser E2E, production build, 20-point local PostgreSQL isolated restore and audit 0 vulnerabilities).

All QA stores/data are synthetic in isolated local QA; no production customer data was used in browser screenshots.

## Deployment
Do not claim deployment until the specific Git commit, R2 backup+restore, Docker rollout and smoke checks are verified.
