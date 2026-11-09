# Ozzyl Billing — 1024px one-screen cashier and mobile checkout cleanup (production)

Date: 2026-11-09 (Asia/Dhaka). Public service: https://billing.ozzyl.com/.
Deployed application code SHA: af2f844fdeedfcff42e308420b8f61ba1ebe155d.
Source is a CSS-only application change plus a new responsive Playwright test. No database migration, discount calculations, customer logic, stock or permissions changed.

## What changed

- At common two-column 961–1099px desktops at least 740px high, the cashier workspace stays inside one viewport, including a fully visible first quick-add product row and the right-side confirm button. Product search and barcode remain available; extra catalog entries and long item lists have independent scrolling.
- At **960px and below**, the base layout stacks the checkout under the item entry area, so ordinary page scrolling is preserved intentionally rather than clipping the payment action.
- In wide desktop cashier mode, customer suggestions open as a bounded overlay rather than resizing the entire cashier layout. Owner/cashier keyboard interaction and customer selection logic remain untouched.
- On mobile, the fixed bottom checkout area remains the only visible Confirm/Credit-Delivery action; duplicate buttons inside the long checkout summary panel are hidden. Reset and other necessary controls are still available.

## Test evidence

- Exact application source passed **17/17 isolated Playwright browser batches, 34 spec files**, including new synthetic full cashier audit at 1440x900, 1366x768, 1120x740, 1024x768, 960x740, 768x1024, 390x844, 360x740 and 320x700.
- New QA checks 1024px viewport vs body scroll, a completely visible first quick-add card, excess item internal scrolling, customer-suggestion overlay, no horizontal overflow, mobile duplicate actions hidden and actual synthetic **mobile invoice created and receipt shown** through the single visible fixed Confirm button.
- Native Node/PostgreSQL suite: **139 PASS, 0 FAIL, 26 SKIP**. TypeScript and production build PASS.
- Dedicated media API/RLS test: **5 PASS, 0 FAIL**. Operations safety: **18 PASS, 0 FAIL**. Production dependency audit: **0 vulnerabilities**.
- Tests used randomly named, isolated disposable PostgreSQL databases removed after use. QA screenshots/test artifacts were not committed.
- Prior manual card discounts, exact money, idempotency and receipt logic remain unchanged.

## Production gates and outcome

- GitHub main non-force push: **af2f844fdeedfcff42e308420b8f61ba1ebe155d**.
- Disk capacity preflight HEALTHY: approx 469.43 GiB free. Docker Compose config with compose.yml and compose.retail-media.yml PASS.
- Pre-release encrypted DB+media backup: **ozzyl-billing-2026-11-09T04-56-36.257Z-00c3a409.pgc.gcm**, private R2 upload/download checksum MATCH, independent PostgreSQL RESTORE PASS, MEDIA RESTORE PASS: **1 WebP file, 1 active metadata reference**.
- Built ozzyl-billing:public from the exact application source and recreated **only ozzyl-billing-app-1**. No production database migration, volume wipe, unrelated container recreation or changes to customer data.
- After deployment: app running/healthy, PostgreSQL running/healthy, tunnel running, running app image matches freshly built image, private /app/product-media writable bind mount retained, 1 WebP object present. Local /api/ready returned {"ok":true}; unauthenticated private-media GET expected 401.
- Live frontend asset inspection confirms one-screen 1024 CSS, 961px boundary, customer-suggestion overlay and deduplicated mobile checkout styles.
- Read-only DB check: latest 028 migration unchanged, product_media FORCE RLS true, image references 1, stock reservation column privilege true.
- Post-release combined encrypted R2 backup: **ozzyl-billing-2026-11-09T04-58-20.052Z-cd0fba89.pgc.gcm**; download checksum MATCH; PostgreSQL and media independent RESTORE PASS with **1 WebP object, 1 active metadata reference**.

## Remaining acceptance limits

These are authenticated **synthetic test-merchant** browser tests plus production readiness/asset verification. This is not a claim that the owner's particular Demo browser session was visually inspected. Staff should confirm on their actual POS monitor resolution/zoom and with physical scanner/printer, which remain separate manual acceptance.
