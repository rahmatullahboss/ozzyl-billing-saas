# Saved Products, Branding and Multi-Paper Printing — 2026-11-05

This upgrades the SAME public Ozzyl Billing SaaS. No Hono migration, inventory, stock deduction, warehouse or purchasing changes in this release.

## Owner workflow
- Sidebar > পণ্য তালিকা: add a reusable product/service name, optional SKU and price; later edit or disable it. Active products appear in bill-line selector. Free-text items remain possible. Prices can be adjusted per bill; historical invoice line totals remain unchanged.
- Sidebar > দোকান ও বিল ডিজাইন: display name, address, phone, optional PNG/JPEG/WebP logo, receipt footer and default paper size.
- Cashiers can select active saved products but cannot create/edit them or modify shop branding.

## Receipt printing
- A4, A5, Letter pages use named CSS page sizes.
- POS 58mm and 80mm use thermal-appropriate layout width; user must choose matching roll paper in printer driver/browser print dialog.
- Browser Print / PDF dialog (not proprietary silent printing), with paid total, invoice number, logo, contact, item description, qty, unit rate and totals.
- NBR warning sentence removed from printed receipt UI; NO governmental approval claim was added.
- Hardware cutter, Bangla fonts and real receipt paper still require physical printer tests.

## Data protection
- SQL 005_catalog_receipts.sql adds catalog_products with forced PostgreSQL RLS and explicit app-role grants; shop receipt fields are additive.
- API: GET/POST shops/:shopId/products; PATCH products/:productId; GET/PUT shops/:shopId/receipt-settings.
- Owner-only mutations, tenant isolation, bounded/validated logo raster data. SVG and HTML logo input rejected. No invoice data deletion or rewriting.
- Reprints use current branding; original invoice lines and money remain immutable.

## Local proof
- 9 unit/API/PostgreSQL tests, 6 Chromium browser E2E, TypeScript, build and restore drill PASS.
- Chromium tests checked saved item billing, logo/branding, sticky sidebar, print layout selection, and actual A4/A5 PDF page size.
- Product/branding checksum parity verified in isolated PostgreSQL restore; production dependency audit showed 0 reported vulnerabilities at test time.

## Research
- MDN CSS printing: https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Media_queries/Printing
- MDN @page size: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40page/size
- Shopify receipts customization: https://help.shopify.com/en/manual/sell-in-person/shopify-pos/receipt-management/managing-receipts

## Production gate
Take encrypted R2 backup and verify restore BEFORE applying additive migration. Local non-force main merge and retest, then build canonical Docker production image and recreate only billing app; never alter other projects. The separate unfinished Hono Workers candidate must remain isolated. Verify the live public site, default print formats, private PostgreSQL and post-deploy R2 restore.
