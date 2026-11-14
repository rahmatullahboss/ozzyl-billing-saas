# Ozzyl Billing — Universal Smart Pack & Loose Selling (Implementation Contract)

**Date:** 2026-11-14 · **Owner:** Ozzyl POS · **Task branch:** `task/pos-smart-pack-loose-20261114` · **Baseline:** `8e01f9d` (A00 isolated integration snapshot, not production).
**Release state:** task-branch implementation only. No migration number reserved, no production schema change, no GitHub merge or deploy. `OZZYL_SMART_PACK_ENABLED` and `VITE_OZZYL_SMART_PACK_ENABLED` default OFF.

## Goal and retail workflows

One multi-tenant Fastify/PostgreSQL inventory and checkout for garments, hardware, stationery, grocery, cosmetics, pharmacy, toys, electronics and future shops. Operators can scan *one* box/shelf label rather than individual low-value pieces. Shop category selects suggested defaults, **never** restricts allowed unit workflows.

1. **SINGLE_PACK:** one sellable product, e.g. 12 matching socks. Buying/receiving: 1 carton × 12 PCS → canonical physical stock +12 PCS through the existing G02 purchase/receipt writer. At checkout scan the carton QR, choose 1, 2, 12 or other permitted PCS; same product ID, one invoice line, one canonical stock movement. A box/pack is a *selection convenience*; no independent stock balance.
2. **MIXED_BOX:** one container code presents multiple concrete catalog products or size/color variant child products. Cashier chooses *which* SKU and an integer/exact measured quantity. Availability/prices always come from the current tenant-scoped product resolver, not the label.
3. **SHELF_BIN:** a shelf/bin code acts as a search shortcut showing stocked product options. An actual physical container is not necessary. Same checkout and stock rules.
4. **MULTI-UOM:** base physical quantity remains canonical PCS/grams/millilitres/millimetres through `shared/quantity-units.ts`. Suggested quantities are saved as exact **integer base units**; display uses `baseUnitsToQuantity`. For measured goods the operator may input a legal decimal amount in the normal POS. Sealed container ↔ loose liquid conversion needs an explicit repack event; no phantom fungibility.
5. **PACK PRICE / WHOLESALE:** optional separate prices per unit, carton or customer tier require a server-authoritative quote + immutable invoice/discount snapshot and reconciled return/tax/coupon/COGS. **No client-side pack price override** in this first release; scanning a 12-pack and selecting 12 uses current unit price (unless existing authorized invoice discount applies). Price-book/pack-pricing is a *separate gated phase*, not silently implemented by changing the frontend.
6. **SERIAL/BATCH:** medicine lot/expiry and electronic serial/IMEI remain inside their owning pharmacy/warranty modules. Do not make a universal loose-sale shortcut that bypasses product-specific safety rules.

## Existing code reuse map

- `shared/purchase-pack-conversion.ts`, `shared/purchase-receiving-quantity.ts`, `src/retail/purchase-routes.ts`: receiving posts only base units; immutable receipt factor.
- `catalog_products`, `stock_movements`, `src/stock.ts`, `src/order-stock-engine.ts`: single physical/reserved ledger and existing sale/return/void pathways.
- `src/app.ts` route `GET /api/shops/:shopId/products/scan/:code` plus `web/main.tsx`, `web/BillingWorkspace.tsx`, `web/retail/native-scanner-cart.ts`, `android/.../OzzylScannerPolicy.java`: reuse scanner flows.
- `web/StoreTools.tsx`, `src/labels.ts`, `src/label-pdf.ts`, `web/StockLabels.tsx`: reuse catalog and printing; no second SKU or label generator.
- `src/retail/product-variant-routes.ts`: mixed box references actual child variant SKU when enabled; never a synthetic parent sale.

## Data model candidate (unnumbered until A00 reservation)

`retail_scan_groups(shop_id,id,code,kind,label,active,created_by,created_at,updated_at)` + `retail_scan_group_items(shop_id,group_id,product_id,suggested_base_units)`.

- Codes are random `B[0-9A-F]{16}`, unique globally, opaque, unrelated to human name or tenant. Authorization checks authenticated current shop; knowing a code is **not** authorization.
- `SINGLE_PACK` exactly one item, `MIXED_BOX` 2–50 unique active sellable items, `SHELF_BIN` 1–50; each maps to existing products with composite `(shop_id,id)` FKs and FORCE RLS. Immutable code; edits require explicit owner audit and version-safe replacement. This candidate allows **create/list/disable** only, never arbitrary content overwrite.
- No stock at group level and no side effects on purchase, invoices, refunds, cash, revenue or accounting.
- Per-shop OWNER creates/disables, while OWNER/CASHIER read active groups solely for checkout; cashier cannot read costs.
- Schema installation must be a centrally numbered **forward-only migration** with explicit `ozzyl_app` grants. Do not edit existing migration files/manifest or apply candidate against live DB.

## Checkout, failure and isolation contract

Existing Code128 `O...` scan still instantly adds one sellable unit. `B...` scans return a group selection requiring **explicit operator quantity and item selection**. The client displays only a preview. It must re-fetch authoritative product data, check stock and role, then submit through the **unchanged** canonical checkout. No stock is consumed merely by scanning or opening a box. Final checkout revalidates stock and original idempotency identity. A group that becomes disabled or has inactive products cannot be used to authorize additional transactions. Reject cross-shop lookup even if the printed code is known. No optimistic confirmation on uncertain COMMIT.

Native/USB/browser share code normalization. Multi-item native batches containing a group code must not silently commit a partial cart; resolve group separately (or fail closed with clear review). QA must include shop A/B isolation, revoked membership, subscriptions, disabled/stale groups, low stock, concurrent last unit, same-key replay, refund, and Android hardware QR/Code128 scan.

## UX constraints

- Catalog → “Smart Pack / Shelf Labels” (optional owner workflow) → select existing catalog products → choose SINGLE_PACK, MIXED_BOX or SHELF_BIN → save → print one label via existing Code128/QR printer.
- POS: Scan → group name, per-product current price and available base-stock → select product and quantity → “Add to cart”; existing normal POS/discount/checkout/receipt untouched.
- No forced workflow for normal stores: 1 scan = +1 unit stays default. Avoid long screen, extra sidebar, tenant-wide discovery and double-entry.
- Use the same React frontend in Capacitor Android; native owns *camera only*.

## Implementation and QA evidence (task branch only)

- Reused existing pack receiving, canonical `catalog_products` stock, server checkout, `src/labels.ts` printer, product scanner, React POS and Capacitor CameraX shell; no second financial/stock writer.
- Created two owner-controlled `retail_scan_groups` / `retail_scan_group_items` schema **candidates**, tenant-composite FKs + FORCE RLS, no allowed direct UPDATE/DELETE of the contents. **Unnumbered and not in source migration manifest.**
- Added `B` + 16 hex group IDs (64-bit UUID prefix; version entropy and uniqueness checked by global unique index). Existing `O` product scans remain unchanged; boxes select product/quantity explicitly.
- `npm run typecheck`: PASS; `npm run build`: PASS, nonblocking existing bundler warnings.
- `node --import tsx --test tests/smart-pack-contract.test.ts tests/barcode-capture.test.ts tests/labels.test.ts tests/purchase-pack-conversion.test.ts tests/purchase-receiving-quantity.test.ts tests/native-scanner-cart.test.ts`: **30/30 PASS**, 0 fail/skip.
- `node --import tsx scripts/smart-pack-disposable-pg-qa.ts`: **1/1 real authenticated API + PG18 PASS**, 65 existing migrations on freshly disposable local DB, unnumbered candidate applied only there; Owner/Cashier, shop A/B, foreign product, GROUP replays/mismatch, disable, forced RLS, and a real 12→10 two-piece canonical sale, identical-key replay, and void to 12 validated. Disposable DB auto-dropped.
- `npx cap sync android` and `ANDROID_HOME=/opt/android-sdk ./gradlew :app:testDebugUnitTest --no-daemon`: **PASS** (native Java compilation and local Android unit tests). **Real device camera and hardware printer NOT verified.**
- Before release re-run all tests against the **exact final commit** and the actual A00 combined SHA; no production schema, customer data or server modified.

## Release checklist

- [ ] A00 independently reviews SQL, reserves a unique **forward-only** migration number and approves restricted app grants, migration replay and restored-copy rollback.
- [x] Candidate feature flags default OFF; **do not enable both until database gate cleared**.
- [x] Task-branch TypeScript, unit/label/scanner, Android local unit and real isolated PG18 tenant/RBAC/core checkout acceptance PASS.
- [ ] Wider shared-refund/tax/coupon/stock/billing regression on exact integrated SHA; authenticated browser UAT.
- [ ] Physical device/UAT: 203/300-DPI QR/Code128, USB HID, Android camera, mixed item carton, back-to-back scans and account switching.
- [ ] A00 non-force integration, combined SHA acceptance, encrypted R2 + private media independent restore and final release/rollback/smoke authorization. No task branch is production.

## Phase boundary

Phase 1–2 code is additive **scan-group lookup + selection only** and creates no independent ledger. Future Phase 3: box-instance custody/remaining-container count, wholesale/pack price-book, audited repacking, serial/lot and cost allocation require separate owner-reviewed SQL and posting contracts. These are NOT activated merely by this documentation.
