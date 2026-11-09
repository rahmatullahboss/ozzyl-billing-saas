# Ozzyl Billing — Fast POS second-pass optimization production release

Date: 2026-11-09 (Asia/Dhaka). Deployed app source: fdbc9341ffb07e2cbedfaabb226f83e880dfccf2. Public endpoint: https://billing.ozzyl.com/. No database migration.

## Changes
- The left/top cashier column now contains the required customer name and mobile, prior-customer suggestions and optional address. The customer section was removed from the checkout sidebar.
- Quick-add grid: four compact cards per desktop row when wide enough, three at mid-width, small horizontal-scroll tiles on mobile. Each card retains image, name, SKU, price, stock hint and add action. Search/scanner behavior remains the same.
- Right column: subtotal, always-visible percentage (%) and BDT (৳) discount input boxes, final payable, payment method and confirm/optional actions. Duplicate item count rows removed; left count shows actual populated bill rows.
- Typing in either discount field activates that single order-level mode and clears the other. Clearing the active box means no discount. Percentage validation, exact-integer-money semantics, invoice/receipt computation, stock, customer lookup, roles and idempotency remain unchanged.
- Desktop viewport panel scrolling and smaller/mobile responsive page scrolling remain as before.

## References used for UX only
- Shopify POS discounts: https://help.shopify.com/en/manual/sell-in-person/shopify-pos/discount-management/overview
- Shopify POS fast cart discount action: https://help.shopify.com/en/manual/sell-in-person/shopify-pos/discount-management/applying-discounts
- Square item-entry efficiency: https://squareup.com/help/us/en/article/8634-customize-item-details-settings
No external POS business-rule or tax feature was imported.

## Local QA
- Disposable QA PostgreSQL Node suite: 139 PASS, 0 FAIL, 26 SKIP. TypeScript PASS; production build PASS.
- Real private-media API/RLS integration 5 PASS, 0 FAIL. Operations safety 18 PASS, 0 FAIL. Production dependency audit 0 vulnerabilities.
- 17/17 independent Playwright browser batches PASS across 33 browser spec files. Each used its own disposable DB, removed after testing.
- Browser tests explicitly verify 1360/1280/1120px desktop and 390px mobile, eight compact tiles, customer section in left not right, checkout action visibility, internal long-bill scrolling, fixed 10.50, 10% mode switch, no cumulative discounts, clearing active discount, invalid 120% blocking, server-persisted receipt discount.
- QA artifacts/screenshots not committed to application source.

## Production proof
- Exact tested source SHA pushed non-force to GitHub main: fdbc9341ffb07e2cbedfaabb226f83e880dfccf2.
- Disk preflight HEALTHY, approx 473.73 GiB free; both Docker Compose files validated.
- Before release R2 backup: ozzyl-billing-2026-11-09T02-29-36.001Z-e06c2ff5.pgc.gcm; encrypted PostgreSQL+media, download checksum MATCH, independent DB RESTORE PASS and MEDIA RESTORE PASS with 1 media file and 1 active DB metadata reference.
- Rebuilt ozzyl-billing:public and recreated only ozzyl-billing-app-1 from the tested source. No production schema migration or PostgreSQL volume reset.
- App and PostgreSQL running/healthy; Cloudflare tunnel running. Running image matches build and media bind at /app/product-media remains writable, with 1 WebP present.
- Local /api/ready returned {"ok":true}; public signup config works; unauthenticated private photo API returns expected HTTP 401.
- Deployed bundle contains compact tile grid, left customer strip and both discount fields. DB read-only checks: latest migration 028, media FORCE RLS true, one media reference, zero duplicate SKU groups and reservation column permission true.
- After release R2 backup: ozzyl-billing-2026-11-09T02-31-43.628Z-156aedf6.pgc.gcm; download checksum MATCH, independent DB and MEDIA RESTORE PASS with 1 object + 1 active reference.

## Remaining real-merchant checks
- Refresh the authenticated Demo billing checkout to review tile density at preferred monitor zoom, test a real percent/BDT discount invoice and checkout hardware keyboard/scanner/printer as appropriate.
- Automated testing with synthetic stores is not real-user visual acceptance; long invoices and mobile/zoomed screens may intentionally scroll.
