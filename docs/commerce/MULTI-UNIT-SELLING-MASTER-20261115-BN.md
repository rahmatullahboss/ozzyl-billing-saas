# Ozzyl Billing — Multi-Unit, Packaging, Bundle & Weighted Selling Master Contract

**Date:** 2026-11-15  
**Owner mandate:** implement all applicable selling modes, without replacing the current Fastify/PostgreSQL/React/Capacitor billing and inventory engines.  
**Foundation task branch:** `task/complete-multi-unit-selling-20261115` (from verified GitHub main `b9e999a7657c2dee8281d1a82fe4a713bd851d58`).

## 1. Audit facts and scope

Inspected existing modules: `shared/quantity-units.ts`, `shared/purchase-pack-conversion.ts`, `shared/purchase-receiving-quantity.ts`, `src/stock.ts`, `src/app.ts`, `src/order-delivery-repository.ts`, `src/order-partial-return-preview.ts`, `src/retail/purchase-schema.ts`, `src/retail/stock-alert-service.ts`, `src/barcode-alias-repository.ts`, `web/BillingWorkspace.tsx`, `sql/029_catalog_measured_units.sql`, `sql/030_supplier_purchase_drafts.sql`, `sql/032_purchase_goods_receiving.sql`, `sql/080_product_manufacturer_barcode_aliases.sql`, `sql/081_retail_smart_pack_groups.sql`.

- Existing physical stock is kept as exact integer canonical units: pieces, grams, millilitres or millimetres. An existing product's `unit_code` is its default selling measure, which can represent 1,000 base units (e.g. KG).
- Supplier PO/receiving already maps purchase packs into base stock, including partial receipts. Supplier refunds, owner void, checkout and tracked partial handover/return have their own canonical paths. **Extend those paths instead of creating a new POS or ledger.**
- `product_barcode_aliases` identify the product, not an immutable selling unit + selling price. `OZZYL_SMART_PACK_ENABLED` is independently gated; grouped QR selection is not an inventory bundle.
- The baseline `invoice_lines` has `quantity`, `unit_code`, `unit_price_minor`, `total_minor`, and underlying stock code assumes existing measured UOM conversion. **Do not label units in UI and multiply a quantity client-side as a shortcut.** Unit-specific money/stock snapshots must be atomic in the canonical invoice.
- NexoPOS is a functional comparison, **not a code source**. Existing local NexoPOS GPLv3 files and floats are not to be copied into this proprietary repository.

## 2. Selling modes — acceptance coverage

| Selling mode | Implementation contract | Priority |
|---|---|---|
| Piece / each / single | Normal exact-base sale; original catalog/invoice compatibility | P0 |
| Packet / strip / bag / box / carton / case | Per-product named unit and exact integer base conversion | P0 |
| Dozen / half-dozen / set / pair | Configurable factor and price per selling unit | P0 |
| Nested carton → box → piece | Absolute factor + optional parent hierarchy; no floating conversion | P0 |
| Alternative retail price | Each selling unit owns exact minor-unit price and archived change audit | P0 |
| Wholesale price / min quantity | Server-authorized wholesale tier; no client-trusted override | P0 |
| Unit barcode, QR, PLU | Shop-unique code resolves exact product AND selected unit; fallback legacy product barcode | P0 |
| Fractional loose selling | Exact 0–3 decimal quantities only when canonical base remains an integer | P0 |
| Measured KG/g, L/ml, M/cm | Preserve existing dimension/precision contract | P0 |
| Purchase in one UOM, sell in another | PO factor snapshot, GRN base receipt, selectable sale units | P0 |
| Credit/delivery/reservation | Reserve/handover/return same base quantity once, preserve selected unit snapshot | P0 |
| Discount/tax/commission | Apply existing canonical money policy, no commission rule changes | P0 |
| Price label / invoice/reprint | Display selected unit, pack factor, exact unit price, quantity and historical snapshot | P0 |
| Sealed physical pack tracking | Separate sealed vs loose allocation sub-ledger, reconciling to existing physical total | P1 |
| Break/open box | Sealed-to-loose reclassification, NOT a physical inventory increase | P1 |
| Repack/assembly | Loose-to-sealed move under lock with packing material cost if applicable | P1 |
| Physical damaged/expired packaging | Separate audited loss without double counting stock or refund | P1 |
| Mixed priced combo / gift box | Component recipe snapshot; single sell price; atomic multi-product base deduction | P1 |
| Fixed/dynamic bundle & promotions | Explicit versioned recipe, no negative reserves or phantom bundle stock | P1 |
| Disassemble/reverse bundle | Reconcile components and irreversible consumed packaging correctly | P1 |
| Scale PLU and embedded-weight barcode | Validated GS1/retailer prefixes, unit scale, checksums and bounded decimals | P2 |
| Embedded-price barcode | Recompute/validate server policy, disallow client-supplied trusted money | P2 |
| Pharmacy strip/box/tablet | Product-level unit conversion + batch/expiry/FEFO allocation; never merge batches blindly | P2 |
| Supplier-specific pack size | Vendor receipt factor snapshot, independent from current selling profile | P2 |
| Unit-based low-stock thresholds | Calculate alerts using canonical available base stock and configured factor | P2 |
| Catchweight/variable quantity | Actual weighed canonical quantity and exact money on posted sale | P2 |
| Serial/lot/warranty variants | Do not confuse a product variant, batch, or serial with a selling unit | P2 |

Out-of-scope for automatic activation: production hardware scale validation, regulated pharmacy dispensing, fiscal/EFD claims and a parallel ERP/GL. They require separate evidence and policy.

## 3. Non-negotiable architecture

1. **Canonical stock:** Keep `catalog_products.stock_on_hand` and existing stock movement writer authoritative. A unit profile is an alternate representation of *the same product*. Do not add an independent stock balance for box, packet and piece and count it again in reports.
2. **Unit factor:** `base_units_per_selling_unit BIGINT`, positive and bounded. 1 box = 12 pieces; 1 carton = 120 pieces; 1 KG = 1,000 grams. Every conversion uses BigInt/integer arithmetic. One legacy default unit profile per product inherits current `unit_code` and `unit_price_minor`.
3. **Versioned profiles:** Per shop/product unit code, optional barcode and price-tier rules; explicit active/archive status and immutable audit. Product-level unit code cannot be changed if stock/invoice history exists. Sale uses server-selected locked active unit profile, never a browser-posted conversion/price.
4. **Atomic quote/post:** The server derives `selling_quantity`, `selling_unit_code`, factor, `selling_unit_price_minor`, `base_stock_units`, total and tier, and posts invoice/payment/stock/reservation/audit/idempotency together. Preserve the original sale unit snapshot for returns and reprint.
5. **Historical invoice compatibility:** Existing `invoice_lines.quantity` and `unit_code` are also used for measured stock arithmetic. Extend invoice contract and checkout/pricing/stock readers together. Do **not** write `quantity=1,unit_code=PCS` for a 12-piece box unless stock is separately and authoritatively derived from its immutable factor; do **not** silently divide a ৳149.99 box price into twelve integer piece prices.
6. **Wholesale:** Define retail/wholesale per unit, minimum purchase quantity and owner-configured cashier authorization. Existing discount/commission, tax, coupons, refunds and cost/COGS logic must not be modified by tier selection. Price always in integer minor units, half-up line rounding once according to canonical policy.
7. **Security:** Forced RLS, composite `shop_id` FKs, ordinary app role with minimal DML, exact tenant-scoped barcode uniqueness. Lock product/profile/reservation rows in fixed order; replay same idempotency key does not duplicate movements. Non-privileged app users must not write price history/immutable sale snapshots after posting.
8. **Supply:** Purchase/GRN stores the supplier factor it actually used, independent of later product profile changes. Cost allocation follows existing cumulative fractional receiving and return policy. No retroactive rewriting of posted PO/receipt or invoice.
9. **Returns:** Calculate remaining refundable/returnable *base* units from immutable original handover and return events; restore physically returned units once, release unhanded reserved units once. Preserve displayed selling unit on return receipt.
10. **Sealed stock:** Enable only if needed per product; enforce `sealed_base + loose_base = current_physical_base` with in-transaction reclassification. An open/repack event changes allocation, not `stock_on_hand` or COGS; sale of sealed stock and loose stock draw from respective reconciled allocations. No override of existing reservations.
11. **Bundle:** Snapshot component quantities, chosen unit profiles and total bundle price. Lock components sorted by product ID. Deduct component stock only once on actual handover under current tracked-order model. Partial returns allocate refund through immutable original line allocation, not mutable current product prices.
12. **Web/Android:** Existing shared `web/` and Capacitor scanner/printing flows; native is a device adapter, never a financial writer. Old receipts remain byte/meaning compatible.

## 4. Proposed schema (migration number reserved by A00 only)

Do **not** create a numbered SQL migration from an agent before A00 allocates one. Proposed immutable and mutable tables/fields:

- `product_selling_units` `(id,shop_id,product_id,code,label,base_units_per_unit,parent_unit_id,retail_price_minor,wholesale_price_minor,wholesale_min_quantity,barcode_code,is_default,active,version,created_at,...)`; unique active `(shop_id,product_id,code)`, strict shop FKs. Default profile corresponds to legacy product `unit_code` and must be backfilled idempotently. The default must remain valid for every active product.
- `product_selling_unit_price_events` append-only immutable before/after price, actor, change timestamp, reason. No silent historical price rewrite.
- `invoice_lines` append-only sale unit ID/code, `selling_quantity NUMERIC(12,3)`, `selling_factor BIGINT`, `selling_unit_price_minor BIGINT`, retail/wholesale tier, barcode reference and canonical consumed/reserved base snapshot. Existing records remain valid with explicit legacy fallback, not bulk reprice.
- `product_pack_allocations` & `product_pack_events` for optional sealed/loose movement with row revision, no independent aggregate physical stock. Lock same product physical stock transaction before allocation changes.
- `product_bundle_recipes` / `product_bundle_components` with versioned exact factors, and immutable invoice component evidence on sale. A kit recipe is not a product barcode alias or a stored independent quantity.
- Batch/expiry in existing pharmacy workflow, scale prefixes in owner-configured protected shop settings, not hardcoded global price trust.

**Important:** PostgreSQL check/unique constraints, triggers and permissions must defend against alternate SQL writers; every new tenant table gets ENABLE/FORCE RLS, tenant-isolation negative tests and grant review. Forward + replay + populated-data migration checks are mandatory.

## 5. Existing file ownership / implementation stream

| Stream | Owner scope (non-overlapping) | Required outputs |
|---|---|---|
| **MUS-01** exact unit model / catalog / migration | `shared/selling-units.ts`, unit product routes and schema, reserved SQL migration, catalog editor | Versioned unit profiles, per-unit price+barcode, RLS and migration tests |
| **MUS-02** checkout / barcode / print / Android parity | Existing `src/app.ts`, `src/order-delivery-*`, `src/stock.ts`, `src/barcode-alias-repository.ts`, `web/BillingWorkspace.tsx`, barcode/native adapters | Integrated unit checkout, full/partial delivery & return, snapshot, invoice, exact money tests |
| **MUS-03** sealed physical packs and mixed bundles | Pack/stock transaction service, versioned bundle recipes and relevant existing stock/returns paths | Open/repack/damage, bundle sale and return; atomic PG tests |
| **MUS-04** scale/pharmacy/supplier/alerts | `src/pharmacy/*`, existing purchase/alerts/label modules, scanner validation | Weight/embedded barcode, FEFO unit-aware sale, supplier factor, unit alert |
| **A00** coordination/review/release | Shared migrations, `src/migration-manifest.ts`, shared invoice writer and contested UI files | Conflict resolution, approved integrated SHA, release checklist and live evidence |

Agents may work in parallel on isolated GitHub task branches. A00 owns migrations and shared-code integration; no agent merges/deploys independently. Reuse existing per-slice successful QA evidence. Do not run GitHub Actions/CI.

## 6. Acceptance scenarios (must pass on exact combined SHA)

1. 1 carton = 10 boxes = 120 pieces; receiving two cartons adds 240 physical pieces; selling 1 box/3 pieces/1 carton consumes exactly 135 and leaves 105, not 0 or a double-counted 240 boxes.
2. One box may sell at ৳150.00 while 12 pieces at ৳15.00 each cost ৳180.00; reprint preserves the original chosen unit and charged price after catalog price edits.
3. Wholesale 5 boxes at a configured special unit price requires permitted role/threshold. Cashier forbidden wholesale gets denial and stock/finance remains unchanged.
4. 1 KG rice maps to 1,000 grams; 125 grams can be sold if configured; 0.001 PCS fails before any database mutation.
5. Two scanning codes for one product resolve box vs piece accurately; shared barcode collision across two products/units in same shop is rejected; cross-tenant same code is allowed.
6. Partial payment reserves base stock according to existing policy. A partial handover moves exactly the actually delivered base units. Concurrent retries, returns and void never double deduct/restore.
7. Open one sealed box converts 12 sealed pieces to 12 loose pieces without increasing physical stock or booked profit. Repacks require available loose pieces and preserve event audit.
8. Selling 2 soaps + 1 shampoo as priced gift combo deducts each component correctly; insufficient stock rejects all; partial return only credits received components once.
9. Supplier-specific 20-pack receipt and a later 24-pack catalog change cannot rewrite historical GRN, COGS, outstanding order or supplier return.
10. Weighted code with invalid check digit/prefix, negative or overflow weight, or inconsistent embedded price is rejected. The server never trusts client money.
11. Pharmacy batch/expiry FEFO and medication return maintain batch identity and unit conversions.
12. Cross-tenant, revoked membership, ordinary cashier price writes, non-privileged SQL direct updates, idempotency replay, concurrent pack open+sale and lost/uncertain COMMIT all fail safe.
13. Existing unitless/legacy invoices, ordinary piece checkout, SKU/alias scan, receipts, supplier payments, discounts, coupons, returns, reports and Capacitor mobile continue to work without schema backfill changing posted history.
14. 1-unit quantity and line total rounding cannot create fractional poisha; all discount/commission calculations retain current rules.

## 7. Feature gates, deployment and honest status

Current branch adds **only** the pure exact-unit arithmetic foundation and its tests; it is not a finished selling feature. No new table, route, catalog UI, checkout writer, native adapter or live migration exists from this branch yet. No feature is enabled or deployed. A00 must hold feature activation until all applicable acceptance tests and production evidence pass; do not turn `OZZYL_SMART_PACK_ENABLED` on as a substitute.

Release verification: source branch ancestry + exact integration SHA; local targeted TS/API/atomic PG/RLS/concurrency tests; forward/replay checksum migration tests; selected browser/WebView print/scan smoke; read-only latest automatic DB+private-media R2 backup and existing independent restore proof, then audited deployment and health/tenant/billing smoke. Existing daily backup job is independent; no extra development backup.
