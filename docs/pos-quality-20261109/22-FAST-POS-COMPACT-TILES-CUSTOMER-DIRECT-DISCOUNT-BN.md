# Ozzyl Billing — Compact quick-add tiles, left customer, direct discount

**Date:** 2026-11-09. **Scope:** React/CSS presentation only; no schema, API, role, receipt financial contract or migration changes.

## Merchant problem / accepted design
- Quick-add product cards were tall; only 2 products fitted across the wide checkout panel.
- Customer name/mobile were in the narrow payment summary and crowded the right side.
- Discount required extra selection of "no discount" -> percentage/fixed -> amount. Staff should directly type in one of two always-visible inputs.

## Implemented flow
1. Customer identity section is now in a compact **left/top strip**, before the product search and bill-item rows. Existing CustomerPicker remains unchanged: phone/name required, prior-customer lookup, selection, optional address, keyboard suggestions and role/tenant checks.
2. Quick-add products use four compact cards per desktop row where width allows (3 at midwidth, horizontal small-card carousel on mobile). Cards retain a thumbnail, product name, SKU/stock context, price, "+", keyboard highlighting, disabled out-of-stock status and click-to-add behavior.
3. Right-hand side is dedicated to checkout/payment: subtotal, **always-visible** Percentage (%) and Taka (৳) discount fields, final payable, payment mode, confirm and optional credit/hold/new-sale actions. Repeated item-count rows were removed. Left-side item badge counts actual nonempty rows, not an unused blank row.
4. Typing into either discount box atomically selects that discount mode and replaces the previous mode's value. The other field empties automatically (never stacks discounts). Clearing the active field removes discount. The existing integer-poisha `calculateBillDiscount`, validation and server-authoritative calculation, idempotent invoice writes and held-sale state are unchanged.
5. Desktop 1100px wide and 740px high uses the existing viewport layout with labelled internal scrollable areas. Mobile and smaller/zoomed views keep natural page scrolling. No hidden controls or hover-only necessary action.

## Research and rationale
- Shopify's current POS discount guidance distinguishes cart-level percentage and fixed-amount discounts and separates cart discounts from per-line discounts: https://help.shopify.com/en/manual/sell-in-person/shopify-pos/discount-management/overview
- Shopify's POS instructions describe quick-access cart discount actions for retail staff: https://help.shopify.com/en/manual/sell-in-person/shopify-pos/discount-management/applying-discounts
- Square's official item-details guidance documents reducing steps to add items to cart: https://squareup.com/help/us/en/article/8634-customize-item-details-settings
- This implementation retains **one order-level discount at a time**. It does not adopt Shopify's per-item-discount behavior, tax policy, or external payment integrations.

## Source QA evidence
- Two random disposable PostgreSQL QA databases with migration/preflight, full native suite: **139 PASS, 0 FAIL, 26 SKIP** (SKIP is not PASS); TypeScript and Vite/API production build PASS.
- Isolated private media API/RLS test: **5 PASS, 0 FAIL**; operations safety: **18 PASS, 0 FAIL**; production dependency audit: **0 vulnerabilities**.
- Full Chrome browser suite in **17/17 PASS** independent disposable-DB batches, **33 specs**. Layout test covers 1360/1280/1120px desktop, 390px mobile, eight compact quick-add tiles, right checkout not containing customer picker, checkout button visibility, and long item-list internal scroll. Discount regression covers empty defaults, fixed/percent switching, mutually exclusive values, zero discount reset, invalid >100% blocking, invoice receipt and persisted discount.
- All tests local; no GitHub Actions/CI. Visual validation with real merchant account and hardware scanner/printer remains separate.
- Production release must pass exact-SHA GitHub sync, encrypted R2 PostgreSQL+media backup + independent restore, Docker Compose overlay validation, app readiness, DB/RLS and current image check. Source presence alone is not proof of deployment.
