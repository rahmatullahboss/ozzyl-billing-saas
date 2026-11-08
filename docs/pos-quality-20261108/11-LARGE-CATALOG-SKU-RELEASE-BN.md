# Ozzyl Billing POS — Large Catalog Pagination & Normalized SKU Protection
Date: 2026-11-08 (Asia/Dhaka). Status at writing: **SOURCE QA PASS, PRODUCTION PENDING**. Do not label deployed until verified SHA/image and post-deploy checks.

## Business changes and scope
- Owner Product Management loads the first 100 product rows and offers **আরও পণ্য দেখুন**. Name, SKU, barcode search and active/inactive filters run server-side across the entire shop; results are paged and displayed with matching count, not falsely limited to the initial 500 rows.
- GET `/api/shops/:shopId/products` remains backwards compatible. Optional params: `search`, `status=all|active|inactive`, `limit=1..500`, `offset=0..100000`, `summary=0|1`. Response retains `products`, adds `hasMore`, `nextOffset`, and **Owner-only** totals when `summary=1`. Consistent order `active DESC,name ASC,id ASC`.
- Cashiers remain capped at 200 per request, may list only active products even when `status=inactive` is requested, and cannot receive cost price or Owner summary. Billing's original /products request still loads the bounded first 200 and no extra owner summary.
- Client clears previous page selection when search, shop or active/inactive filter changes, and ignores stale asynchronous response to an old search; can select the visible rows for batch labels.
- Retail UI initial checkout bundle remains ~503 kB minified; Owner product management is loaded as an existing lazy bundle.
- No changes to invoicing, payments, stock reservation engine, refunds, subscription billing, or dealer program.

## New migration 028
- File `sql/028_catalog_sku_normalized_unique.sql`, declared at end of immutable `src/migration-manifest.ts`; **all 23 earlier migration files unchanged**.
- Fail-closed preflight raises error if existing shop has duplicated `lower(btrim(sku))` among nonblank SKUs. No automatic deduplication or destructive row edits.
- Adds partial unique index `catalog_products_shop_sku_normalized_key` on `(shop_id,lower(btrim(sku))) WHERE sku IS NOT NULL AND btrim(sku)<>''`. Empty/NULL SKUs may repeat; same normalized SKU can exist in different shops.
- Normal Product Add/Edit and CSV Import return clear 409 `SKU_EXISTS` on index conflicts, including concurrent writes and case/whitespace differences.
- Does not add a table or change forced RLS grants; production ledger should advance from 23 to 24 entries after migration 028.
- **Preflight read-only production observation 2026-11-08 before release:** 7 catalog products, 0 groups of duplicate nonblank normalized shop SKUs, 0 blank non-NULL SKU strings. Recheck against fresh encrypted production-copy just before deployment.

## Local QA, exact branch before merge
- `npm run build`: PASS TypeScript/Vite/API.
- `npx tsx scripts/verify-retail-qa.ts`: after disabling parallel DB test races with the new `test:serial` script, **163 PASS, 0 FAIL, 4 gated SKIP** in a strictly disposable loopback-only PostgreSQL database. Migrations applied twice; local synthetic snapshot restore passed 28 tracked tables and 22 forced RLS checks. No shared or production DB writes.
- Extended `tests/catalog-import-api.test.ts` tests normal create/edit + CSV normalized SKU 409, 653-row owner server pagination (page100, final page53), barcode/SKU search across all pages, owner/cashier status and cost scopes, and same-SKU allowance across different shops. Existing stock test fixture now uses an actually unique SKU when creating a second product.
- `OZZYL_RETAIL_BROWSER_QA=product npx tsx scripts/verify-retail-qa.ts`: 2 Chrome PASS against Fastify+disposable PostgreSQL, including 140-row CSV UI import, 100→142 Load More and search for last row, and catalog/receipt regression.
- `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts`: PASS schema/grants, TypeScript, 7 stock unit, 18 ops, Vite/API build.
- Full source Chrome regression: 16/16 isolated batches PASS = 32 spec files, 0 FAIL. Commands run in pairs using `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=N OZZYL_E2E_END_BATCH=M npx tsx scripts/verify-pos-isolated-release.ts` for pairs 1–2 through 15–16. Every group uses a fresh local disposable PG and RLS preflight.
- `test:serial` was introduced because simultaneous DB-intensive tests caused an intermittent deadlock/timeout; it is a QA orchestration change and does not change runtime DB transactions.
- Production R2 backup, exact restored-copy migration preflight, runtime deploy and physical hardware/operator acceptance remain **NOT CERTIFIED in this report**.

## Release gate
Verify fresh origin/main (no other branch overwrite); run exact SHA local QA and migration manifest checks. Obtain new encrypted offsite R2 DB+media backup and independent restored-copy (including SKU duplicate check), preserve rollback image, apply 028 using guarded migrator, update app-only Docker container, check 24 canonical migrations/RLS/app image/health/anonymous denial/public signup, and take a new postdeploy encrypted R2 backup + independent restore.
No "PITR" or nonempty-media restore claim: prior production samples contained zero media objects. No synthetic live merchant invoice to claim physical acceptance.
