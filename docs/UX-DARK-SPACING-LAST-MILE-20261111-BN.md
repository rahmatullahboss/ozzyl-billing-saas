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
- [ ] Non-force Git main integration after QA.
- [ ] Any production release: exact tested SHA, fresh encrypted backup with independent restore, schema/row invariants, app-only rollback image and live CSS checksum. Never migrate DB for spacing-only fix.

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
