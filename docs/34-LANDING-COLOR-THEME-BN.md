# Ozzyl Billing SaaS — Landing Palette Unification

**Date:** 2026-11-05 · **Scope:** presentation only · **Runtime:** Fastify 5 + React/Vite + PostgreSQL.

## Canonical public landing palette

The existing `web/landing.css` is the design source. The shared theme tokens are declared in `web/brand-tokens.css`, and `web/landing.css` now maps its main five colors to those tokens.

| Token | Value | Usage |
| --- | --- | --- |
| `--brand-deep` | `#123944` | Dark teal sidebar/brand base |
| `--brand-ink` | `#132f39` | Text/headings |
| `--brand-teal` | `#078875` | Primary CTA, key actions and charts |
| `--brand-mint` | `#18b99b` | Highlight and icon accents |
| `--brand-mint-bright` | `#27c5a5` | Selected navigation |
| `--brand-bg` | `#f4faf7` | Application background |
| `--brand-border` | `#e2eeec` | Neutral borders |
| `--brand-muted` | `#607983` | Secondary labels |
| `--brand-soft` | `#edfaf4` | Hover and selected background |
| `--brand-blue-secondary` | `#2c7ab2` | Secondary chart categories |
| `--brand-gold-secondary` | `#aa7c27` | Secondary chart categories |

## Updated screen surfaces

`web/brand-theme.css` is loaded *after* the existing application CSS. It changes presentation only: left sidebar, selected nav, logo mark, top bar, dashboard KPIs, billing/checkout controls, saved products, store settings, staff/report tables, reporting graph accents, invoice gallery selection, auth forms, stock/barcode UI controls, accessible hover and keyboard focus states.

`web/ReportInsights.tsx` reads shared CSS tokens for the chart line, gradient and payment category colors. The public Landing Page remains visually unchanged, except its canonical color values now read from the same variables.

## Intentional exceptions

- Semantic danger and validation states retain their warning/error colors for accessibility.
- Printed invoices and barcode symbols are **not** recolored by `brand-theme.css`: Classic/Minimal/Modern/Ledger are economical monochrome. Executive Blue and Emerald Accent remain elective color-print templates. 58/80mm thermal still forces monochrome.
- No changes to Fastify route logic, PostgreSQL schema, ledger, amounts, invoice numbering, idempotency, permissions or audit trail.

## QA evidence

- Chrome tests assert the Landing Page token values and authenticated app's **actual computed colors** (deep sidebar `rgb(18, 57, 68)`, selected navigation `rgb(39, 197, 165)`, primary button `rgb(7, 136, 117)`).
- Browser screenshots captured on desktop, tablet and mobile; stored in `docs/visual-evidence/`.
- Local release verification: TypeScript, 15/15 API/unit tests, 12/12 browser E2E, build, 20-metric isolated restore and production-dependency npm audit all PASS.
- Browser-based simulated print checks still pass. Physical thermal printer verification is outside this release.

## Production release verification — 2026-11-05
- Tested and GitHub-pushed runtime source `main`: `4372266cdf560441dc440f68b7df47714f521901`.
- Docker `ozzyl-billing:public` rebuilt and app recreated from clean main; runtime image ID begins `cf551ec1b624`. PostgreSQL migrations applied; app and DB healthy.
- Pre/post-release encrypted production R2 backup roundtrip verified by checksum and independent restore. Stock and financial relations retain forced RLS.
- Updated read-only `scripts/public-check.mjs` to use the current landing CTA link and `/signup#signup`; live HTTPS Chromium returned **PASS**, HTTP 200, signup enabled, 14-day trial, signup form visible. No live account, invoice or payment was created.
- Physical printer/scanner UAT remains outside this release. Owner granted standing authorization for subsequent qualified releases, with mandatory safety gates and no GitHub Actions.
