# MUS-02A — A00 Integration and QA Handoff (15 November 2026)

Repository: `rahmatullahboss/ozzyl-billing-saas`
Issue: #37
Branch: `task/mus-02a-canonical-billing-20261115`
Base: `a32fa4781cf326df990640a14c8e385f0897c852`

## Implemented, without replacing any canonical writer

1. The POST bills and tracked orders paths now accept optional `sellingUnitId` and `sellingPriceMode` while retaining all legacy clients.
2. Selected units are resolved inside the original tenant-scoped posting transaction. The selected product row is locked `FOR UPDATE`, the unit row `FOR SHARE`, in sorted product/unit order. The quote comes from MUS-01's pure BigInt pricing helper. A client price is only a stale-quote assertion and cannot authorize a different wholesale price. Cashiers cannot self-authorize wholesale; OWNER only until a separate reviewed permission contract exists.
3. The invoice-line INSERT records server-quoted unit identity/code/version, quantity, original factor, unit price and tier, and base-stock units. Legacy lines use the unchanged INSERT contract.
4. Existing `order-stock-engine.ts` uses the original line's factor for immediate SALE, reserve, partial/full handover, reservation release, partial/full returns and physical restocking, including the partial-return read-only preview. All original transaction, movement, refund and idempotency writers remain authoritative.
5. Existing receipt/order DTOs and POS58/POS80/A4/A5 print presentation show the sold unit without recomputing money. The legacy product `unit_code` remains unchanged and is never used to reinterpret a multi-unit invoice.
6. An opt-in `GET /api/shops/:shopId/selling-units/scan/:code` resolves active unit barcodes within the tenant and fails closed on conflicts. Legacy `/products/scan` is unchanged, avoiding an old client silently selling a box as a piece.
7. No changes were made to supplier cost, COGS, coupon, tax, discount, commission, financial event or reporting algorithms.

## Exclusive migration work required from A00 with MUS-01

This implementation deliberately DOES NOT create a numbered migration or edit `src/migration-manifest.ts`. Those are A00-owned and the main branch does not yet contain the MUS-01 schema.

Resolve the final `product_selling_units` table names with MUS-01 (the current proposal uses `id,shop_id,product_id,code,label,base_units_per_unit,retail_price_minor,wholesale_price_minor,wholesale_min_quantity,barcode_code,active,version`). Add tenant RLS (FORCE) and require same-tenant product/unit identity, active/current quote checks, versioning and immutable pricing history.

Add to `invoice_lines` (names consumed by this branch): `selling_unit_id UUID NULL`, `selling_unit_code TEXT NULL`, `selling_quantity NUMERIC(12,3) NULL`, `selling_factor BIGINT NULL`, `selling_unit_price_minor BIGINT NULL`, `selling_price_tier TEXT NULL`, `selling_unit_version INT NULL`, `base_stock_units BIGINT NULL`. New selected-unit lines need all fields; pre-existing legacy lines remain NULL. A00 should enforce at least:
- `(shop_id,selling_unit_id)` composite foreign key with the authoritative MUS-01 unit table (where a matching unique key exists).
- `selling_quantity=quantity`, `selling_unit_price_minor=unit_price_minor`, `base_stock_units=selling_quantity*selling_factor`, positive integral base units within the stock limit, and tier in `RETAIL/WHOLESALE`.
- No application `UPDATE` grant for historical snapshot columns; prohibit mutating them through the existing restricted issuer and dedicated immutable-column trigger, while preserving the stock engine's existing `UPDATE(delivered_quantity,reserved_pieces)` privileges.
- Unique active barcode/QR ownership and collision prevention across unit codes and existing catalog manufacturer aliases; no cross-shop resolution.

**Do not apply this schema until A00 has reconciled MUS-01's final API, database permissions and migration manifest.**

## QA evidence and explicit holds

- Local scoped MUS-01 + MUS-02A quote, stock/concurrency, order-security/return-guard/schema, barcode and receipt-cut tests: **60/60 PASS** (Node 22 / tsx).
- Local `npm run typecheck`: **PASS**, zero TypeScript diagnostics.
- Re-run after all source changes on this task branch before A00 merge; none of these checks represent selected-unit PostgreSQL integration certification.
- Local `git diff --check`: **PASS**.
- Existing isolated PostgreSQL 18 Order credit V1 test on 127.0.0.1:55502: **BLOCKED before any test SQL was applied** by existing namespace mismatch: database `029_pharmacy_mode.sql` vs source `029_catalog_measured_units.sql`. Do NOT bypass `assertMigrationNamespaceCompatible` or rewrite the database history. Reconcile separately or provision a fresh, unique, disposable local PG18 QA database.
- Selected unit invoice POST, credit order, partial handover and return end-to-end native PG18/RLS/uncertain COMMIT/concurrent checkout tests are **HOLD** until MUS-01 schema + A00 migration and QA instance exist.
- Current web/native-camera unit picker and saving scanned unit IDs are a **MUS-03/A00 integration dependency**; this branch supplies server API and print contract but does NOT activate the legacy scanner route for boxed units.
- Wholesale beyond OWNER requires A00 to freeze an explicit effective-permission contract; cashier and stale privilege stay deny-by-default.

## A00 merge/release checklist

Review shared files `src/app.ts`, `src/order-delivery-repository.ts`, `src/order-stock-engine.ts`, `src/stock.ts`, `shared/order-delivery-contract.ts`, and print consumers against concurrent agent branches. Freeze selected-unit API and migration. Run actual atomic PG18 scenarios and RLS with the exact combined candidate SHA. Verify commissions, rebates, coupon/tax/discount, COGS reports, legacy Piece/KG/Litre, customer credits and refunds, replay after uncertain COMMIT, and no duplicated stock movements. Do not merge or deploy MUS-02A alone.

## Example invariant

Two cartons received at 120 base pieces each => 240. Selling one carton (120), one box (12) and 3 pieces consumes exactly 135, leaving 105. Unit retail/wholesale prices remain independent, exact integer poisha; a box price is not derived by division from 12 piece prices.
