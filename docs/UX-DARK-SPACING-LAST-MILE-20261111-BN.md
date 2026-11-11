# Ozzyl Billing — Dark Mode & Spacing Last-Mile Checklist

Date: 11 November 2026.
Scope: visual readability and spacing only. Reuse the current Fastify + React/Vite pages and shared CSS. No redesign, new checkout, schema, finance, or print-template changes.

## Screenshot-to-code fixes

- [x] **Customers / Customer Intelligence** (screenshot 1): heading and helper text touch panel border, cramped filters, little card/pagination breathing room. Targets: ci-panel, ci-heading, ci-filter-group, ci-explanation, ci-customer, ci-numbers, ci-pagination.
- [x] **Supplier & Purchase** (screenshot 2): Purchase Draft and Purchase Orders headings flush to edge; labels too near inputs; product rows tight. Targets: supplier-purchases purchase-form, purchase-list, purchase-line, purchase-hint.
- [x] **Staff** (screenshot 3): chips and counters too cramped; pale count badges have weak Dark Mode contrast. Targets: retail-staff-tabs buttons/counter badge.
- [x] **Printer / Invoice Studio** (screenshot 4): pale text on pale card, printer heading and labels too tight. Targets: print-profile-selector, headings, tool-muted, print-profile-selectors. Preserve white printed-paper previews and thermal/PDF templates.
- [x] **Billing / Walk-in Toggle** (screenshot 5): checkbox label nearly disappears on pale card; title/toggle spacing too tight. Targets: pos-hero-title, pos-walkin-title-toggle. Keep customer policy unchanged.

## Regression and release checklist

- [x] Isolated Chromium QA on all five views at 1366px and 390px: border inset, text contrast, chip height, horizontal overflow.
- [x] Existing All-Page Dark/Light and Modal QA.
- [x] Stock Guard, Operations, TypeScript, frontend and API build.
- [x] Printed receipt/invoice styles unchanged (CSS scope excludes print templates; white-paper checks retained).
- [x] Changed files only styling, import, tests and documentation.
- [x] Non-force Git main integration after QA (a9c458a).
- [x] Production release certified: exact tested SHA, fresh encrypted backup with independent restore, schema/row invariants, app-only rollback image and live CSS checksum. No DB migration performed.

## Consistency specification

- Panel inset ~18–22px desktop, ~14–15px mobile.
- Helper text line-height ~1.55–1.7; headings ~1.35–1.45.
- Filter/button tap height at least 40px (44px where feasible).
- Light ink on dark surface; dark ink on intentional white printed-paper preview.
- No text touching borders, no unreadable count badges, no horizontal overflow at 390px.
- Keep compact cashier UX. Do not invent new layout or business logic.

Implementation file: web/retail/spacing-detail-polish.css, imported from web/main.tsx.
Browser QA: browser-tests/zzzz-ux-spacing-pass.spec.ts.

This checklist does not certify physical printers, mobile cameras or real-user live authenticated flows.

## Production certification (11 November 2026)

- Main code commit: a9c458a1cde5f2b720624d133fe5cd485cdd1a75
- Live compatible hotfix: release/dark-spacing-live-20261111, commit 5bb71197baed5444fcb2aa83c1d95c95af3af61e
- Running Docker image SHA: sha256:1ee734d37434440f9a3fa59e1941bb5cad2a4d12823fe7da1366a417bfccec7f
- Prior healthy image retained as rollback-before-spacing-20261111: sha256:a2396b5f56fae4a4ea30f2efcd41104d75df8e07dd80e8a81795f55b38845c69
- Production app HEALTHY and /api/ready 200; served stylesheet index-BQdtd4CI.css exact SHA-256 match to tested build.
- Data safety: 35 migrations through 039, Shop/Invoice/Invoice Payment/Product counts 4/12/12/7 unchanged, 10/10 FORCE RLS.
- Before and after deploy: encrypted R2 backup, download checksum, independently restored PostgreSQL and private media PASS (08:26:35Z and 08:30:24Z).
- Exact release changes: CSS, stylesheet import, browser QA and documentation. App-only Compose recreate; no PostgreSQL/Tunnel restart.
- Rollback: retag rollback-before-spacing-20261111 to ozzyl-billing:public; recreate app only using existing three-file Compose configuration and no-deps/no-build; check readiness and schema. Do not roll back database data.
- Remaining user acceptance: real-user authenticated visual walkthrough and hardware printer/scanner; not certified by isolated browser QA.
