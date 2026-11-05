# 12 — Evolution to all business types (NOT part of V1)
## Principle
Historical free-text invoice lines are immutable self-contained snapshots (description, qty, unit price, total). Future catalog_id/product_id nullable and stock references apply ONLY to new stock-enabled sales. No back-calculated inventory or rewrites to old bills.

## Incremental upgrades AFTER successful billing pilot
V1.1: optional partial payments and customer receivables (separate ledger, exact arithmetic), improved accounting, optional staff-shift cash reconciliation.
V2: catalog, SKU, barcode, unit, products and purchase/stock ledger. Stock deduct only for new sales after activation; stores opt in. Inventory not enabled automatically for old shops.
V2.5: multi-branch and inventory transfer, cost accounting and expense module with owner approval.
V3 vertical plugin contracts built on proven sale/stock APIs.

## Future vertical map
- Grocery/supermarket: product catalog, barcode, returns, weighted items.
- Clothes/shoes: size/color variants, exchange.
- Pharmacy: batch, expiry, prescriptions, applicable drug and fiscal rules.
- Restaurant/cafe: menu, table/KOT, split bill, kitchen workflow.
- Mobile/electronics: IMEI/serial, warranty, repair.
- Hardware: meter/feet/kg conversion, quotations.
- Wholesale: tiered prices, partial due, delivery, sales rep.
- Salon/services: appointments, staff service commissions.
- Bakery: recipes/BOM and production.
- General services: invoice without stock, current V1 remains usable.

## Future interface seam to introduce now (minimal)
Keep 'invoice_lines' immutable snapshots independent of catalog; one internal 'Billing.post()' command; tenant-safe role and subscription gates; versioned receipt renderer. **Do not implement plugin manager, catalogue tables, generic JSON plugins, inventory migration or dormant business UIs in V1.**

## Activation gate
Demand-backed vertical work only after 2–3 real stores complete UAT; each vertical requires sample receipt, tax/fiscal eligibility, exact feature acceptance and tenant-bound tests. New vertical modules cannot bypass central sale/permission/audit.
