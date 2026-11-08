# Ozzyl Billing — Large Catalog Pagination and SKU Uniqueness Production Release
Date: **2026-11-08 (Asia/Dhaka)**. Status: **TECHNICAL PRODUCTION RELEASE PASS**.
Actual merchant operator/physical POS printer and scanner acceptance NOT certified.

## Exact source, rollback and image
- Source verified in GitHub `main`: `ddbd4e634fbeb6cf1f2a7daca4a6ba5027b46739`. No force push; remote main already matched candidate before production action.
- New image: `ozzyl-billing:release-ddbd4e6-20261108`.
- Exact running and expected Docker image ID: `sha256:db23e304eba438ef78207c4f24854b6eb19909f6e01626c6f273c22c40a5e534`. Verified identical after app-only recreate.
- Previous live image preserved at `ozzyl-billing:rollback-before-ddbd4e6-20261108`. A blind rollback after SQL migration 028 is NOT approved; do an explicit index/schema and invoice-write compatibility review before changing runtime image back.

## Delivered behavior
1. Owner Product Management shows paginated sets of 100 products and a "আরও পণ্য দেখুন" action. Name/SKU/barcode search, active/inactive status filtering and Owner-only summary operate across the entire shop on server. Tested with 653 sample products and 140 products in browser; no product list limit at 500 in the Owner UI. GET products API supports bounded `limit`, `offset`, `status`, `search`, `summary`; backward compatibility preserved for existing requests.
2. Cashiers remain limited to active products, 200 rows per ordinary listing; no cost prices or Owner-only totals exposed. Ordinary checkout initial loading unchanged; direct scan API continues to resolve internal barcodes by database lookup. Owner full-catalog search is NOT proof of keyboard-searching all 500+ products from the cashier checkout.
3. Migration `028_catalog_sku_normalized_unique.sql` adds unique partial index on `(shop_id,lower(btrim(sku)))` for nonblank SKUs. No legacy duplicates automatically edited; fail-closed duplicate precheck before building index. Add, Edit and CSV Import report `SKU_EXISTS` HTTP 409 where appropriate. Empty SKUs may repeat and different shops may reuse an SKU.
4. No changes to financial invoice, payment/refund, ledger, stock reservation, subscription, dealer program or white-label pricing.
5. `npm run test:serial` and disposable test runner use sequential PostgreSQL-heavy test execution to avoid concurrent suite deadlocks. This is local test orchestration; NOT a reduction in production transaction concurrency.

## Source QA results (before deployment)
- `npm run build` PASS: TypeScript, Vite frontend, esbuild API; minified main JS ~502.98 kB, loaded cashier bundle unchanged.
- `npx tsx scripts/verify-retail-qa.ts`: native disposable loopback-only PostgreSQL 18, migrations twice, **163 PASS / 0 FAIL / 4 gated SKIP**. Included CSV import idempotency, concurrent/same-shop SKU uniqueness, Add/Edit SKU rejections, 653-product pagination and case-insensitive full-catalog lookup, Owner/Cashier privacy. Local synthetic snapshot restore PASS, 28 tables / 22 forced-RLS tables.
- `OZZYL_RETAIL_BROWSER_QA=product npx tsx scripts/verify-retail-qa.ts`: 2 PASS Chrome tests with real Fastify API + disposable PostgreSQL, including 140 CSV products, 100-first-page plus 42 Load More and last SKU search, and existing catalog/receipt workflow.
- `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts`: PASS DB grants/schema preflight, 7/7 stock unit, 18/18 ops, TypeScript/build.
- Full browser regression: 16/16 batches PASS, **32/32 Chrome spec files**, each batch against local disposable PostgreSQL and role/RLS preflight.
- `npm run restore:qa`: PASS local synthetic backup and protected hashes.
- `npm audit --omit=dev --audit-level=high`: 0 production dependency vulnerabilities.
- No GitHub Actions/hosted CI used; no agent's uncommitted screenshots or `node_modules` symlink committed.
- Deliberate non-PASS: earlier parallel backend tests triggered transient deadlock/timeouts; rerun with controlled sequential DB test concurrency PASS. Not a demonstrated live transaction deadlock.

## Predeploy safeguards
- Read-only live preflight before deployment: 23 migration ledger entries, 24 FORCE-RLS tables, duplicate nonblank normalized SKU groups **0**; initial production catalog 7 products.
- `npm run storage:preflight`: PASS on /data, 496.96 GiB free (35.08%, thresholds 20 GiB / 5%).
- Fresh production encrypted DB+media R2 backup `ozzyl-billing-2026-11-08T14-11-17.962Z-e2229d1a.pgc.gcm`: R2 download SHA256 MATCH, PostgreSQL RESTORE PASS, media RESTORE PASS, 0 live media objects/0 metadata refs.
- Exact new source `ddbd4e6` independently ran production-copy migration and validation twice against restored disposable DB, `status=PASS`, 17 retained financial baseline metrics, 7/7 zero-integrity checks, two-tenant RLS probe, least-privilege app role and 11 preserved original invoices, `productionDatabaseMutated=false`. Predeploy encrypted archive SHA256 `673cb823d9aeab1b4d6ca6150eb11b3fe563a0f77a9df96c6b9bfc36b4f7da1e`.
- Existing running image saved at `rollback-before-ddbd4e6-20261108` before changing public release image pointer.
- Built `docker build -f Dockerfile.pilot -t ozzyl-billing:release-ddbd4e6-20261108 .` PASS from exact source SHA. `.dockerignore` excludes uncommitted generated visual artifacts, local env files and node_modules.

## Production release and postdeploy evidence
1. Repointed `ozzyl-billing:public` to exact release image.
2. Guarded migrator: `MIGRATION_PASS applied=1 skipped=23 ledgerEntries=24 targetSchemaModified=true`; new migration 028 applied once, no edit to older SQL. Historical checksums still valid.
3. `docker compose --env-file .env.production -f compose.yml up -d --no-deps --no-build --force-recreate app` PASS; PostgreSQL volume/instance and Cloudflare tunnel not recreated.
4. Running app exact image hash matches release. Docker app and PostgreSQL HEALTHY; tunnel running. Local `GET /api/ready` returned `{"ok":true}`, public config signupAvailable true, trialDays=15.
5. Live read-only SQL: 24 canonical migration entries, 24 forced-RLS tables; normalized SKU unique index exists and conflicting normalized SKU groups still **0**.
6. Anonymous `GET /api/me` and `GET /api/shops/<random-shop>/products?summary=1` both HTTP **401**.
7. Public HTTPS `node scripts/public-check.mjs` PASS: `billing.ozzyl.com` homepage 200, direct signup 200, landing CTA and mobile/desktop signup form visible. Test created NO real signup, mail, bill or payment.
8. New post-deploy encrypted R2 DB+media archive `ozzyl-billing-2026-11-08T14-15-23.331Z-a496eab4.pgc.gcm`: R2 round-trip SHA256 MATCH and PostgreSQL/media RESTORE PASS, with 0 actual media objects/references.
9. Exact-source independent post-deploy restored-copy preflight PASS: 17 historical financial metrics retained, 7/7 zero integrity checks, two-tenant RLS probe, least-privilege role, 11 original invoices; `productionDatabaseMutated=false`. Postdeploy encrypted archive SHA256 `2b39782f22dcaa4471a5377bae750ec2ebc701adc9944ce31524184807d46104`.

## Remaining evidence gaps and backlog
- Operator-approved real Owner/Cashier product-management and physical POS58/POS80 thermal printer/USB or BLE scanner UAT NOT run. No synthetic financial invoice was created in production.
- Zero-object media restore cannot prove actual file-byte recovery of a nonempty media library; production PITR remains unproven.
- Cashier's initial ordinary product-list request remains capped at 200. Barcode scan still looks up the full shop. If cashiers must search all 500+ products *by typing inside billing*, implement a separate bounded, debounced server search in the checkout picker and validate race/cancel/tenant constraints.
- Offset pagination on a concurrently changing catalog could shift rows between pages; cursor pagination is potential future improvement if high churn/scale justifies it.
