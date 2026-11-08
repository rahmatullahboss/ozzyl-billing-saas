# Ozzyl Billing — CSV Product Import + Guided Onboarding Production Release
Date: **2026-11-08, Asia/Dhaka**.
Status: **TECHNICAL PRODUCTION DEPLOYMENT PASS**. Real Owner/Cashier merchant UAT and physical printer/scanner UAT remain outstanding.

## Exact source and image
- GitHub `main` release commit: `c2338ad8acecebf9874994234b23fbe9d32d65cf`. This is a normal non-force merge including the concurrently released fullscreen billing and **Ozzyl Billing** public branding; no older checkout UI reintroduced.
- Prior active Docker image `sha256:1f8094abba76025b33f1e2972b6ac585ffa95618aab0105fa1de48c0ab7c7288`, tagged `ozzyl-billing:rollback-before-c2338ad-20261108` before release.
- New image `ozzyl-billing:release-c2338ad-20261108`, runtime ID `sha256:3f29e6039af98cfc569d88588f07bd34c70f9aff0d7b79af3cce4815134db407`, exact match with running `ozzyl-billing-app-1`. No production Docker build/push from unverified or unrelated branch.

## Product behavior
1. Owner Product Management: download UTF-8 CSV template, preview before save, row-level Bengali validation, max 180 kB/250 rows, integer BDT prices, optional already-existing category/cost/initial stock. Import only new products, never overwrite existing names/SKUs. Server creates canonical internal barcode, audit rows and INITIAL stock movement, commits all rows or none.
2. `POST /api/shops/:shopId/products/import`: explicit authenticated active Owner and active shop subscription, authorization recheck inside tenant-scoped SQL transaction, idempotency key/body hash, concurrent same-key reply replay. Cashier or other-shop access denied. Existing SKU collisions validated within importer, but no new global database unique index was added to retroactively enforce SKU uniqueness across other product editing flows.
3. Owner catalog listing can request 500 rows; ordinary cashier/checkout remains capped at 200. Pagination beyond 500 is future scope.
4. Owner Dashboard guided checklist via `GET /api/shops/:shopId/onboarding`, true DB-backed status for shop contact info, first active product, accepted cashier invitation and first invoice; printer testing remains manual and is NEVER falsely auto-verified.
5. No new SQL migration, no financial ledger/refund/receipt mutation, no Dealer Program module change, no extra SaaS payment processing. Existing fullscreen checkout + branding preserved.

## Final local test evidence
- `npm run build` PASS (Vite, TS, Fastify build), main minified JS 502.98 kB; CSV importer lazy chunk ~10.56 kB. This is a bundle metric, NOT measured p95 latency.
- `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts` PASS: ephemeral local PG authorization/10 RLS preflight, stock 7/7, operations 18/18, TypeScript and build.
- `npx tsx scripts/verify-retail-qa.ts` PASS: **163 backend/unit PASS, 0 FAIL, 4 gated SKIP**; native PostgreSQL 18, two migration runs, user/role/tenant/stock/initial movement/idempotency/250-row atomic import and rollback tests; restored synthetic snapshot 28 tables/22 forced RLS PASS.
- `OZZYL_RETAIL_BROWSER_QA=product npx tsx scripts/verify-retail-qa.ts` PASS: 2 Chrome tests against Fastify and ephemeral PostgreSQL including CSV preview, 2-product import, invalid CSV refusal, generated barcode and onboarding display. Initial test needed the pre-existing fullscreen-billing navigation helper; fixed test-only locator then reran PASS, without changing fullscreen behavior.
- `POS_RELEASE_STAGE=browser` against 8 pairs of Playwright batches (1–2,...15–16): **16/16 batches PASS, 32/32 spec files PASS** on latest combined task source, each run with new disposable PostgreSQL and role/RLS preflight.
- `npm run restore:qa` PASS synthetic QA restore and protected hashes. `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.
- Local visual-evidence PNG/PDF changes generated during QA were NOT staged or pushed to main. GitHub Actions and GitHub CI not used.

## Before deploy: data protection
- Read-only storage preflight PASS: /data 503.36 GiB free, 35.54% free, above 20 GiB / 5% threshold.
- Fresh encrypted production DB+media R2 backup `ozzyl-billing-2026-11-08T11-54-28.766Z-8a539c6f.pgc.gcm`: upload & download SHA256 match; PostgreSQL restore PASS, media restore PASS but **0 media objects, 0 active references**.
- Exact candidate source independently replayed migration twice into disposable restored production-copy DB: 17 historical financial baselines retained, 7 integrity checks all zero, non-owner DB privilege PASS, two-tenant RLS probe PASS, 11 original invoices retained, production DB mutated FALSE. Archive SHA256 `aceb4f5646c789c7954aff1493e1e8fd968cc73f0affaf0b27e781507bedb963`.
- Docker image built from source matching `c2338ad` and preserved previous live image under separate rollback tag.
- `docker compose --env-file .env.production -f compose.yml --profile setup run --rm --no-deps migrate`: `MIGRATION_PASS applied=0 skipped=23 targetSchemaModified=false`.
- `docker compose ... up -d --no-deps --no-build --force-recreate app`: PASS; PostgreSQL and tunnel containers NOT recreated.

## Post-deploy verification
- Docker `app` and `postgres` healthy; Cloudflare tunnel running. Running app image ID exact match.
- Local `GET /api/ready` returns `{"ok":true}`; public config shows signup open and 15-day trial. Anonymous `/api/me` and `/api/shops/<foreign ID>/onboarding` return 401; no access exposed.
- Read-only live database count: 23 migration ledger entries, 24 forced-RLS tables.
- Public HTTPS Chrome `node scripts/public-check.mjs` PASS: homepage 200, direct signup 200; CTA navigation and signup form desktop/mobile visible. No production account, invoice, payment or email was created.
- New postdeploy encrypted backup `ozzyl-billing-2026-11-08T11-57-29.389Z-03b944e9.pgc.gcm` R2 download checksum MATCH, PostgreSQL/media restore PASS; exact-source independent restored-copy preflight PASS (17 financial metrics, 7/7 integrity, two-tenant RLS, role grants and 11 original invoices). Archive SHA256 `26f9050c51098995b884823c8a5117e0b63d2e41b34686b851d6956cf138b4c5`.

## Pending operator acceptance
- Log in to an authorized real Owner/Cashier account to inspect product CSV import in the actual shop and first-session onboarding UX; do NOT create real merchant bills just to prove release.
- Physical POS58/POS80 Bangla receipt, scanner and Bluetooth hardware UAT remains unverified; no false PASS.
- Existing R2 backup contains no product media objects, so **nonempty media restore is not certified**. Daily logical backup is not point-in-time recovery.
- More than 500 items in the Owner catalog needs pagination/virtualization follow-up, and SKU uniqueness enforced across all normal-edit APIs would need separate governance/tests/migration.
