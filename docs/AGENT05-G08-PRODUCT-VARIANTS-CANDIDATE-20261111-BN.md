# Ozzyl Billing Agent 05 — G08 Product Variants candidate (2026-11-11)

Status: TASK-BRANCH SOURCE IMPLEMENTED + disposable PostgreSQL18/Chromium tests PASS. **NOT main, NOT live, NO production schema or merchant stock changes.**

## Repository authority
- Repository: rahmatullahboss/ozzyl-billing-saas; branch task/agent05-g02-g07-g08-20261111.
- Latest integrated main: 886f41279ab866875d4c3dc660b9c1116183f802 (I18N/UX responsive QA); task-branch-only reconciliation, no main merge. Post-reconciliation G08 Chrome 2/2 PASS, G07+G08 combined PostgreSQL 3/3 PASS and TypeScript PASS.
- A00 alone owns release authority: forward-only migration allocation, merge, production deploy. Do not unilaterally reserve 060 after Dealer 056-058 and Consent 059 candidates.
- Schema proposal: docs/agent05-candidates/g08_product_variants_unnumbered.sql, deliberately unnumbered and NOT added to migration manifest.

## Implementation / reuse
- Existing catalog_products is the sole physical/reserved stock and SKU authority. An inactive, untracked, zero-stock parent product is marked variant_parent=true; parent is never sellable.
- Every size/color child is an ordinary tracked catalog_products row with its own shop-normalized SKU, generated internal barcode, unit price, integer base-unit opening stock, physical and reserved quantities. The new catalog_product_variants relation only records immutable shop-parent-child identity and size/color.
- Normal POS checkout, tracked order, handover, reservation, supplier receiving, stock adjustments, stock labels, refund, partial return and void operate on the child product_id and existing stock ledger. No second checkout, barcode, purchasing, return or inventory engine.
- Immutable invoice lines retain child description including size/color, unit, price and child product ID. Historical invoices are not rewritten.
- A group and child can be created by OWNER with active subscription, transactionally checked authorization, idempotent replay hash, shop-scoped RLS and audit. Duplicated normalized option/SKU is rejected atomically.
- PostgreSQL composite shop-parent and shop-child FKs, FORCE RLS, immutable parent/child identity triggers, app SELECT+INSERT only for relation; no UPDATE/DELETE.
- Cashier read shows active variants only, without owner-only cost. Inactive variants appear to OWNER; existing scan endpoint enforces tenant and active filters.
- New components: src/retail/product-variant-routes.ts, web/retail/ProductVariantManager.tsx, gated src/app.ts and web/StoreTools.tsx changes, tests/product-variant-api.test.ts, browser-tests/product-variant-manager.spec.ts and two localhost-only QA harness scripts.
- UI reuses existing React/Vite shared Capacitor source, is Bengali/English, and supports 390px and 320px widths.

## Safe default-OFF controls
- Server ENABLE_G08_PRODUCT_VARIANTS=true required to register routes.
- Client VITE_ENABLE_G08_PRODUCT_VARIANTS=true required to show variant manager; build-time only.
- Both remain OFF by default. Do not activate until A00 registers, deploys and verifies the unique numbered SQL migration.

## Isolated validation evidence
- npx tsx scripts/agent05-variant-pg-qa.ts: PASS 1 integration suite using PostgreSQL 18.6. Canonical 51 migration files applied then safely replayed; unnumbered G08 proposal applied only in disposable database without any schema_migrations registration; cleanup DROP after QA.
- Integration asserts two shops + RLS, OWNER/CASHIER, concurrent duplicate size/color, SKU uniqueness, cross-shop identical SKU allowed, independent generated barcodes, opening stock ledger, scanner, ordinary cashier sale, invoice receipt, owner void with stock restoration, tracked reservation + handover + inspected partial-item return with restock, sibling stock unaffected, immutable variant SKU, and non-sellable grouping parent.
- npx tsx scripts/agent05-variant-browser-qa.ts: PASS two Chromium E2E specs on disposable PG18. Owner signup, group/variant creation, SKU/barcode, existing POS checkout deduct 10 to 9, responsive modal 390/320px, English language switch; additionally load-more groups, load-more variants and selecting a newly created parent beyond the initial page.
- Tests above are not signed Android, barcode-printer hardware, POS58/80 printing or production certification.

## A00 HOLD/remaining acceptance
1. Reserve unique immutable forward-only migration number after Dealer/Consent and new main changes; review DDL/RLS grants, migration lock/index cost, checksum, replay, backup restore/failback and production-copy gates.
2. Verify no interaction with Agent11 Pharmacy/FEFO and Agent10 printer/scanner. Existing hardware UAT must prove every variant barcode prints/scans on 38mm label/Capacitor Android.
3. Cross-combined regression on exact A00 SHA for supplier receiving, weighted units, partial returns, stock reservation, old catalog SKU, cash shift, Web/Android bilingual/responsive. No background task claimed.
4. Previous fixed 100-group/1500-variant truncation is closed in this task branch by seek-based pagination: groups ordered (name,id), variants ordered (created_at,product_id), default 20/max 50, independently loadable pages and direct parent lookup. PostgreSQL microseconds are preserved in opaque cursor to prevent duplicate rows. Exact PG18 test enumerates 121 groups (including 15 groups with 120-character Bengali names) and 1508 child variants without duplicates or omissions; UTF-8 encoded cursor values above 512 characters also pass; new Chromium paging E2E PASS. GROUP cursor max 1024 encoded characters covers long Bengali names without truncation, and variant cursors preserve all six PostgreSQL timestamp fractional digits. Still require A00 large-merchant device/performance UAT. Group name/variant identity intentionally immutable once children exist.
5. G07 remains its own separate default-OFF, unnumbered candidate. scripts/agent05-combined-inventory-pg-qa.ts applied both unnumbered candidates ONLY in disposable PG18 and ran 3/3 integrated suites PASS, including a variant child Cycle Count approval, subsequent POS sale/void revision updates and stale count fail-closed. Existing seven focused inventory suites 36/36 PASS and default-OFF POS core 8 stock guards + 18 ops PASS. Prior Finance Cash Shift E2E failure and full test serial timeout remain open.
6. No main merge, production deploy, production migration, R2 modification, live merchant stock/payment write or signed Android build by Agent05.
