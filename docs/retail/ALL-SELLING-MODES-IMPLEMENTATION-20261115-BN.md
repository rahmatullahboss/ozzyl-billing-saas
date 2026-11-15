# Ozzyl Billing — All Selling Modes: source-backed implementation plan
Date: 2026-11-15. Existing same-VPS release: main b9e999a; schema 72. This is a forward-only change plan; do not mutate production or historical financial rows until exact source and scoped QA pass.

## Observed existing behavior
- `sql/029`, `shared/quantity-units.ts`: one exact base-stock count per product (PCS/grams/ml/mm), sale per original product's single `unit_code`.
- `shared/purchase-pack-conversion.ts` and `src/retail/purchase-routes.ts`: independent purchase carton label, factor, partial receiving, supplier AP/return. This is **not** a reusable selling UOM.
- `sql/081`, `src/retail/smart-scan-routes.ts`: `SINGLE_PACK`, `MIXED_BOX`, `SHELF_BIN` are selection labels only; current production Smart Pack flag unset; they are not pack-priced inventory or true multi-SKU bundles.
- `web/BillingWorkspace.tsx` and `src/app.ts`: one price and one sell UOM per catalog item; checkout stock math comes from canonical `src/order-stock-engine.ts`; recorded invoice lines have no pack factor snapshot.
- `src/retail/refund-repository.ts` and `src/stock.ts`: full refunds and voids reverse actual recorded stock movements, so one-source accounting is a good base.
- NexoPOS local `/data/pos/retail-pos-saas` has `ProductUnitQuantity` per-unit prices/barcodes/stock, POS `ns-pos-units.vue`, `ProductService::convertUnitQuantities` with float conversion history. Study capabilities, **do not copy GPLv3 code**.

## Phase P0 implemented in source (not yet live)

- SQL087: additive tenant-scoped `product_sale_units`, immutable integer base factor/barcode per price identity; invoice price mode/label/factor/base count snapshotted. No historical invoices rewritten and no extra stock/payment writer.
- Owner catalog `Box / Unit` page: arbitrary names (Piece, Strip, Pack, Box, Carton, Dozen, Case, Set), factor and retail/wholesale prices, Code128 barcode labels. Cashier can read active units without seeing owner wholesale configuration; only Owner can set up or use explicit per-unit wholesale checkout.
- Billing Counter: separate product + unit selection, pack scanner, native batch scans, exact pack quantity, role-checked retail/wholesale pricing, immutable audit/idempotency; normal base-unit product remains untouched. Pack Hold and credit/delivery flows are deliberately **disabled** until they preserve pack snapshots and quote pricing end-to-end.
- Full refund, void and RI06 verified gross margin compare original physical base quantities, not pack count.
- Test evidence in local disposable PG18 (no production writes): 73 migrations first-run, 0 replay, two tenants + three roles, box retail/owner wholesale, 1 Box+5 PCS =17 PCS stock, replay, receipt, void, full refund, unit deactivation and price drift. Scope: `scripts/verify-sale-unit-disposable-qa.ts`. Release-source lineage/recovery guards: 62/62 PASS.
- **Not yet implemented/activated**: physical sealed vs loose stock split, mixed-SKU priced bundle, tier price breaks, POS scale PLU, pharmacy lot/expiry, warehouse transfer, pack-aware tracked-credit/partial delivery, signed merchant UAT. These remain separate major implementations, not synonymous with generic unit labels.

## Target capability inventory
| Priority | Capability | Source evidence | Required implementation | Acceptance |
|---|---|---|---|---|
| P0 | PCS/Strip/Pack/Box/Carton/Dozen/Case/Pallet and arbitrary nested factor | Missing reusable sales UOM | Product sale unit per shop/product, immutable integer base factor, owner price + optional wholesale minor, unique barcode, active status | 1 carton=10 box=120 PCS; price/stock correct |
| P0 | Scan sales UOM and exact invoice factor | Scan only resolves product or Smart Pack selection | Unit barcode resolves specific unit + price; checkout validates price/factor inside transaction; immutable line snapshot | Wrong shop, stale unit, replay, stock shortage denied |
| P0 | Different UOM price vs basic product price | Product has one unit price | Separate line identity and no merging across UOM; preserve normal discount and receipts | 1 box + 5 PCS deduct 17 while using two prices |
| P1 | Piece/pack price lists and quantity-tier wholesale | G11 pricing is per base product | Versioned price list selection with explicit precedence, no silent loyalty/coupon stacking | Owner-configured tiers, no financial rounding drift |
| P1 | Physical sealed-vs-loose packs | Not represented in one base-stock ledger | Optional sealed units + loose materialized balances, PACK_OPEN/BUILD/DAMAGE immutable paired ledger; invariant no double count | Open box, sell 7, build only if 12 loose remain |
| P1 | Mixed SKU composite bundles, hamper, kits | Smart Pack MIXED_BOX chooses one SKU | Separate BOM and atomic component reservation/sale, full/partial return component allocation, permanent BOM snapshot | 2+ SKUs deduct once, no oversell or double refund |
| P2 | Grocery scale PLU and price/weight embedded codes | No complete scanner contract | Optional read-only recognized scale vendor profiles, checksum, packed quantity, final server price recalculation | Two independent devices and barcode profiles verified |
| P2 | Pharmacy strip/box/tablet and expiry/lot | Medicine lookup has pack_size only | FEFO batch stocks, retail sale-unit factor, expiry guard, partial returns, per-lot cost | No expired or wrong-lot sale |
| P3 | Multi-location transfers, assembly, GTIN14 case labels, automatic reorder | Not yet established | Reconcile warehouses, logistics and source identity | All independent allocation/race tests |

## Non-negotiable source policy
1. Preserve exact `catalog_products.stock_on_hand` and `reserved_pieces` integer base-unit meaning; never maintain a second shadow aggregate.
2. New selling UOM factor is immutable once sold and historical invoices snapshot ID, label, integer factor, quantity, price and exact base movement. No database backfill of old invoices.
3. Different UOM lines for the same product must not merge silently. Cost and return accounting consult immutable recorded movement, not current factor.
4. The normal immediate bill remains the only Finance/payment writer; *never* introduce direct invoice_payments writer in a unit/bundle service. Advanced credit/delivery, return or exchange needs explicit integration before pack UX is allowed there.
5. Enforce shop-level RLS, authenticated owner setup, cashier read/sale only, immutable audit, bounded quantities, price/race/idempotency defenses. No new feature goes live until actual PG18 and HTTP replay/cross-tenant tests.
6. Existing scheduled backup (03:25 UTC) and watchdog continue independently; **no manual backup gate during development**. Production review checks reusable verified R2 recovery evidence without rerunning whole test suite.
7. Source benchmark only: local NexoPOS under GPLv3; independently implement in Fastify/PostgreSQL/React/TypeScript.
