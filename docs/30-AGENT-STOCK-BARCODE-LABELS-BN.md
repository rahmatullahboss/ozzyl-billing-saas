# Agent — Product Stock, Barcode & QR Labels (Ozzyl Billing SaaS)

**Project:** rahmatullahboss/ozzyl-billing-saas
**Language of all progress/final reports:** বাংলা
**Task type:** Implement and verify real features, not just planning.
**Owner instruction:** Single existing PUBLIC SaaS, NOT a separate MVP, staging product or demo app. Keep existing receipts/billing and production sales reliable. Work in your own local Git worktree/branch, independently of the ongoing invoice/printing agent. No GitHub Actions or mandatory PR.

## IMPORTANT: coordination / where to start
1. Locate the existing repository under /data/pos/ozzyl-billing-saas. Read AGENTS.md, README.md, docs/29-CATALOG-PRINT-DESIGN-BN.md, sql/005_catalog_receipts.sql and existing code/tests.
2. **Your base must be the commit on main that contains migration 005_catalog_receipts.sql and the ProductCatalog + BrandingSettings UI.** The other agent is completing and merging those first. If your main lacks these, report BLOCKED ON BASELINE instead of writing a competing product-catalog implementation.
3. Create a NEW isolated worktree and feature branch, e.g. feat/stock-labels-agent. Do not modify the other agent's worktree or its in-progress printing CSS. Never cherry-pick the incomplete Hono Workers branch.
4. Own the NEW stock/barcode feature, its own migration (e.g. sql/006_stock_barcodes.sql), components, tests and documentation. For changes required in shared src/app.ts / web/main.tsx / src/migrate.ts, keep diffs focused/minimal and merge only AFTER reviewing the latest local main.
5. Do not mutate real production records for development. Use the separate synthetic QA PostgreSQL and Mailpit. No prod deployment, production migration, R2 or Cloudflare change without the owner's separate authorization. Local tests -> reviewed non-force merge to main when compatible -> GitHub private source backup if authorized; keep Actions disabled.

## Product objective
The owner can create/edit a saved product and specify how many PIECES are in stock; sell/scan that product; generate a **fast-to-scan conventional 1D BARCODE** for retail barcode scanners; optionally generate a separate QR CODE for mobile cameras; print as many labels of the same product as its current stock count, e.g., six pieces => six labels. Also support selecting multiple products and printing batches of per-product copies.

**Label size is NOT fixed to 38 × 25 mm.** The label printer user chooses a paper/label size, like choosing A4/A5/POS for receipts:
- Presets: 38 × 25 mm, 40 × 30 mm, 50 × 25 mm, 50 × 30 mm, 50 × 50 mm, 60 × 40 mm, and a sensible 100 × 50 mm option.
- **Custom Width (mm) and Height (mm)** with validation and a true-size preview. A user saying "50 mm label" can choose 50 mm width and any suitable height. Do not assume 50 × 25 is the only 50 mm format.
- Persist preferred size **per shop** and allow one-time override for each print job; include gap, margins and optional columns/layout for compatible sheet/roll printers as needed.
- On the print dialog, show selected label dimensions and advise choosing exactly the same size in the printer/driver.
- Browser Print/PDF must work; do not require paid native adapter. Printer-specific ZPL/ESC-POS support can be optional later, not a prerequisite.

## Data and stock invariants (high priority)
- Extend the existing catalog. Keep name, optional SKU and sale price. Add initial stock quantity / current on-hand pieces and track-stock setting. Existing product rows must migrate safely without arbitrary stock assumptions; default to untracked or explicitly zero with clear UI, not a fictional nonzero stock.
- Provide owner-only Stock In / Stock Adjustment (add, remove, correction with reason) recorded as immutable auditable movement history. Cashier can view available stock but cannot silently change stock or product identity.
- Purchases, warehouse transfer, supplier/AP and profit accounting are NOT in scope.
- Link sold invoice lines to a real product ID **only when selected/scanned**; free-text lines continue working and MUST NOT reduce stock. For tracked piece-stock products, enforce appropriate whole-piece quantity and prevent negative stock.
- Sale and stock decrement MUST happen in the SAME PostgreSQL transaction as invoice posting, with idempotent bill retries. A duplicate POST, refresh, concurrent cashiers, or timeout retry must NEVER double-deduct stock.
- OWNER void must reverse applicable stock changes **once** with an auditable reversal; no double restock on replay. Do not alter historical invoice total or past unit prices when product master is edited.
- Scanned product lookups and barcode operations must be tenant-scoped. Keep PostgreSQL forced RLS, server-side RBAC, parameterized queries and existing security/finance tests.
- **Printing barcodes is NOT a stock movement.** Printing six copies must not decrement stock. Copies are labels for existing pieces, not a stock adjustment.
- Protect against concurrent stock overselling, conflicting updates and overflow. Show a clear Bengali "insufficient stock" notice with available quantity when needed.

## Barcode/QR identity and scan reliability
- **Default type: Code 128 (1D), scanner-friendly.** It should be a short, permanent numeric/alphanumeric product code, not a long UUID, URL or verbose JSON. Prefer a globally unique compact numeric internal code with a database-backed unique constraint; let the barcode library calculate the proper Code 128 checksum. Do not expose personally identifying data in the code.
- Scanner keyboards should work by typing the code and Enter into a dedicated POS scan input. On successful scan, select the correct current-shop product and append/increase one invoice line quantity. Never select another shop's product.
- Distinguish a merchant-entered manufacturer GTIN/EAN/UPC from an INTERNAL Code 128 ID. Do not invent/claim official GS1 GTINs, or encode arbitrary IDs as official EAN-13. If an existing EAN/UPC field is supported, validate its format/check digit.
- 203 dpi and 300 dpi printers: calculate narrow bar/module size in printer dots and avoid fractional-dot anti-aliasing. Prefer vector SVG with crisp integer modules and no unnecessary gradients; SVG-to-PDF must remain sharp. Offer a simple preview of a 203 dpi equivalent.
- **Quiet zones mandatory** (10× narrow module on both sides for Code 128 as conservative guidance); preserve contrast black-on-white and adequate bar height, human-readable ID, and avoid truncation, clipping, squeezing the barcode to fit or excessively small text.
- The physical label must fit. If product title, price and barcode cannot all fit a 38×25 label at scan-safe dimensions, prioritize the BARCODE and its human-readable code; truncate only the title, not barcode/quiet zone. Provide a warning / offer larger size if scan-safe print is impossible. Do not falsely promise 100% first-scan on every machine.
- QR optional: generate compact product code or URL appropriate for a mobile camera (but don't leak customer/store private data). Include proper QR quiet zone (at least 4 modules) and adequate module size. Keep 1D default prominently selected.
- Research suitable open-source MIT/Apache libraries (e.g., JsBarcode/BWIP-JS for 1D, QRCode for 2D); inspect license, package health and bundle size. Do not copy proprietary paid print-adapter code or vendor core.

## Label generation and batch printing
- Product action: "বারকোড / লেবেল প্রিন্ট" opens an interactive preview with: 1D/QR switch, paper size preset/custom mm fields, print count, include title, selling price, SKU/ID choices, print button and Cancel.
- **Default count is current available stock pieces** for a tracked item (6 stock => 6 copies; 10 => 10). User may explicitly change count for relabeling; show confirmation when exceeding stock, because labels are NOT actual inventory counts.
- For an untracked product, default count 1 and require manual number. For stock zero, show 0 and require explicit override to print.
- Batch: select multiple products; queue e.g. A×6 + B×10 => 16 labels, each with correct individual barcode and product identity. Prevent accidental duplicate job submissions; show job summary and printable sheets/roll layout.
- Support 1 label per thermal roll page and configurable grid for A4/A5 sticker sheets, with proper label gaps. For custom label sizes use safe, validated print CSS / @page declarations; do not silently scale across printer types.
- Provide "Print" using browser dialog and downloadable print/PDF option if feasible without adding complex infrastructure. If generated printable PDFs, verify dimensions and black/white barcode rendering.
- Barcode code stays **the same per product** across multiple copies unless future per-unit serialization is explicitly designed; do not accidentally generate six distinct product identities for six labels.

## UI and roles
- All user-facing UI text in clear Bengali, matching the existing React/Vite style. The owner's Product Catalog will gain initial stock, current stock, stock adjustment and print-label controls. Cashier Billing UI gets scan input and item lookup.
- Owner-only stock adjustments/label templates; cashier may scan and sell. Avoid clutter on the main invoice print view; **your label printing CSS MUST NOT alter the receipt @page A4/A5/POS print styles** owned by the other agent.
- Keep Owner Access and Logout sidebar stable. No new unrelated dashboards.

## Tests & evidence — required before reporting DONE
1. Real PostgreSQL tests on separate QA database: stock initialization, movement history, owner/cashier ACL, RLS cross-tenant block, tracked vs untracked/free-text sales, concurrent sales, idempotent retry, owner void reversal exactly once, no negative stock.
2. Code 128 and QR generation tests: stable identity, check-digits where applicable, scanner decode roundtrip, no long payloads, 203/300 DPI legibility constraints, quiet zone geometry and black/white contrast.
3. Chromium Desktop/Mobile E2E: create a product with 6 pieces, print 6 labels on 38×25; choose 50 mm CUSTOM width and a chosen height, print 10; batch multiple products; scan barcode into a bill; successful checkout reduces stock by the sold quantity but **label printing alone does not**.
4. PDF page box / print CSS dimensions for 38×25 and custom 50×30 (and at least one larger preset); browser preview must match selected width×height, with no clipped bars.
5. Independent PostgreSQL backup/restore still includes all new stock/movement/barcode data and forced RLS. Run npm run verify:release-local, typecheck/build, dependency audit; preserve existing unit/browser tests.
6. For true "first scan" performance: **physical barcode scanner and 203dpi/300dpi printer UAT is necessary**. Produce a realistic paper test plan instead of claiming it passed without hardware.

## Deliverables
- Working branch and commit SHA, migration 006 (additive), API, UI, label print CSS, tests, documentation and a concise Bengali verification report.
- Explicit list of what passed locally and what still needs real device testing.
- Maintain backward compatibility with the live SaaS's existing invoices, saved products and receipt branding.
- No user secret, credentials, API key, customer data or actual barcode labels containing private information in Git.
- At completion, coordinate integration into canonical local main; do not force push or clobber another agent's receipt design / Cloudflare Workers candidate.

## References for implementation review
- GS1 barcode placement / quiet zones and print contrast:
  https://www.gs1au.org/resources/how-to-guides/creating-and-printing-barcodes
  https://www.gs1us.org/upcs-barcodes-prefixes/how-to-use-your-upc-barcodes/place-barcodes-on-products
- Custom paper dimensions: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40page/size
- Printing style sheets: https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Media_queries/Printing

**Final acceptance statement must answer:** "Can a shop owner create a product with 10 pieces, select 38×25 OR 50 mm custom size, print ten Code 128 labels that a normal POS scanner reads, and have a scanned sale subtract exactly the sold quantity once?" If any clause is unverified, say exactly which one and why.
