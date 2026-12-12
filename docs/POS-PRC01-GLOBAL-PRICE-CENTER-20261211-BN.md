# PRC-01 — Global Price Center (2026-12-11)

**State:** **LIVE VERIFIED** — Main source `76fe71d5fceb8d9aad8c459ff6b3c5cbc99f1b6f`, image `ozzyl-billing:prc01-global-price-20261211`, schema receipts 296/296. [Production evidence](POS-PRC01-GLOBAL-PRICE-LIVE-20261211-BN.md).
**Owner:** A00; contributor `prc01-global-price-center`.
**Base Main at branch creation:** `8744142ab8493bf076cc8a08d688944393b868fe`.
**Branch:** `feat/prc01-global-price-center-20261211`.
**Review:** [Merged PR #153](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/153); [guarded release PR #154](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/154), both merged.

## Product scope and reuse

This adds all-product **general retail default selling price** monitoring, suggestions, review, and Owner-approved batch changes within the existing `ProductCatalog` workspace, shared by React Web/Capacitor Android. It does not add a second product master, price ledger, checkout engine or migration.

| Requirement | Reused authority | PRC-01 extension |
| --- | --- | --- |
| Current price and optional manual cost | `catalog_products.unit_price_minor/cost_price_minor` | Strict old-price and old-cost comparison |
| Existing price versions / actor audit | SQL087 `product_selling_units`, `product_selling_unit_price_events`, `audit_events` | Existing default-unit sync trigger; exact change reason associated with immutable `unitVersion` |
| Supplier price movement | Existing accepted `purchase_receipts` and `purchase_receipt_lines` | Compare latest 2 original GRNs per product, preserve evidence; no receipt rewrites |
| Bulk approval and exact replay | Existing `idempotency_keys` | 1–100 items, one full scoped PostgreSQL transaction, CAS and request hash |
| Owner and shop authorization | `shopActor`, `activeSubscription`, tenant `scopedTx` and RLS | Recheck owner role/membership/subscription inside read and write, lock for writes |
| Batch MRP and regulated drugs | `pharmacy_product_controls` and dedicated pharmacy subsystem | Read-only visibility; **refuse regulated products in general price publisher**, even if pharmacy control currently disabled |
| Frontend | `web/StoreTools.tsx`, shared `web/retail/` | Lazy Global Price Center panel; no separate Android logic |

## User flow

1. Open **Products / Product Catalog → Global Price Center** (Owner only).
2. Search products, choose a gross-margin target (0–80%) and inspect latest/previous GRN unit cost, trend, catalog cost fallback and current margin. **Missing cost means unknown, not free.**
3. Select products, use computed recommendation or enter new prices. For 100-item bulk import, CSV exact headers `product_id,old_price_minor,old_cost_minor,unit_version,new_price_minor`; money is **integer poisha**, blank old cost = SQL NULL; CSV rows must match actual catalog price/cost/unit version.
4. Enter change reason (8–240 chars), **Preview** the old/new amounts and affected products. Preview is `REPEATABLE READ READ ONLY`; no price, stock, invoice, cost or audit write.
5. Owner explicitly confirms and **approves**. Backend rechecks actor/session/shop/subscription, expected price, catalog cost, default-unit price version, active catalog state, and Pharmacy classification under locks before applying any rows. All rows update together; stale/conflicting state returns 409, no partial commit.
6. Publish writes only `catalog_products.unit_price_minor`, allowing the existing MUS01 trigger to sync the default selling unit and preserve the immutable price event/version. Audit reason and actor are recorded in `audit_events` with the exact new unit version.
7. Same idempotency key and exact payload replay returns the stored response; any other payload with that key conflicts. The HTTP success response is returned **after** PostgreSQL COMMIT.
8. History is loaded from existing `product_selling_unit_price_events` and versions (Owner only), with exact approved reason from existing product audit when present; no duplicate price-ledger table.

## API contract

- `GET /api/shops/:shopId/retail/price-center?search=&offset=0&limit=30&targetMarginBps=2000` (up to 100).
- `POST /api/shops/:shopId/retail/price-center/preview`: `{reason,rows:[{productId,oldPriceMinor,expectedCostPriceMinor,expectedUnitVersion,newPriceMinor}]}`; returns reviewed rows, count, preview digest, `applied:false`.
- `POST /api/shops/:shopId/retail/price-center/publish`: the same rows/reason + `previewDigest`, `confirmed:true`; requires `idempotency-key` header. Stores result in current `idempotency_keys` and audit events.
- `GET /api/shops/:shopId/retail/price-center/history?offset=0&limit=25` (optional productId).

All responses are private, shop-scoped; preview/publish/history explicitly set `cache-control:no-store`. Ordinary cashiers and unauthenticated/cross-shop users cannot access price/cost/signals. A configured producer's MRP is not inferred from retail cost and the latest GRN is not proof of regulatory reference price.

## Exact-money guidance

Gross margin is `(retail - cost)/retail`, **not markup on cost**. Recommended retail = ceiling at 1 poisha of `cost × 10000 / (10000 - targetMarginBps)`; owner may choose differently. Example: accepted unit cost ৳95 and target margin 20% suggests **৳118.75** (not automatically ৳119). Purchase cost is derived from original receipt `received_cost_minor / received_base_units` and proper base-unit scaling (`UNIT_SCALE`) and rounded up for conservative display. Latest vs previous GRN trend compares exact unrounded ratios. If no original GRN exists, explicitly labeled catalog manual cost can be used as fallback. It is not a verified supplier price.

## Local acceptance evidence (2026-12-11)

- `node --import tsx --test tests/prc01-global-price-center-domain.test.ts`: **7/7 PASS** (exact money, margin, KG, unknown, digest, duplicate, price bounds).
- `env -u CI NODE_ENV=test node --import tsx scripts/prc01-global-price-center-pg18-qa.mjs`: **296/296 canonical PG18 migration fresh apply and exact checksum replay; 11/11 authenticated Fastify/PG18 PASS**. Includes 401/403 cross-shop/cashier, read-only preview, existing history, commit/replay, future-different payload rejection, stale cost/price race, whole-batch rollback, locked shop owner revocation and disabled Pharmacy controls. Disposable Docker PG18, synthetic shop/users/data only; container cleaned up.
- `env -u CI NODE_ENV=test npx playwright test --config browser-tests/prc01-global-price-center.config.ts`: **3/3 mobile Chromium 360px PASS**, mocked API fixture (suggestion, confirmation, exact retry, CSV/invalid CSV, history and Pharmacy UI exclusion).
- `npm run typecheck` **PASS**, `npm run build` **PASS** (Vite Web + API bundled), after minimal shared ShopActor/Restaurant/Medicine lookup/GL pure-contract corrections. `node --import tsx --test tests/restaurant-setting-routes.test.ts tests/prc01-global-price-center-domain.test.ts` **10/10 PASS** and `tests/gl-payment-source-contract.test.ts` **14/14 PASS**. Affected PG18 **11/11** and Chromium **3/3** rerun PASS on the updated release candidate. Mocked browser fixtures are not proof of live merchant UAT.

## Limitations and rollout

- General product **default retail selling price only**. Existing MUS01 additional pack, wholesale and customer segment pricing continue through their original owner routes/history; do not silently update them. No automatic old/new batch split for normal goods.
- No automatic supplier/company price publication, web scraping, live feed, outbound price sync or real merchant catalog import. No statutory MRP/DGDA claim. Pharmacy reference pricing and printed lot MRP remain separate guarded specialization.
- The CSV loads at most 100 rows per approval. Large lists must be split into independent auditable batches. No bulk cost edits: GRN and original accounting costs remain immutable.
- No invoice, stock movement, reservation, supplier payment, COGS, VAT, discounts or General Ledger posting changes. Existing invoices retain original unit price; future quotes use authoritative current catalog price.
- **Completed after this historical checkpoint:** Main integration and guarded live image cutover, canonical SQL301–310 applied (286→296), live App and PostgreSQL Healthy, anonymous price authorization 401. **Still optional postdeploy:** authenticated real Owner UAT and Android physical device acceptance; no APK published. [See exact production release](POS-PRC01-GLOBAL-PRICE-LIVE-20261211-BN.md).

## Scoped Production preflight (read-only, 2026-12-11)

- `npm run storage:preflight` PASS: `/data` 206.24 GiB free / 14.56%.
- `node scripts/a00-audit-backup-freshness-readonly.mjs --require-paired-media` PASS: verified encrypted PostgreSQL+private-media restore marker at **2026-12-11 05:32:53 UTC**, no backup triggered.
- `env -u CI NODE_ENV=test node --import tsx scripts/prc01-live-readonly-preflight.mjs` **PRC01_RELEASE_PREFLIGHT_PASS**. Current live image `ozzyl-billing:gl05bn-receipt-picker-20261211` and PG18 healthy, exactly **286 installed migration receipts** with source SHA checksums matching Main. Local Main has 296; pending exact prefix SQL301–310 covers Restaurant scaffold, HR, Asset, CRM and Budget, all scoped as additive/non-invoice posting and explicitly named in the preflight. **95 existing Compose overlays** confirmed, proposed overlays change **only** `app.image` and `migrate.image`. Previous app remains live. No mutation at this checkpoint.
- Private production credentials never logged or changed. Candidate migration/rollout must stop on image or checksum drift, missing fresh paired backup, read-only Compose diff failure or changed installed schema.
