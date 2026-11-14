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

## Continued A00 combined-SHA review (2026-11-14)

**Combined review branch:** `integration/ozzyl-smart-pack-a00-review-20261114`; incorporates existing A00 Finance G10 source without enabling its guarded non-cash writer. **This is not a merged or deployed `main`.**

Changes after initial `dcbdd03` Smart Pack task commit:

- On tenant change, discard old-shop list, pending create-idempotency data and QR selection. Native CameraX rejects a group scan mixed with queued individual product scans.
- At **Add to cart**, the cashier UI makes a second authenticated, shop-scoped server lookup. A disabled code, stale membership/subscription, changed SKU, lower stock or changed unit price no longer depends on the initial QR-read snapshot. Standard checkout still locks and revalidates final bill/stock.
- Shop/member/subscription eligibility is now rechecked and held **inside** the Smart Pack RLS read transaction, preventing a stale pre-transaction HTTP authorization result from bypassing revocation.
- Shop-specific **local-device** print preferences now remember QR versus Code128 and label size (38×38, 40×40, 50×50, 60×40 mm). The existing validated printer SVG encoder must fit the chosen physical size. A 38×25 QR that cannot fit will fail visibly, not be rescaled; no claim about a specific real printer without a hardware scan.
- Real PG18 synthetic test covers 12 → 10 for a two-piece sale; same request replay; canonical Void restores 12; **two simultaneous independent eight-piece bills on 12 remaining** yield one success, one insufficient-stock denial, and Void restores 12; live catalog price refresh; tenant isolation, wrong-tenant product, expired subscription, revoked cashier, inactive mixed-box item, immutable scan group and FORCE RLS.
- Task baseline focused 30/30 PASS, extra Agent05 inventory/pack PG18 **37/37 PASS across 8 suites**, A00 G10 targeted finance/classification 7/7 PASS, TypeScript and Web/API build PASS, Android Gradle `:app:testDebugUnitTest` PASS.
- The monolithic `npm test` run exceeded the bounded command window; the repository's intended **six disjoint native QA shards were run successfully** on the exact combined source instead: `OZZYL_RETAIL_NATIVE_QA_SHARD=N/6 node --import tsx scripts/verify-retail-qa.ts`, N = 1 to 6. **Total: 931 tests, 915 PASS, 16 SKIP, 0 FAIL**. Shard breakdown: 1/6 169 PASS 0 SKIP; 2/6 184 PASS 1 SKIP; 3/6 182 PASS 2 SKIP; 4/6 145 PASS 3 SKIP; 5/6 98 PASS 5 SKIP; 6/6 137 PASS 5 SKIP. Skips are conditioned to separate runners/contexts, not counted as passes. Smart Pack PG18 auth suite was separately invoked and passed.
- All six shards used unique throwaway PostgreSQL databases, ran canonical migrations twice, and completed the local REPEATABLE READ snapshot restoration check. **Do not confuse this with an offsite/production recovery gate:** each restore report states `aclRestorationVerified:false`, `mediaObjectBytesIncluded:false`, `offsiteBackup:false`, `productionCopy:false`.
- Browser E2E, physical label scanner/printer, authentic R2 encrypted DB and private media independent restore, migration-number reservation and live deployment remain OPEN.

**Migration owner gate:** There are 65 registered migrations through 069; A00 has separate provisional 070 and 079 SQL candidates. The Smart Pack SQL remains **unnumbered** and is executed solely in a disposable PG18 database by `scripts/smart-pack-disposable-pg-qa.ts`. A00 must reserve its own unused forward-only number after reviewing all concurrent namespaces, effective ACLs and the immutable checksum prefix. Neither the unnumbered SQL nor the two activation flags must be applied/enabled against production merely because this branch passes tests.

## GTIN 080 compatibility review (2026-11-14)

**Source:** the separately preserved review branch `integration/ozzyl-smart-pack-barcode080-review-20261114` merges Smart Pack/A00 candidate with `origin/main` commit `622bd2a` (manufacturer GTIN alias and physical label improvements). A00's existing integration branch and GitHub `main` have **not** been overwritten.

- Resolved shared-file conflicts deliberately: `O[digits]` SKU label scans, `B[16 uppercase hex]` Smart Pack/Shelf scans, and checksum-valid EAN8/UPC-A/EAN13/GTIN14 scans are distinct. Scanners optionally emit common AIM Code128, EAN or QR prefixes; web and Android normalize consistently.
- Manufacturer GTIN returns canonical `O` product identity and is shop-scoped; the Box QR returns a **selection group only**, not an alias, stock movement or standalone billed SKU. Existing cashier/owner access and the canonical checkout are preserved.
- At generated-label source/Chrome raster level, actual GTIN and Code128/QR paths share the existing dot/quiet-zone/fit-checked renderers. No claim is made that every physical printer/scanner has been tested.
- **Fresh isolated combined-source evidence:** TypeScript PASS; Android native unit PASS; barcode/Smart Pack/migration focused tests PASS; real authenticated PG18 Smart Pack + manufacturer UPC across two shops PASS; `OZZYL_RETAIL_BROWSER_QA=barcode` isolated PostgreSQL + 6/6 Playwright browser tests PASS (including 203/300 DPI raster-decoded box QR); `OZZYL_RETAIL_BROWSER_QA=barcode-api` native PG18 tracked stock/concurrent billing PASS. Local migration runner installed 66 source migrations in a fresh disposable DB and applied 0 on replay; unnumbered Smart Pack candidate was added to a **separate disposable DB only**.
- **New P0 migration-lineage hold:** `origin/main` contains registered migration `080_product_manufacturer_barcode_aliases.sql` immediately after `065`. This A00 review source also contains previous `066`–`069` migration files. If a live database has recorded `080` **without** `066`–`069`, the canonical prefix validator deliberately rejects that history; it must not be bypassed or incorrectly recorded/backfilled. The test `080-only main lineage cannot silently replay A00 provisional 066–069` proves this negative gate. A00 must obtain authorized **read-only** live ledger/checksum evidence and prepare a forward-only, restored-copy-validated reconciliation if the histories differ. No guessing or renumbering historical SQL.
- The separate G10 provisional `070/079` releases, Smart Pack's **unnumbered SQL**, and production DB+private-media encrypted R2 restore remain independently blocked. No live migrations, switches, deployment, real payments, or warehouse writes were performed.

## Combined 080 regression follow-up and release HOLD (2026-11-14)

- Clean combined QA on a new isolated review branch used **six exhaustive native PG18 test-file shards**: shard 1 **145 PASS / 2 SKIP**, shard 2 **127 PASS / 3 SKIP**, shard 3 **191 PASS / 0 SKIP**, shard 4 **170 PASS / 2 SKIP**, shard 5 **165 PASS / 5 SKIP**, shard 6 **126 PASS / 4 SKIP**; **total 940 tests, 924 PASS, 16 SKIP, 0 FAIL**. Every shard ran independently on a newly created database, repeated migration/checksum checks, and local database snapshot/restore. All databases were disposed after the tests.
- Two initial regressions were traced to **stale test contract assumptions, not changed financial logic**: an Agent13 backup runner fixed its manifest count to 65 instead of 66 after GTIN 080; and an old camera test treated *every* EAN as invalid despite checksum-validated manufacturer codes now supported by main. Runner and four other historical migration assertions were advanced to verify exact **065, 069, 080** lineage, preserving rollback/backup/environment guard checks. Camera rejects invalid EAN checksums, malicious URLs and unrecognized QR content while accepting verified UPC/EAN and Smart Pack. Retests PASS.
- Fresh local **`npm run test:ops`: 18/18 PASS**, including backup watchdog required DB + private media joint evidence. This tests watchdog behavior only; it **does not prove an actual fresh production backup exists**.
- Additional real PG18 authentication/stock/GTIN-vs-Box group acceptance, 6 Playwright label/scanner/QR decoding cases, and Android Gradle unit tests PASS. Existing invoice, payment, tax, return, stock writer, membership and tenant controls were retained.
- **Release stays HOLD** until A00 confirms *actual live* `schema_migrations` prefix and SHA256s. If 080 is already recorded without 066–069, the source safely stops migration; A00 must review restored-copy history and choose a permitted forward-only reconciliation before changing the live manifest. Smart Pack SQL remains unnumbered and both activation flags OFF. Physical printer/Android camera UAT and verified fresh encrypted DB + private media R2 independent restore remain pending.

## Phase boundary

Phase 1–2 code is additive **scan-group lookup + selection only** and creates no independent ledger. Future Phase 3: box-instance custody/remaining-container count, wholesale/pack price-book, audited repacking, serial/lot and cost allocation require separate owner-reviewed SQL and posting contracts. These are NOT activated merely by this documentation.
