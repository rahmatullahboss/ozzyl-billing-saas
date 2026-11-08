# Ozzyl Billing — Next Lean POS Phase (CSV Import + Guided Onboarding)

**Status: APPROVED NEXT-SCOPE DESIGN / NOT IMPLEMENTED.** The 8 November 2026 POS Wave 1 source and production release are complete; do not treat this plan as a deployed feature.

## Why next
The owner wants dealer-friendly onboarding and faster cashier workflows while keeping the fast Fastify/React/PostgreSQL billing system light. Imported products make first-time shop setup easier; guided onboarding reduces support cost. Do not add purchase orders, supplier accounting, offline billing, multiple warehouses or unrelated POS features without new owner approval; AGENTS.md explicitly excludes these from V1.

## P1.A — CSV product bulk import
- Owner-only, current shop context; CASHIER denied. Build within existing Product Management page using real API, not fake frontend state. Zero dealer program data flows.
- CSV UTF-8 with BOM support; header mapping template; columns `name,sku,barcode,unit_price,track_stock,initial_stock,cost_price,category` where fields are optional only as appropriate.
- Owner downloads documented sample CSV. Preview validates 100% locally and again on server; show row index, normalized name, SKU/barcode, parsed money in minor units (no float), optional stock, category, clear row errors. Max 250 rows per request and an appropriate capped raw byte size; UTF-8+quoted comma/escaped quote fields, reject formulas in exports; do not eval spreadsheet expressions.
- Canonical API should be `POST /api/shops/:shopId/products/import` with idempotency-key required, body exact hash, tenant-scoped OWNER, active subscription, single PostgreSQL transaction, unique SKU/barcode checks within own shop and CSV; one of (all rows committed exactly once) or (zero rows). No partial hidden import, no duplicate products on retry/concurrent submissions.
- Import an existing product with same SKU/barcode should **fail clearly**, never silently overwrite prices or stock. Import new category only with explicit owner consent, or require category already exists for V1.
- Creating tracked stock must produce the canonical initial stock movement and immutable audit, matching normal product creation. No negative stock or reserved-stock bypass; no financial receipts/payments created. Use existing product/catalog service where feasible, not a parallel write engine.
- Performance test with 1, 50 and 250 rows; deterministic 409 on duplicate, no write to other shop, and normal scanner immediately sees imported barcode.
- Source-only changes first in isolated GitHub task branch and local QA. Full release/backups required before production.

## P1.B — Guided shop onboarding
- Owner sees compact checklist: `ব্যবসার তথ্য`, `প্রথম পণ্য`, `প্রিন্টার/রসিদ পছন্দ`, `ক্যাশিয়ার আমন্ত্রণ`, `প্রথম বিল`. Deep-link to existing pages; do not create another dashboard.
- Completion derived from real shop data and existing endpoints, with no mocked green checks or forced visit tracker; label steps clearly optional where appropriate.
- No extra compulsory fields during signup, no lockout of regular billing, no new permissions, no new subscriptions or payment claims.
- Dealer portal may link to merchant setup help in the future, but dealers cannot see POS sales/customer data or modify merchant settings.
- Bengali labels, keyboard navigation, 360px mobile, fast initial route; request independent UX QA.

## Ownership & implementation order
1. Inspect current product create service / stock engine / catalogue SQL and existing RLS; freeze POST import contract. Preserve existing migrations, money/stock and audit.
2. Backend atomic import & schema validation with exact idempotency tests; if new migration needed, unique forward migration coordination on latest main.
3. Owner UI template/upload/preview/results and accessible errors; no UI claims before backend support.
4. Guided onboarding with existing settings/products/staff/receipt routes; no duplicate workflow.
5. Run local typecheck, full backend/role/tenant/stock + Chrome, synthetic restore; gated release separately from the already-deployed Wave 1.
