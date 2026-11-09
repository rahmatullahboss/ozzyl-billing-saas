# Ozzyl Billing — 1024px cashier layout and mobile checkout refinement

Date: 2026-11-09 (Asia/Dhaka).
Scope: responsive CSS and Playwright/browser QA only. No finance algorithm, invoice API, database migration, tenant/RBAC, stock, refund, customer record or media-storage changes.

## User-facing behavior

1. A common 1024x768 desktop now uses one-screen cashier mode: customer strip, search/barcode, compact quick-add product cards, editable bill rows and payment panel are kept within the viewport. Product results and long bill rows scroll inside their respective panes, not the entire document.
2. The first visible product card at 1024px is no longer cut off before its "+" button. The bounded catalog provides at least one full quick-add row; additional product rows scroll within the catalog. Noncritical stock/scan hints and repeated customer lookup instructions are hidden only on the tightly constrained 961–1099px high-enough desktop viewport.
3. On wide desktop cashier view, previous-customer search suggestions use a bounded, keyboard-accessible overlay instead of enlarging the customer panel and pushing the bill list down. Escape, arrows and selection stay handled by the existing CustomerPicker.
4. At viewport width 960px and below, the layout becomes single-column; it intentionally retains **ordinary page scrolling** rather than forcing a hidden payment panel. At 961–1099px and at least 740px high, the two-column compact in-pane scrolling rules apply. Short-height and mobile viewports retain natural document scrolling.
5. On mobile, the fixed checkout bar already supplies Confirm and optional Credit/Later Delivery. Duplicate copies of these two buttons inside the long payment card are now hidden via CSS. The fixed mobile actions and their original handlers remain live; reset/hold and payment fields stay accessible.

## Automated QA

- New local Chrome spec checks synthetic cashier account, nine viewport combinations and the 960px breakpoint: 1440x900, 1366x768, 1120x740, 1024x768, 960x740, 768x1024, 390x844, 360x740 and 320x700 (nine combinations in total). It checks zero horizontal overflow, no full-body scrolling on eligible two-column desktop heights, at least one fully visible quick-add card on 1024px, scrollable excess products, previous-customer suggestions not resizing the cashier columns, exactly one visible mobile Confirm action and a real server-accepted manual mobile invoice with receipt.
- All **17/17 Playwright Chrome batches PASS**, totaling **34 browser spec files**, each in an isolated disposable PostgreSQL database. Existing POS discount, billing, catalog, staff, reports, finance and mobile tests remain PASS.
- Full native Node/PostgreSQL suites: **139 PASS / 0 FAIL / 26 SKIP**. TypeScript and production build: PASS. Dedicated media API/RLS tests: **5 PASS / 0 FAIL**. Operations safety tests: **18 PASS / 0 FAIL**. Production dependency audit: **0 reported vulnerabilities**.
- The QA screenshots live only in ignored test-results; they must not replace checked-in marketing or visual-evidence screenshots.

## Release gate

Before claiming production live: compare exact source against latest GitHub main, commit only the relevant CSS, new test and this report; non-force push main. Read live Docker/DB baseline, validate the two-file Compose configuration and disk capacity. **Before** app recreate, complete encrypted PostgreSQL+private-media R2 upload/download checksum and isolated full recovery with the current nonempty DB/media references. Build app from the exact tested SHA, recreate **only** the app (not DB or media volumes), verify readiness, build/asset identity, role-protected media, app/DB health, and an additional independent post-release DB+media recovery. Document any failures transparently; do not infer actual owner-device acceptance from Playwright.
