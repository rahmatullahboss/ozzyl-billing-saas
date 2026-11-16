# MUS-03 — A00 Integration Handoff (NOT RELEASE-CERTIFIED)

**Date:** 2026-11-15  
**Repository:** rahmatullahboss/ozzyl-billing-saas  
**Issue:** #38  
**Branch:** `task/mus03-pack-bundle-20261115`  
**Start / exact latest reviewed main:** `a32fa4781cf326df990640a14c8e385f0897c852`  
**Owner:** MUS-03 pack & genuine mixed-bundle contributor. A00 owns shared SQL numbering, stock/checkout writer integration, final QA, merge and deploy.

## 1. Delivered on isolated branch

1. Exact foundation blobs reused unchanged from `task/complete-multi-unit-selling-20261115`: `shared/physical-pack-allocations.ts`, `shared/mixed-bundle-quote.ts`, and their 2 original tests. These duplicate blobs can be deduplicated during A00 source integration.
2. `shared/physical-pack-operations.ts`: owner evidence-ready pure OPEN, REPACK, PACKAGING_DAMAGED, DAMAGE_STOCK, EXPIRE and REVERSE planners, strict reservations, original-state correction, signed canonical loss requirement, stock-conservation invariants.
3. `shared/physical-multi-pack-allocations.ts`: multiple simultaneous sealed profiles on same product (e.g. 1 carton + 10 boxes + 12 loose pieces = 252 physical pieces), exact OPEN/REPACK via original foundation helper; factor/profile duplication/underflow controls.
4. `shared/mixed-bundle-fulfilment.ts`: original recipe and unit-version snapshot, allocated immutable component price totals, exact integer quantity, sorted product aggregate, delta-only partial handover, received-item return credit bounded by original component delivery history. Financial credit here is PRE-tax/discount/commission; poster must reuse canonical bill allocation, NOT pay this amount directly.
5. `src/commerce/mus03-pack-transactions.ts`: shop/OWNER authorization recheck, subscription check, product/allocation locks, journal idempotency, immutable correction evidence, allocation revision update, external canonical damage writer requirement and signed movement verification. Accepts existing scoped PG tx; does not commit/open another transaction.
6. `src/commerce/mus03-bundle-checkout-adapter.ts`: authenticated published versioned recipe/profile quote, detect missing join rows, sorted product stock locks, stock availability check, snapshot and handover patch. No independent stock movement writer, no parallel checkout, Smart Pack QR unchanged.
7. Test files: `tests/physical-pack-operations.test.ts`, `tests/physical-multi-pack-allocations.test.ts`, `tests/mixed-bundle-fulfilment.test.ts`, `tests/mus03-transaction-adapters.test.ts`.

**Local QA:** 17/17 new tests PASS via `npx tsx --test` against an isolated source scratch directory `/data/pos/ozzyl-mus03-isolated-20261115`; adapter tests use fake transactions, not PostgreSQL. Existing foundation tests were not included in this 17-count.

## 2. A00 integration decisions required (HOLD)

- **Migration ownership:** no numbered migration created. Reserve one or more numbers after MUS-01/MUS-02. Implement forced RLS, composite shop FKs, shop-level idempotency unique keys and immutable event write privilege/revocation. Apply only in disposable DB before coordinated cutover.
- **Single vs multilevel pack schema:** current `mus03-pack-transactions.ts` is a one-active-pack-factor adapter. The separate multi-pack planner handles BOX and CARTON simultaneously; A00 must choose a per-product loose row + per-profile sealed rows schema and upgrade transaction adapter accordingly before enabling multiple simultaneous profiles. Do NOT enable multi-pack on this single-factor adapter.
- **Canonical stock writers:** A00 owns all joins with ordinary/wholesale checkout, tracked order reservation, handover, returns, stock adjustment/expiry loss, purchase receipts, product disabling, supplier returns, void and stock cycle corrections. All must reconcile one `catalog_products.stock_on_hand`; open/repack posts ZERO stock movement and ZERO COGS. Damage/expiry needs the approved signed stock-loss writer and same outer transaction. No direct standalone balance update.
- **Customer reservation policy:** the pure pack planner fails closed when `reserved_pieces>0` until original sealed-vs-loose reservation allocations are persisted and checked. No operator bypass.
- **Bundle recipe persistence:** published FIXED/DYNAMIC recipe versions, immutable components, unit profile versions and exact component price allocations need catalog/owner routes. Dynamic selections need explicit server-approved allowable choices and revision snapshots; never accept browser-supplied factor/price/recipe. Recipe `component_count` must equal all joined active/version-matched component rows.
- **Bundle checkout and handover:** A00 must feed `snapshotAuthorizedBundle` to existing invoice-line immutable snapshot and `planBundleHandover` into the current signed, idempotent stock writer **on actual tracked handover**; release unhanded reservations without SALE events. Component products must be locked sorted globally including unrelated cart lines. If any component insufficient, roll back every invoice/payment/reservation/stock/audit write. No phantom bundle stock.
- **Bundle returns:** persist original per-component allocation and actual received handover quantities in immutable journal. Apply only returned received components once, no over-return, replay credit or second stock restoration. Refund must use existing invoice discount/coupon/tax rounding and commission policy; the pure component allocated-price credit is an INPUT, not permission to bypass the canonical refund ledger. Handle returned packaging materials separately.
- **API/UI/Android:** A00/MUS-02 owns routes, counter, selected unit, printable original line, reprint, partial-return UI, WebView parity and compatibility. No route or feature flag mounted here; Smart Pack QR remains a product-selection tool.
- **Authoritative PG18 QA still required:** verified migration/checksum forward/replay, OWNER/CASHIER and cross-tenant FORCE RLS, effective `ozzyl_app` role, concurrent OPEN/SALE, REPACK/RESERVE, mixed-stock competing checkout, lost COMMIT/retry, signed movement uniqueness, refund replay, immutable source edits, and browser/WebView use. Local mock tests are not evidence for these checks.
- **No live activation:** flags OFF, no SQL applied, no merge, no deployment from this branch.

## 3. Suggested schema contract for A00 (proposal; not a migration)

The following are logical columns, not executable source SQL or permission grants. Coordinate with existing canonical `product_selling_units`, `catalog_products`, `stock_movements`, invoice and handover tables before assigning migration numbers.

| Relation | Required columns/invariants |
| --- | --- |
| `product_pack_allocations` | `shop_id, product_id, enabled, base_units_per_sealed_pack, sealed_pack_count, loose_base_units, revision, updated_at`; a single-factor interim adapter only; compare `sealed*factor+loose` with locked canonical physical count |
| `product_pack_profiles` (multilevel final) | `shop_id, product_id, selling_unit_id, base_units_per_pack, sealed_pack_count, revision`; strict shop/profile FK, no duplicate active row; sum of ALL sealed profile units + product loose = canonical stock |
| `product_pack_events` | `id, shop_id, product_id, actor_id, idempotency_key, request_hash, kind, pack_count, reason, before_state, after_state, stock_base_delta, canonical_movement_id, reverses_event_id, result_json, created_at`; UNIQUE(shop,idempotency_key), UNIQUE(shop,reverses_event_id) WHERE NOT NULL, append-only, signed loss requires matching movement |
| `product_bundle_recipes` | `shop_id,id,version,kind,unit_price_minor,component_count,active,created_by,published_at`; immutable published version; per-version composite PK |
| `product_bundle_components` | `shop_id,id,recipe_id,recipe_version,component_position,product_id,selling_unit_id,selling_unit_version,selling_unit_code,quantity_per_bundle,base_units_per_selling_unit,allocated_price_minor_per_bundle`; component factor/version snapshot and shop-scoped composite FKs |
| `invoice_bundle_component_snapshots` | `shop_id, invoice_line_id, component_index, recipe_id, recipe_version, product_id, selling_unit_id, selling_unit_version, sold_base_units, allocated_minor_total, original_factor`; immutable after sale |
| `bundle_handover_component_events` | `shop_id, handover_line_id, component_index, delivered_base_units, signed_stock_movement_id`; UNIQUE component per handover event |
| `bundle_return_component_events` | `shop_id, return_line_id, component_index, received_base_units, credited_minor, restore_movement_id`; unique idempotent return/component record, immutable refunds |

### Must-have database constraints/permissions

All new tenant relations: ENABLE + FORCE RLS, SELECT/UPDATE/INSERT policies on transaction-local `app.shop_id`, composite shop FKs, required role grants reviewed. Event tables must be append-only and protected against app-role direct UPDATE/DELETE, including the invoice component snapshots. Validate immutable recipe component count/price sum at publishing and transaction start. Underlying catalog stock movement and physical allocation updates must reconcile in one outer scoped transaction, with deterministic product-ID lock order. `ozzyl_app` must not be given broad event/financial write privileges as a shortcut; integrate through A00's approved restricted canonical writer.

## 4. Status

**Contribution delivered; integrated production feature NOT COMPLETE.** A00 must own schema/stock-writer ownership and independent native PG18 QA before final merge/release. Explicit HOLD on actual pack transactions and priced mixed-bundle posting until those gates pass.
